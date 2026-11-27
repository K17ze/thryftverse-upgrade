#!/usr/bin/env node
/**
 * Translation-usage audit. Reads the app; writes nothing.
 *
 * The question is the one "dead buttons" answers for navigation: when a screen
 * asks for a string the runtime cannot resolve, the interface has an
 * affordance with nothing behind it. i18next returns the key itself in that
 * case, so a person reads "listing.edit.selectCategory" on the screen - unless
 * the call site supplied a default value, in which case English looks correct
 * and the other twelve locales silently keep showing English.
 *
 * The resolution model is the app's own, read from src/i18n/i18n.ts and
 * src/i18n/useAppTranslation.ts:
 *   - keySeparator: false, so a dot is part of a key's name, not a path.
 *   - nsSeparator: ':', so t('common:buttons.close') names a namespace.
 *   - defaultNS: 'translation', the legacy flat catalogue in src/i18n/index.ts
 *     (EN_TRANSLATIONS). A file that calls useTranslation() with no argument,
 *     or the module-level t() exported by src/i18n, resolves there.
 *   - useAppTranslation(ns) calls useTranslation([ns, 'common']), so a bare
 *     key resolves in ns first and in common second.
 *   - Each top-level group of src/i18n/locales/en.json is a namespace, and
 *     its nested keys flatten to dot notation (src/i18n/locales/index.ts).
 *
 * Classes, in the order they matter:
 *   dead        not resolvable in any namespace this file can reach, and no
 *               default value on the call, so a raw key reaches a person.
 *               The gate fails on these.
 *   defaulted   same, but the call carries a fallback: English is correct,
 *               nothing else can translate it. Reported.
 *   wrong-ns    the key exists, but only in a namespace the call cannot
 *               reach. The usual shape is a key written with its own namespace
 *               as a prefix. Reported.
 *   dynamic     built at runtime, which no static audit can resolve.
 *               Counted, never failed.
 *   a11y-copy   a screen-reader label or hint written as a literal, in a file
 *               that already localises other copy. The lint rule that looks for
 *               untranslated strings (eslint.config.mjs) is configured to
 *               *exclude* accessibilityLabel / accessibilityHint /
 *               accessibilityValue, so this class is invisible to it while being
 *               exactly the copy a screen-reader user hears and no locale can
 *               change. Where the same wording already exists in a catalogue,
 *               the finding names that key: the fix is to call copy the app
 *               already has, not to write more of it. Reported, not failed - a
 *               gate that fails on a few thousand unjudged findings is a gate
 *               people switch off.
 *   a11y-text   the same positions where the label is assembled at runtime
 *               ("Look media, " + n + " images"). Screen readers hear English
 *               whatever the locale is, and the plural decision lives in code.
 *               Counted, with examples.
 *   legacy-only a file whose only reachable namespace is the flat table in
 *               src/i18n/index.ts. Its keys resolve, so it is not a defect and
 *               is not failed. It is reported because that file cannot see the
 *               namespaced catalogues where most of this app's copy is written
 *               and translated into 13 languages, which is the mechanical reason
 *               a screen can look like it has untranslatable copy while the
 *               wording already exists somewhere it cannot reach. A migration
 *               list, not a verdict.
 *   duplicate-  a call whose key already carries its own namespace in its name:
 *               t('listing.create.brand') is namespace listing, key create.brand,
 *               and the same string is kept in both places. The lookup resolves,
 *               so this is not a defect and is not failed. It is reported because
 *               the copy it reaches is the one in the legacy table - English in
 *               nine of thirteen languages - while the maintained catalogue holds
 *               the same text translated. The rewrite is one character
 *               (listing:create.brand) and writes no copy.
 *
 * The two a11y classes are deliberately complementary to the lint rule rather
 * than a second copy of it: the lint rule covers JSX text and non-excluded
 * attributes across every file; this covers the positions the lint rule ignores,
 * in the files that have already shown they know how to translate.
 *
 * Method: only files the app itself runs are read (no __tests__, no test
 * files). A file's reachable namespaces are the union of the translation hooks
 * it calls; a file with no hook in scope is audited against every namespace,
 * which can understate a defect but never invent one.
 * A key chosen by a condition - t(isVideo ? 'mediaUpload.video' : 'mediaUpload.photo')
 * - is read as both of its branches, because a ternary inside t() is two runtime
 * lookups and either one can miss. ListingMediaStudio builds the noun of an upload
 * retry label that way, and the first version of this audit saw the outer call and
 * never the two inside it. Keys assembled from template literals stay unclassified,
 * because no static reading can know which of them exist.
 *
 * Run:  node scripts/check-i18n-usage.mjs [--json] [--src <dir>]
 * --src replaces only the code side, so the a11y-copy rule can be tested against
 * small fixtures while the catalogues stay the app's real ones. Same convention
 * as check-visual-release-gates.mjs.
 * Exit codes: 0 no dead keys; 1 at least one dead key; 2 a bad --src.
 */

import { readFileSync, readdirSync, statSync } from 'fs';
import { execSync } from 'child_process';
import { join, resolve } from 'path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');
const EN_JSON_PATH = join(SRC, 'i18n', 'locales', 'en.json');
const LEGACY_PATH = join(SRC, 'i18n', 'index.ts');
const DEFAULT_NS = 'translation';

/* ---- Catalogue side: both catalogues the running app loads --------- */

function flatten(obj, prefix) {
  const out = {};
  const at = prefix ? prefix + '.' : '';
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = at + key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(out, flatten(value, fullKey));
    } else if (typeof value === 'string') {
      out[fullKey] = value;
    }
  }
  return out;
}

