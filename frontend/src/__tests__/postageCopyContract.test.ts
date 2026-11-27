/**
 * PostageScreen is the seller's shipping contract, stated in the seller's own
 * language.
 *
 * This surface had its carrier rows wired through the `postage` catalogue and
 * everything below them — the option switches, the bundle rate picker, the
 * delivery row, the pricing disclaimer, the footer note, and the success toasts
 * — written as English sentences in the screen. Two different wordings for one
 * carrier quote in the same viewport ("from £3.25 · 2–4 days" in the summary,
 * `from {price} · {eta}` assembled by hand in the row) is the shape of the
 * problem: a translated string and a hand-built one side by side, where only
 * one of them can ever change language.
 *
 * So this checks the two things that keep it honest: every sentence the screen
 * renders comes out of a catalogue it can actually reach, and no English
 * sentence the catalogue already owns survives in the source as a literal.
 *
 * The failure wording is the part worth guarding. The store applies a settings
 * change at once, patches `PATCH /users/me/postage`, and rolls the visible
 * value back if the answer says no — so "Saved" said before the answer arrives
 * is a claim the app has not earned, and a switch that flips back with no
 * explanation is a control the reader cannot trust. The screen now distinguishes
 * a request that never left the device from a refusal, because those are
 * different facts and the seller's next action differs.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../i18n/locales/en.json';

const SOURCE = readFileSync(new URL('../screens/PostageScreen.tsx', import.meta.url), 'utf8');

/** The screen's own copy, with comments removed: a comment naming a section is
 *  an engineering note, not a sentence a reader is shown. */
const CODE = SOURCE
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/[^\n]*/g, '');

/**
 * The English catalogue the way the app reads it. `src/i18n/i18n.ts` flattens
 * each namespace's nested JSON into dotted literal keys and configures
 * `keySeparator: false`, so `variants.error.body` is one key rather than three
 * steps. A resolver that walks the nesting instead reports keys as missing that
 * the app resolves every day.
 */
const flatten = (node: unknown, prefix: string): Map<string, string> => {
  const out = new Map<string, string>();
  if (typeof node === 'string') {
    out.set(prefix, node);
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const child = flatten(value, prefix ? `${prefix}.${key}` : key);
    for (const [k, v] of child) out.set(k, v);
  }
  return out;
};

const NAMESPACES = new Map<string, Map<string, string>>(
  Object.entries(en as Record<string, unknown>).map(([ns, tree]) => [ns, flatten(tree, '')]),
);

/** `key` exactly as a call site wrote it, `ownNs` the namespace it bound.
 *  A plural sentence is authored as `day_one` / `day_other` and asked for by
 *  its base with a `count`, so the base resolves when its forms are there. */
const resolve = (key: string, ownNs: string): string | undefined => {
  const separator = key.indexOf(':');
  const ns = separator >= 0 ? key.slice(0, separator) : ownNs;
  const rest = separator >= 0 ? key.slice(separator + 1) : key;
  const table = NAMESPACES.get(ns);
  if (!table) return undefined;
  const direct = table.get(rest);
  if (typeof direct === 'string') return direct;
  const forms = ['zero', 'one', 'two', 'few', 'many', 'other']
    .map((form) => table.get(`${rest}_${form}`))
    .filter((value): value is string => typeof value === 'string');
  return forms.length > 0 ? forms.join('\n') : undefined;
};

/** Every `tp('…')` / `namespaceT('postage')('…')` call, with its full argument
 *  list — matching to the first `)` stops inside `formatFromFiat(...)` and
 *  reports a filled parameter as missing. */