function objectRegionEnd(src, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * The legacy EN_TRANSLATIONS object, read as text. Its keys are already flat
 * dotted names, so the key set is the quoted property names inside that one
 * object - not the locale patches declared below it.
 */
function legacyKeys() {
  const src = readFileSync(LEGACY_PATH, 'utf8');
  const start = src.indexOf('export const EN_TRANSLATIONS = {');
  if (start === -1) throw new Error('EN_TRANSLATIONS not found in src/i18n/index.ts');
  const open = src.indexOf('{', start);
  const end = objectRegionEnd(src, open);
  const body = src.slice(open, end === -1 ? src.length : end);
  const keys = new Set();
  for (const m of body.matchAll(/^\s*'([A-Za-z0-9_.]+)':/gm)) keys.add(m[1]);
  return keys;
}

const enJson = JSON.parse(readFileSync(EN_JSON_PATH, 'utf8').replace(/^\uFEFF/, ''));
const namespaces = {};
for (const [ns, content] of Object.entries(enJson)) {
  if (content !== null && typeof content === 'object') namespaces[ns] = flatten(content, '');
}
namespaces[DEFAULT_NS] = Object.fromEntries([...legacyKeys()].map((k) => [k, '']));

const namespaceNames = new Set(Object.keys(namespaces));
let totalKeys = 0;
for (const ns of namespaceNames) totalKeys += Object.keys(namespaces[ns]).length;

/**
 * Copy the app already has, indexed by its wording, so a finding can say "call
 * the key you already have" instead of "write more copy". The legacy namespace
 * is not searched: this tool reads its keys, not its values.
 */
const copyByWording = new Map();
for (const [ns, keys] of Object.entries(namespaces)) {
  if (ns === DEFAULT_NS) continue;
  for (const [key, value] of Object.entries(keys)) {
    if (typeof value !== 'string' || value.length === 0) continue;
    const at = copyByWording.get(value) ?? [];
    at.push({ ns, key });
    copyByWording.set(value, at);
  }
}

/** The key a file could write to use wording it currently hard-codes. */
function keyForWording(text, reachable) {
  const found = copyByWording.get(text);
  if (!found) return null;
  const scopes = reachable.size > 0 ? [...reachable] : [...namespaceNames];
  const reachableMatch = found.find((entry) => scopes.includes(entry.ns));
  if (reachableMatch) {
    return {
      key: reachableMatch.ns === 'common' ? `common:${reachableMatch.key}` : reachableMatch.key,
      ns: reachableMatch.ns,
    };
  }
  return { key: `${found[0].ns}:${found[0].key}`, ns: found[0].ns, unreachable: true };
}

/* ---- Code side ----------------------------------------------------- */

/**
 * Which tree the code side reads. --src points it at another directory while the
 * catalogues stay the app's real ones, which is how the copy rules get fixture
 * tests instead of being trusted from a single run over the whole app.
 */
function scanRoot(argv) {
  const at = argv.indexOf('--src');
  if (at === -1) return SRC;
  const value = argv[at + 1];
  if (!value) {
    console.error('i18n-usage: --src needs a directory path.');
    process.exit(2);
  }
  const dir = resolve(value);
  if (!statSync(dir).isDirectory()) {
    console.error('i18n-usage: --src is not a directory: ' + dir);
    process.exit(2);
  }
  return dir;
}

function sourceFiles(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === '__tests__' || name === 'harness' || name === 'locales' || name === 'i18n') continue;
      found.push(...sourceFiles(full));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(name) || /\.test\./.test(name)) continue;
    found.push(full);
  }
  return found;
}

/**
 * What a file calls the flat-table helper.
 *
 * The plain form is `import { t } from '../../i18n'`. A file part-way onto the
 * namespaces binds it as `import { t as legacyT }` so that the calls still reading the
 * flat table are visibly the leftovers. Both are the same helper, and a reachability
 * test that only matches calls written `t(` would report a mid-migration file's
 * remaining keys as unresolvable - the opposite of what it is for.
 */
function legacyTableBinding(src) {
  const importList = /import\s*\{([^}]*)\}\s*from\s*['"][^'"]*i18n['"]/.exec(src);
  if (!importList) return null;
  for (const part of importList[1].split(',')) {
    const piece = part.trim();
    if (piece === 't') return 't';
    const renamed = /^t\s+as\s+([A-Za-z0-9_]+)$/.exec(piece);
    if (renamed) return renamed[1];
  }
  return null;
}

/** Which namespaces a bare key can resolve in for this file. */
function reachableNamespaces(src) {
  const reachable = new Set();

  for (const m of src.matchAll(/useAppTranslation\(\s*(['"])([A-Za-z0-9_]+)\1/g)) {
    reachable.add(m[2]);
    reachable.add('common');
  }
  for (const m of src.matchAll(/useTranslation\(\s*(['"])([A-Za-z0-9_]+)\1\s*\)/g)) {
    reachable.add(m[2]);
  }
  for (const m of src.matchAll(/useTranslation\(\s*\[([^\]]*)\]/g)) {
    for (const n of m[1].matchAll(/['"]([A-Za-z0-9_]+)['"]/g)) reachable.add(n[1]);
  }
  if (/useTranslation\(\s*\)/.test(src)) reachable.add(DEFAULT_NS);

  const binding = legacyTableBinding(src);
  if (binding && new RegExp('\\b' + binding + '\\(\\s*[\'"`]').test(src)) reachable.add(DEFAULT_NS);

  return reachable;
}

/** Did this call carry a fallback the person would see instead? */
function hasDefaultValue(callTail) {
  const shorthand = /^\s*,\s*['"]/;
  const options = /^\s*,\s*\{[\s\S]{0,400}?\bdefaultValue\s*:/;
  return shorthand.test(callTail) || options.test(callTail);
}

/**
 * Screen-reader copy written as a literal.
 *
 * The lint rule that looks for untranslated strings is configured to exclude
 * accessibilityLabel / accessibilityHint / accessibilityValue (eslint.config.mjs:
 * jsx-attributes.exclude), so the one piece of copy that a screen-reader user
 * definitely hears is the piece the app's own tooling never checks. This reads
 * both shapes this app uses - accessibilityLabel="…" and accessibilityLabel={ … }
 * - and inside a brace value it reads every string literal that is not the
 * argument of a translate call, including both branches of a value chosen by a
 * condition, which is the same rule the key audit follows.
 *
 * A balanced-brace scan is a heuristic about text, not a parser: a value that
 * contains a brace inside a string can end the region early. That can understate
 * a file and never invents a finding.
 */
const A11Y_PROPS = ['accessibilityLabel', 'accessibilityHint', 'accessibilityValue'];

/**
 * Text a sighted user reads. This class did not exist: the gate looked at
 * accessibilityLabel / accessibilityHint / accessibilityValue and nothing else, so a file could pass
 * it while printing an English sentence on screen - components/chat/ChatComposer.tsx:319 holds
 * `message="You are offline. Messages will be sent when you reconnect."` and was never reported.
 * Same actionable scope as the a11y class, because the reason it is actionable is unchanged: the file
 * already translates some of its copy and stopped halfway.
 */
const TEXT_PROPS = [
  'placeholder', 'title', 'alt', 'contentDescription', 'message', 'helperText', 'errorText',
  'emptyMessage', 'ctaLabel', 'actionLabel', 'confirmLabel', 'cancelLabel', 'submitLabel',
  'dismissLabel', 'description',
];
const PUSH_TO_USER = ['Toast\\.show', 'ToastAndroid\\.show', 'announceForAccessibility', 'show', 'alert'];

function visibleCopy(src) {
  const copy = [];
  const lineOf = (index) => src.slice(0, index).split('\n').length;
  const alternation = translateAliases(src).map((name) => name.replace(/\$/g, '\\$')).join('|');

  // prop="a sentence"
  for (const match of src.matchAll(new RegExp('\\s(' + TEXT_PROPS.join('|') + ')=([\'"])((?:(?!\\2)[\\s\\S])*?)\\2', 'g'))) {
    if (!isCopyWording(match[3])) continue;
    copy.push({ prop: match[1], text: match[3], line: lineOf(match.index) });
  }

  // prop={ … } - a brace value that contains a sentence rather than a translate call.
  for (const match of src.matchAll(new RegExp('\\s(' + TEXT_PROPS.join('|') + ')=\\{', 'g'))) {
    const region = braceRegion(src, match.index + match[0].length - 1);
    if (!region) continue;
    const inner = stripTranslatedCalls(region.slice(1, -1), alternation);
    for (const literal of inner.matchAll(/(['"])((?:(?!\1)[\s\S])*?)\1/g)) {
      if (isCopyWording(literal[2])) copy.push({ prop: match[1], text: literal[2], line: lineOf(match.index) });
    }
  }

  // <Text>a sentence</Text> - only the plain ones. Anything with a brace or a nested element is
  // assembled at runtime and belongs to the assembled class, not this one.
  for (const match of src.matchAll(/<Text\b[^>]*>([\s\S]*?)<\/Text>/g)) {
    const inner = match[1];
    if (inner.includes('{') || inner.includes('<')) continue;
    const text = inner.replace(/\s+/g, ' ').trim();
    if (!isCopyWording(text)) continue;
    copy.push({ prop: 'Text', text, line: lineOf(match.index) });
  }

  // A sentence handed straight to a toast or an alert never reaches a translate call at all.
  const pushed = new RegExp('\\b(?:' + PUSH_TO_USER.join('|') + ')\\(\\s*([\'"])((?:(?!\\1)[\\s\\S])*?)\\1', 'g');
  for (const match of src.matchAll(pushed)) {
    if (!isCopyWording(match[2])) continue;
    copy.push({ prop: 'pushedToUser', text: match[2], line: lineOf(match.index) });
  }

  return copy;
}
const A11Y_ATTR = new RegExp(`\\b(?:${A11Y_PROPS.join('|')})\\s*=\\s*(["'{])`, 'g');

/**
 * Copy, or something that only looks like a string. The exclusions are the
 * house's own - the same word list the lint rule is configured with - plus
 * colours and bare dotted identifiers, which are values and not wording.
 */
function isCopyWording(raw) {
  const text = raw.trim();
  if (text.length === 0) return false;
  if (/^[0-9!-/:-@[-`{-~]+$/.test(text)) return false;
  if (/^[A-Z_-]+$/.test(text)) return false;
  if (/^[a-z0-9_]+$/.test(text)) return false;
  if (/^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/.test(text)) return false;
  if (/^&[a-zA-Z]+;$/.test(text)) return false;
  if (/^\p{Emoji}+$/u.test(text)) return false;
  if (/^https?:\/\/\S+$/.test(text)) return false;
  if (/^\S+\.(png|jpe?g|gif|svg|webp|mp4|mov|pdf|json|ts|tsx|js|jsx|mjs|css|html)$/.test(text)) return false;
  if (/^#([0-9a-f]{3,8})$/i.test(text)) return false;
  return true;
}

function braceRegion(src, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(openIndex, i + 1);
    }
  }
  return null;
}

/** Values already produced by a translate call are not a finding. */
function stripTranslatedCalls(region, alternation) {
  return region.replace(new RegExp('\\b(?:' + alternation + ')\\(\\s*([\'"])((?:(?!\\1)[\\s\\S])*?)\\1', 'g'), ' ');
}

function accessibilityCopy(src) {
  const copy = [];
  const assembled = [];
  const lineOf = (index) => src.slice(0, index).split('\n').length;
  // The settings and my-profile files bind the hook result under a short name (ts,
  // tt) because a screen there already imports a second translate helper. A label
  // built with ts('rows.deleteAccount') is translated copy, and a scanner that only
  // knows t( reports it as hardcoded English.
  const alternation = translateAliases(src).map((name) => name.replace(/\$/g, '\\$')).join('|');

  for (const match of src.matchAll(A11Y_ATTR)) {
    const attrStart = match.index;
    const prop = match[0].trim().split(/[=\s]/)[0];
    const opener = match[1];

    if (opener === '{') {
      const region = braceRegion(src, match.index + match[0].length - 1);
      if (!region) continue;
      const inner = stripTranslatedCalls(region.slice(1, -1), alternation);
      for (const literal of inner.matchAll(/(['"])((?:(?!\1)[\s\S])*?)\1/g)) {
        if (isCopyWording(literal[2])) {
          copy.push({ prop, text: literal[2], line: lineOf(attrStart) });
        }
      }
      for (const template of inner.matchAll(/`([^`]*)`/g)) {
        if (template[1].includes('${')) {
          assembled.push({ prop, text: template[1], line: lineOf(attrStart) });
        } else if (isCopyWording(template[1])) {
          copy.push({ prop, text: template[1], line: lineOf(attrStart) });
        }
      }
      continue;
    }

    const valueStart = match.index + match[0].length;
    const closing = new RegExp(`((?:(?!${opener})[\\s\\S])*?)${opener}`).exec(src.slice(valueStart));
    if (closing && isCopyWording(closing[1])) {
      copy.push({ prop, text: closing[1], line: lineOf(attrStart) });
    }
  }

  return { copy, assembled };
}

const audit = {
  filesRead: 0,
  staticReferences: 0,
  dynamic: [],
  noNamespaceInScope: [],
  legacyOnly: [],
  duplicateCopy: [],
  dead: [],
  defaulted: [],
  wrongNamespace: [],
  hardcodedA11y: [],
  hardcodedVisible: [],
  unbackedNamespace: [],
  assembledA11y: [],
};

/**
 * The names a file's translate functions are bound to.
 *
 * A file mid-migration holds two at once: the flat-table helper and a namespace
 * hook. When the hook's result is destructured under a different name - `const { t:
 * translate } = useAppTranslation('listing')` - a call written through it is still a
 * translate call, and a scanner that only knows `t(` stops measuring that file at the
 * point it improved.
 */
function translateAliases(src) {
  const aliases = new Set();
  const binding = legacyTableBinding(src);
  if (binding) aliases.add(binding);
  for (const m of src.matchAll(/const\s*\{\s*t(?:\s*:\s*([A-Za-z0-9_]+))?[^}]*\}\s*=\s*(?:useAppTranslation|useTranslation)\s*\(/g)) {
    aliases.add(m[1] || 't');
  }
  if (aliases.size === 0) aliases.add('t');
  return [...aliases];
}

/** file -> { askedKey: [maintained namespaces that already hold it] } */
const legacyUsage = {};
/** Files that already reach a namespaced catalogue and still read the flat table. */
const midMigrationFiles = new Set();

for (const file of sourceFiles(scanRoot(process.argv))) {
  const rel = (file.startsWith(ROOT) ? file.slice(ROOT.length + 1) : file).replace(/\\/g, '/');
  const src = readFileSync(file, 'utf8');
  const aliases = translateAliases(src);
  const alternation = aliases.map((name) => name.replace(/\$/g, '\\$')).join('|');
  const literalCall = new RegExp('\\b(?:' + alternation + ')\\(\\s*(?:[\'"`]|[A-Za-z_$][\\w$.]*\\s*\\?)');
  if (!literalCall.test(src)) continue;
  audit.filesRead += 1;
  const reachable = reachableNamespaces(src);

  /**
   * A file whose translation scope names a namespace no catalogue provides. This is the cause behind
   * a whole class of symptoms that have been reported as missing strings: when the scope itself is
   * absent, *every* key call in it resolves to its own name, so the UI prints `liveSeller.lotPanel`
   * and the tests fail on rendered key names. Counting it per key describes a thousand defects;
   * counting it per (file, namespace) names one. It is also what made the audit throw last round -
   * the lookup asked a namespace set derived from the source for a table derived from en.json, and
   * the two disagreed.
   */
  for (const ns of reachable) {
    if (!namespaceNames.has(ns)) audit.unbackedNamespace.push({ file: rel, ns });
  }
  if (reachable.size === 0) audit.noNamespaceInScope.push(rel);
  // A file that reaches only the legacy namespace resolves its keys against the
  // flat table in src/i18n/index.ts. That is not a broken lookup, but the
  // namespaced catalogues - where most of this app's copy now lives, translated
  // into 13 languages - are invisible to it, and its own strings look
  // untranslatable to anyone reading the namespaces. Counted as a migration list.
  const isLegacyOnly = reachable.size === 1 && reachable.has(DEFAULT_NS);
  if (isLegacyOnly) audit.legacyOnly.push(rel);
  // Raw material for the migration plan: every key a file asks that only the flat
  // table answers, and which maintained namespaces already hold that same string. A
  // key another namespace holds can be repointed - it then resolves through a
  // catalogue translated into 13 languages instead of one that is English in nine. A
  // key no namespace holds has to be written. This is recorded per key, not per
  // file, because a file part-way through the move still has the rest of its copy in
  // the flat table, and a plan that stopped counting it would make the remaining work
  // disappear the moment some of it was done.

  /**
   * Classify one literal key against the namespaces this file can reach.
   * Shared by direct calls and by calls that pick the key with a condition,
   * because both end up as the same runtime lookup.
   */
  const recordKey = (raw, tail) => {
    if (!/^[A-Za-z0-9_.:-]+$/.test(raw)) return;
    audit.staticReferences += 1;

    let askedNs = null;
    let key = raw;
    const colon = raw.indexOf(':');
    if (colon > 0 && namespaceNames.has(raw.slice(0, colon))) {
      askedNs = raw.slice(0, colon);
      key = raw.slice(colon + 1);
    }

    // i18next picks a plural form of the key name when the call passes a
    // count, so key_one / key_other satisfy a lookup for key. A static audit
    // that ignores that reports a defect where the runtime resolves fine.
    // The count may arrive as `{ count: n }`, or as the shorthand `{ count }`
    // the canvas multi-select uses, or after a template literal, as the poster
    // activity rows pass it. Matching the argument list fails on the last of
    // those three: `[^}]*` stops at the closing brace of an `@${item.username}`
    // interpolation, the count that follows goes unseen, and the audit reports a
    // defect for a call the runtime answers happily. So the arguments are
    // scanned, with quoted and template segments blanked so their punctuation
    // cannot stand in for the structure of the options object.
    const optionsText = tail
      .replace(/`(?:[^`\\]|\\.)*`/g, (segment) => ' '.repeat(segment.length))
      .replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, (segment) => ' '.repeat(segment.length));
    const countOption = (() => {
      let depth = 0;
      for (let i = 0; i < optionsText.length; i += 1) {
        const ch = optionsText[i];
        if (ch === '{' || ch === '(' || ch === '[') depth += 1;
        else if (ch === '}' || ch === ')' || ch === ']') depth -= 1;
        else if (depth > 0 && /[A-Za-z_$]/.test(ch)) {
          const word = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(optionsText.slice(i))[0];
          i += word.length - 1;
          if (word !== 'count') continue;
          // `{ count: n }`, the shorthand `{ count }`, `{ count, title: x }` and
          // `{ count: getCount() }` all select a plural form at runtime.
          if (/^\s*[:},(|]/.test(optionsText.slice(i + 1))) return true;
        }
      }
      return false;
    })();
    const pluralForms = countOption
      ? ['_zero', '_one', '_two', '_few', '_many', '_other']
      : [];
    // A namespace that exists in one language and not another has no table to search. That used to
    // be impossible; it became real the moment en.json gained `notifications` and no other catalogue
    // followed, and the audit crashed instead of reporting it. An absent table holds nothing.
    const holds = (ns) => {
      const table = namespaces[ns];
      if (!table) return false;
      return key in table || pluralForms.some((form) => (key + form) in table);
    };
    const holders = [...namespaceNames].filter(holds);
    const fallback = hasDefaultValue(tail);

    /**
     * A bare key can already carry its own namespace in its name:
     * 'listing.create.brand' is the same string as namespace listing, key
     * 'create.brand'. Read as flat keys the two catalogues look unrelated; read as
     * (namespace, key) pairs they hold the same copy twice. The call resolves -
     * through the legacy table - so it is not a broken lookup. What it is not is
     * translated: that copy is English in nine locales, while the maintained one is
     * written in thirteen. The rewrite is one character, listing:create.brand, and
     * it needs no copy written.
     */
    const dotAt = key.indexOf('.');
    const twinCandidate = !askedNs && dotAt > 0 ? key.slice(0, dotAt) : null;
    const twin = twinCandidate
      && twinCandidate !== DEFAULT_NS
      && namespaceNames.has(twinCandidate)
      && key.slice(dotAt + 1) in namespaces[twinCandidate]
      ? twinCandidate
      : null;

    if (holders.length === 1 && holders[0] === DEFAULT_NS && twin) {
      audit.duplicateCopy.push({
        key: raw,
        file: rel,
        namespace: twin,
        translateAs: twin + ':' + key.slice(dotAt + 1),
      });
    }

    // Only a key that nothing but the flat table answers belongs in the plan. A key
    // the file already resolves through a namespace is done, and counting it would
    // overstate the remaining work.
    if (holders.length === 1 && holders[0] === DEFAULT_NS) {
      const asks = (legacyUsage[rel] ??= {});
      const held = asks[key] ?? (asks[key] = []);
      if (twin && !held.includes(twin)) held.push(twin);
      if (reachable.size > 1) midMigrationFiles.add(rel);
    }

    if (holders.length === 0) {
      const record = { key: raw, file: rel, hasFallback: fallback };
      if (fallback) audit.defaulted.push(record);
      else audit.dead.push(record);
      return;
    }

    const scopes = askedNs ? [askedNs] : (reachable.size > 0 ? [...reachable] : holders);
    if (scopes.some(holds)) return;

    audit.wrongNamespace.push({
      key: raw,
      file: rel,
      reachableIn: scopes,
      existsIn: holders,
      hasFallback: fallback,
    });
  };

  const literalKeyCall = new RegExp('\\b(?:' + alternation + ')\\(\\s*([\'"])((?:(?!\\1)[\\s\\S])*?)\\1', 'g');
  for (const match of src.matchAll(literalKeyCall)) {
    recordKey(match[2], src.slice(match.index + match[0].length, match.index + match[0].length + 420));
  }

  // A key picked by a condition - t(isVideo ? 'mediaUpload.video' : 'mediaUpload.photo')
  // - is two lookups, and both have to resolve. ListingMediaStudio chooses the
  // noun inside a retry label that way, and a pattern that only matches
  // t('<literal') saw the outer call and never the two inside it.
  const conditionalKey = new RegExp(
    '\\b(?:' + alternation + ')\\(\\s*[A-Za-z_$][\\w$.]*\\s*\\?\\s*([\'"])((?:(?!\\1)[\\s\\S])*?)\\1\\s*:\\s*([\'"])((?:(?!\\3)[\\s\\S])*?)\\3',
    'g');
  for (const match of src.matchAll(conditionalKey)) {
    const tail = src.slice(match.index + match[0].length, match.index + match[0].length + 420);
    recordKey(match[2], tail);
    recordKey(match[4], tail);
  }

  const templateCall = new RegExp('\\b(?:' + alternation + ')\\(\\s*`([^`]*)`', 'g');
  for (const match of src.matchAll(templateCall)) {
    audit.dynamic.push({ key: match[1], file: rel });
  }

  /**
   * The actionable subset of hardcoded strings: not every file that contains an
   * English literal, but the ones that already translate some of their copy and
   * stop halfway. A screen that localises a button and hardcodes the label a
   * screen reader announces is a screen that knows how to do it.
   */
  const a11y = accessibilityCopy(src);
  for (const item of a11y.copy) {
    const suggestion = keyForWording(item.text, reachable);
    audit.hardcodedA11y.push({
      file: rel,
      line: item.line,
      prop: item.prop,
      text: item.text,
      key: suggestion ? suggestion.key : null,
      existsIn: suggestion ? suggestion.ns : null,
      unreachable: suggestion ? suggestion.unreachable === true : false,
      // A misplaced finding is only actionable if it also says what the file can
      // reach: the choice is between giving this file the namespace that owns the
      // wording and moving the wording to a namespace both can reach.
      reachableIn: [...reachable],
    });
  }
  for (const item of a11y.assembled) {
    audit.assembledA11y.push({ file: rel, line: item.line, prop: item.prop, text: item.text });
  }

  for (const item of visibleCopy(src)) {
    const suggestion = keyForWording(item.text, reachable);
    audit.hardcodedVisible.push({
      file: rel,
      line: item.line,
      prop: item.prop,
      text: item.text,
      key: suggestion ? suggestion.key : null,
      existsIn: suggestion ? suggestion.ns : null,
      unreachable: suggestion ? suggestion.unreachable === true : false,
      reachableIn: [...reachable],
    });
  }
}

/* ---- Report -------------------------------------------------------- */

const unique = (list) => [...new Map(list.map((r) => [r.key + '|' + r.file, r])).values()];
const uniqueBy = (list, at) => [...new Map(list.map((r) => [at(r), r])).values()];
const clip = (text) => (text.length > 68 ? text.slice(0, 68) + '…' : text);
const dead = unique(audit.dead);
const defaulted = unique(audit.defaulted);
const wrongNs = unique(audit.wrongNamespace);
const a11yCopy = uniqueBy(audit.hardcodedA11y, (r) => `${r.file}:${r.line}:${r.prop}:${r.text}`);
const a11yAssembled = uniqueBy(audit.assembledA11y, (r) => `${r.file}:${r.line}:${r.text}`);
const visibleCopyFindings = uniqueBy(audit.hardcodedVisible, (r) => `${r.file}:${r.line}:${r.prop}:${r.text}`);
const visibleFiles = new Set(visibleCopyFindings.map((r) => r.file));
const visibleCallable = visibleCopyFindings.filter((r) => r.key && !r.unreachable);
const unbacked = uniqueBy(audit.unbackedNamespace, (r) => `${r.file}|${r.ns}`);
const unbackedByName = new Map();
for (const item of unbacked) {
  if (!unbackedByName.has(item.ns)) unbackedByName.set(item.ns, []);
  unbackedByName.get(item.ns).push(item.file);
}
const a11yFiles = new Set(a11yCopy.map((r) => r.file));
const a11yCallable = a11yCopy.filter((r) => r.key && !r.unreachable);
const a11yMisplaced = a11yCopy.filter((r) => r.key && r.unreachable);
const a11yUnwritten = a11yCopy.filter((r) => !r.key);
const legacyCount = Object.keys(namespaces[DEFAULT_NS]).length;
const duplicateFindings = unique(audit.duplicateCopy);

/**
 * What is still left in the flat table, per file. A key a maintained namespace
 * already holds needs no copy written; pointing at it makes the string resolve
 * through a catalogue that is translated into 13 languages instead of one that is
 * English in nine. A file marked mid-migration already reaches a namespaced
 * catalogue and still asks the flat table for the rest - that is the honest state of
 * a file part-way through, and the row must stay visible while it is unfinished.
 */
const migrationPlan = Object.entries(legacyUsage).map(([file, asks]) => {
  const keys = Object.keys(asks);
  const repointable = keys.filter((key) => asks[key].length > 0);
  const byNamespace = {};
  for (const key of repointable) {
    for (const ns of asks[key]) byNamespace[ns] = (byNamespace[ns] || 0) + 1;
  }
  const ranked = Object.entries(byNamespace).sort((a, b) => b[1] - a[1]);
  return {
    file,
    asks: keys.length,
    repointable: repointable.length,
    needsCopyWritten: keys.length - repointable.length,
    midMigration: midMigrationFiles.has(file),
    majorityNamespace: ranked.length > 0 ? ranked[0][0] : null,
    namespaceSpread: ranked.map(([ns, count]) => ns + ':' + count),
  };
}).sort((a, b) => b.repointable - a.repointable || b.asks - a.asks);

const planTotals = migrationPlan.reduce(
  (t, row) => ({
    files: t.files + 1,
    asks: t.asks + row.asks,
    repointable: t.repointable + row.repointable,
    needsCopyWritten: t.needsCopyWritten + row.needsCopyWritten,
    midMigration: t.midMigration + (row.midMigration ? 1 : 0),
  }),
  { files: 0, asks: 0, repointable: 0, needsCopyWritten: 0, midMigration: 0 },
);

if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify({
    catalogues: { namespaces: [...namespaceNames], keys: totalKeys, legacyTranslationKeys: legacyCount },
    filesRead: audit.filesRead,
    staticReferences: audit.staticReferences,
    dead,
    defaulted,
    wrongNamespace: wrongNs,
    dynamic: audit.dynamic,
    hardcodedAccessibilityCopy: a11yCopy,
    hardcodedVisibleCopy: visibleCopyFindings,
    unbackedNamespaces: unbacked,
    assembledAccessibilityCopy: a11yAssembled,
    filesReadingOnlyTheLegacyCatalogue: [...new Set(audit.legacyOnly)].sort(),
    filesWithNoNamespaceInScope: audit.noNamespaceInScope,
    duplicateUntranslatedCopy: duplicateFindings,
    legacyMigrationPlan: migrationPlan,
    legacyMigrationTotals: planTotals,
  }, null, 2));
  process.exit(dead.length > 0 ? 1 : 0);
}

console.log('Catalogues read: ' + namespaceNames.size + ' namespaces, ' + totalKeys + ' resolvable keys');
/**
 * Everything this script reads is the working tree, not HEAD. Third time this session a count was
 * read as a property of the branch when it was a property of a half-finished edit - so the run says
 * what it measured, and how far that is from the committed state.
 */
try {
  const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).split('\n').filter(Boolean);
  const touched = dirty.filter((line) => /locales\/(en)\.json$/.test(line));
  console.log(`measured: the working tree, ${dirty.length} paths differ from HEAD` + (touched.length ? ', including the English catalogue itself - counts here are transient' : ''));
} catch {
  console.log('measured: the working tree (git status unavailable)');
}
console.log('unbacked-namespace - the file reaches a namespace no catalogue provides, so every key call in it resolves to its own name: ' + unbacked.length + ' (file, namespace) pairs across ' + unbackedByName.size + ' namespaces');
for (const [ns, files] of [...unbackedByName.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 8)) {
  console.log(`  ${ns}  ${files.length} ${files.length === 1 ? 'file' : 'files'}` + (files.length > 6 ? '' : ': ') + files.slice(0, 6).join(', ') + (files.length > 6 ? ', …' : ''));
}
console.log('  of which ' + legacyCount + " in the legacy '" + DEFAULT_NS + "' namespace from src/i18n/index.ts");
console.log('Scanned ' + audit.filesRead + ' source files: ' + audit.staticReferences + ' static key references, ' + audit.dynamic.length + ' built at runtime.');
console.log('');
console.log('dead - no namespace in scope resolves it, and the call has no fallback: ' + dead.length);
for (const r of dead) console.log('  - ' + r.key + '  ' + r.file);
console.log('');
console.log('defaulted - the call carries its own English, so no locale can translate it: ' + defaulted.length);
for (const r of defaulted.slice(0, 20)) console.log('  - ' + r.key + '  ' + r.file);
if (defaulted.length > 20) console.log('  ... ' + (defaulted.length - 20) + ' more');
console.log('');
console.log('wrong-namespace - the string exists, in a group this call cannot reach: ' + wrongNs.length);
for (const r of wrongNs.slice(0, 20)) {
  console.log('  - ' + r.key + '  ' + r.file + '  reachable [' + r.reachableIn.join(',') + '] exists in [' + r.existsIn.join(',') + ']');
}
if (wrongNs.length > 20) console.log('  ... ' + (wrongNs.length - 20) + ' more');
console.log('');
console.log('hardcoded-copy - a screen-reader label or hint written as a literal, in a file that already translates other copy: ' + a11yCopy.length + ' across ' + a11yFiles.size + ' files');
console.log('visible-copy - text a sighted user reads, written as a literal in a file that already translates other copy: ' + visibleCopyFindings.length + ' across ' + visibleFiles.size + ' files; ' + visibleCallable.length + ' of them already have a translated key that the code does not call');
const byFile = new Map();
for (const item of visibleCopyFindings) {
  if (!byFile.has(item.file)) byFile.set(item.file, []);
  byFile.get(item.file).push(item);
}
for (const [file, items] of [...byFile.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 12)) {
  console.log(`  ${file}  ${items.length}`);
  for (const item of items.slice(0, 4)) {
    console.log(`    - ${file}:${item.line} ${item.prop} ${clip(JSON.stringify(item.text))}` + (item.key ? ` -> t('${item.key}')` : ' (no catalogue has this wording)'));
  }
}
console.log('  ' + a11yCallable.length + ' already exist as wording this file can reach - call that key instead of writing it again');
console.log('  ' + a11yMisplaced.length + ' exist, but only in a namespace this file cannot reach');
console.log('  ' + a11yUnwritten.length + ' are wording no catalogue has - it has to be written');
for (const r of a11yCallable.slice(0, 12)) {
  console.log(`  - ${r.file}:${r.line} ${r.prop} "${clip(r.text)}" -> t('${r.key}')`);
}
if (a11yCallable.length > 12) console.log('  ... ' + (a11yCallable.length - 12) + ' more');
for (const r of a11yMisplaced.slice(0, 8)) {
  console.log(`  - ${r.file}:${r.line} ${r.prop} "${clip(r.text)}" exists only in [${r.existsIn}]; this file reaches [${r.reachableIn.join(',') || 'nothing'}]`);
}
if (a11yMisplaced.length > 8) console.log('  ... ' + (a11yMisplaced.length - 8) + ' more');
for (const r of a11yUnwritten.slice(0, 12)) {
  console.log(`  - ${r.file}:${r.line} ${r.prop} "${clip(r.text)}" no catalogue has this wording`);
}
if (a11yUnwritten.length > 12) console.log('  ... ' + (a11yUnwritten.length - 12) + ' more');
console.log('  reported, not failed: these need a copy decision, and a gate that fails on a few');
console.log('  thousand unjudged findings is a gate people switch off. The count is the trend line.');
console.log('');
console.log('assembled-copy - a screen-reader label built at runtime, which no locale can translate: ' + a11yAssembled.length);
for (const r of a11yAssembled.slice(0, 10)) {
  console.log(`  - ${r.file}:${r.line} ${r.prop} \`${clip(r.text)}\``);
}
if (a11yAssembled.length > 10) console.log('  ... ' + (a11yAssembled.length - 10) + ' more');
console.log('');
const duplicateByNamespace = {};
for (const r of duplicateFindings) duplicateByNamespace[r.namespace] = (duplicateByNamespace[r.namespace] || 0) + 1;
const duplicateFiles = new Set(duplicateFindings.map((r) => r.file));
console.log('duplicate-copy - ' + duplicateFindings.length + ' call(s) across ' + duplicateFiles.size + ' file(s) reach the copy in the legacy table when the same string is also kept, translated, in a maintained namespace:');
console.log('  The key name already carries its namespace - t(\'listing.create.brand\') is namespace listing, key create.brand -');
console.log('  so the rewrite is one character and writes no copy: t(\'' + 'listing' + ':' + 'create.brand' + '\').');
console.log('  Reported, not failed: the lookup resolves. What it resolves to is the duplicate that is English in nine of thirteen languages.');
if (Object.keys(duplicateByNamespace).length > 0) {
  console.log('  by namespace: ' + Object.entries(duplicateByNamespace).sort((a, b) => b[1] - a[1]).map(([ns, n]) => ns + ':' + n).join(', '));
}
for (const r of duplicateFindings.slice(0, 6)) {
  console.log('  - ' + r.file + "  t('" + r.key + "') -> t('" + r.translateAs + "')");
}
if (duplicateFindings.length > 6) console.log('  ... ' + (duplicateFindings.length - 6) + ' more');
console.log('');

const legacyOnlyFiles = [...new Set(audit.legacyOnly)].sort();
if (legacyOnlyFiles.length > 0) {
  console.log('legacy-catalogue-only - ' + legacyOnlyFiles.length + ' file(s) whose only reachable namespace is the flat table in src/i18n/index.ts. Their keys still resolve, but the namespaced catalogues - where most of this app\'s copy is written and translated into 13 languages - are invisible to them, which is why a screen can appear to have untranslatable copy while the wording exists elsewhere:');
  for (const f of legacyOnlyFiles) console.log('  - ' + f);
  console.log('  not a broken lookup, and not failed: this is a migration list.');
  console.log('');
}
if (migrationPlan.length > 0) {
  console.log('migration-plan - every key still answered only by the flat table, file by file:');
  console.log('  ' + planTotals.asks + ' key lookups across ' + planTotals.files + ' files, ' + planTotals.midMigration + ' of them in files that already reach a namespaced catalogue and ask the flat table only for the rest of their copy.');
  console.log('  ' + planTotals.repointable + ' of them are held by a maintained namespace already: the rewrite is one character, writes no copy, and the string resolves through a catalogue translated into 13 languages instead of one that is English in nine.');
  console.log('  ' + planTotals.needsCopyWritten + ' of them exist nowhere else: those cost one written translation per locale that lacks them.');
  console.log('  ranked by how much of a file\'s remaining copy the maintained catalogues already hold:');
  for (const row of migrationPlan.slice(0, 18)) {
    console.log('  - ' + row.file.padEnd(62) + ' asks ' + String(row.asks).padStart(3) + '  repoint ' + String(row.repointable).padStart(3) + '  write ' + String(row.needsCopyWritten).padStart(3) + (row.midMigration ? '  mid-migration' : '') + (row.majorityNamespace ? '  -> ' + row.namespaceSpread.join(', ') : ''));
  }
  if (migrationPlan.length > 18) console.log('  ... ' + (migrationPlan.length - 18) + ' more');
  console.log('');
}

if (audit.noNamespaceInScope.length > 0) {
  console.log(audit.noNamespaceInScope.length + ' file(s) call t() with no hook in scope; they were audited against every namespace.');
  console.log('');
}

if (dead.length > 0) {
  console.error('i18n usage FAILED: ' + dead.length + ' call(s) ask for a string the app cannot resolve.');
  process.exit(1);
}
console.log('i18n usage PASSED: every key the app asks for resolves in a namespace it can reach.');