const translationCalls = (source: string): Array<{ key: string; args: string }> => {
  const calls: Array<{ key: string; args: string }> = [];
  const pattern = /\b(?:tp|t)\('([^']+)'|namespaceT\('postage'\)\('([^']+)'/g;
  for (const match of source.matchAll(pattern)) {
    const key = match[1] ?? match[2];
    let index = (match.index ?? 0) + match[0].length;
    let depth = 1;
    while (index < source.length && depth > 0) {
      const char = source[index];
      if (char === '(') depth += 1;
      else if (char === ')') depth -= 1;
      index += 1;
    }
    calls.push({ key, args: source.slice((match.index ?? 0) + match[0].length, index) });
  }
  return calls;
};

/** The sentences that lived in the source as literals before this pass. If any
 *  of them reappears, the screen has re-hardcoded copy the catalogue owns. */
const WAS_HARDCODED = [
  'Shipping options',
  'Offer free shipping',
  'You cover postage',
  'Bundle discount',
  'Combined postage',
  'Discount per item in a bundle',
  'Pick a rate',
  'Delivery',
  'Manage delivery addresses for checkout',
  'Actual shipping costs are calculated at checkout',
  'You can override these defaults for individual items',
  'Combined postage on',
  'Combined postage off',
  'bundle discount set',
  ' · tracking',
];

describe('PostageScreen renders its copy from the catalogues', () => {
  it('asks for copy through the postage namespace', () => {
    expect(SOURCE).toContain("useAppTranslation('postage')");
  });

  it('owns none of the sentences the catalogue already carries', () => {
    const found = WAS_HARDCODED.filter((sentence) => CODE.includes(sentence));
    expect(found, `the screen still hard-codes: ${found.join(' | ')}`).toEqual([]);
  });

  it('assembles every carrier line from the same key the summary uses', () => {
    // One carrier quote, one wording. A hand-built `from {price} · {eta}` next
    // to the translated one is how a surface ends up with two names for one fact.
    const quoted = CODE.match(/tp\('carrier\.from'/g) ?? [];
    expect(quoted.length, 'the summary and each carrier row must word the quote identically').toBeGreaterThanOrEqual(2);
    expect(CODE.match(/\bfrom \{formatFromFiat/g), 'a carrier price assembled by hand in the source').toBeNull();
  });

  it('asks only for keys the app can resolve', () => {
    const requested = translationCalls(CODE).map((call) => call.key);
    expect(requested.length, 'no translation calls found — the copy wiring was removed').toBeGreaterThanOrEqual(20);

    const unresolved = [...new Set(requested)].filter((key) => typeof resolve(key, 'postage') !== 'string');
    expect(unresolved.sort(), `keys the screen asks for that no catalogue provides: ${unresolved.join(', ')}`).toEqual([]);
  });

  it('passes every placeholder its copy declares', () => {
    // A key whose copy has {{min}} and a call site that passes nothing renders
    // "Reward buyers who take + items in one order" — a sentence with a hole in
    // it, which is the failure mode an uninterpolated parameter always produces.
    const missing: string[] = [];
    for (const { key, args } of translationCalls(CODE)) {
      const copy = resolve(key, 'postage');
      if (typeof copy !== 'string') continue;
      const placeholders = [...copy.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]);
      for (const placeholder of placeholders) {
        // `{{eta}}` is filled by `eta: formatEta(...)` or by the shorthand
        // `{ min, max }` — both pass the value, only one spells out the name.
        if (!new RegExp(`[,{]\\s*${placeholder}\\s*(?::|[,}])`).test(args)) {
          missing.push(`${key} → {{${placeholder}}}`);
        }
      }
    }
    expect([...new Set(missing)].sort(), `copy with a placeholder the screen never fills: ${missing.join(', ')}`).toEqual([]);
  });
});

describe('the settings write is answered, not assumed', () => {
  const store = readFileSync(new URL('../store/useStore.ts', import.meta.url), 'utf8');

  it('hands the failed write back to the surface that asked for it', () => {
    expect(store, 'the store swallowed the rejection and kept the fact to itself').toMatch(
      /updatePostagePreferences: \(updates\) => \{[\s\S]*?throw error;/,
    );
  });

  it('adopts the row the server answered with', () => {
    // PATCH /users/me/postage returns the stored row. Keeping the optimistic
    // guess instead would leave the seller looking at a value the server
    // declined to store.
    expect(store).toMatch(/\.then\(\(postage\) => \{[\s\S]*?set\(\{ postagePreferences: postage \}\)/);
  });

  it('names the three outcomes differently', () => {
    const catalogue = en.postage as Record<string, Record<string, string>>;
    for (const key of ['offline', 'unconfirmed', 'failed']) {
      const value = catalogue.mutation?.[key];
      expect(typeof value, `postage.mutation.${key}`).toBe('string');
      expect(value!.trim().length).toBeGreaterThan(0);
    }
    expect(SOURCE).toContain("classifyMutationFailure(error)");
    expect(SOURCE).toContain("tp('mutation.offline')");
    expect(SOURCE).toContain("tp('mutation.unconfirmed')");
    expect(SOURCE).toContain("tp('mutation.failed')");
  });

  it('claims nothing succeeded before the answer arrives', () => {
    const successToasts = SOURCE.match(/show\([^)]*'success'\)/g) ?? [];
    expect(successToasts, `a settings change announced before the server answered: ${successToasts.join(' | ')}`).toEqual([]);
  });

  it('leaves no dead success copy behind', () => {
    const catalogue = en.postage as Record<string, unknown>;
    expect(catalogue.toast, 'the toggle toasts were the only readers of these keys').toBeUndefined();
  });

  it('does not hold the chosen carrier a second time', () => {
    // The store owns which carrier is chosen and rolls it back on a refused
    // write. A screen-local copy of the selection keeps showing the carrier the
    // server declined, with the summary above it agreeing.
    expect(SOURCE).toMatch(/postagePreferences\.carrierKey/);
    expect(SOURCE).not.toMatch(/setCarriers\(/);
  });

  it('marks the summary when the stored defaults could not be read', () => {
    // The persisted store carries a carrier key and a bundle discount, so a
    // screen that renders them after a failed read states a shipping default it
    // never read. The two reads answer separately and the page says which one
    // arrived.
    expect(SOURCE).toMatch(/Promise\.allSettled\(\[/);
    expect(SOURCE).toMatch(/!preferencesLoaded \? \(\s*<AppInlineBanner/);
    expect(CODE).toContain("tp('state.preferencesFailedTitle')");
    expect(CODE).toContain("tp('state.preferencesFailedDetail')");
  });
});
