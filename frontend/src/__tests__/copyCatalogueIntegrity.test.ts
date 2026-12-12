import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * The copy catalogue is a set of files that many tools edit — a bulk translation pass, a screen
 * that needed one more sentence, a reviewer fixing one string. One rule makes all of that safe:
 * a file may not define the same key twice.
 *
 * `browse.category` did. It carried `loadFailedBody` twice in the same object: one sentence about
 * the category index failing to load, one about the listings inside a category failing to load.
 * JSON.parse keeps the last one and drops the first without a word, so the Categories screen —
 * which asks for `category.loadFailedBody` and shows a "Browse marketplace" action beside it — was
 * telling the reader to "try loading this category again", a category they were not looking at,
 * while the sentence written for that state sat in the file unreachable, and therefore never sent
 * to be translated.
 *
 * A parser cannot report this: it is not malformed JSON, and the flattening in i18n/locales/index.ts
 * runs on the parsed object, so by the time anything in the app can see it, only one value exists.
 * The only way to catch it is to count key occurrences in the file as text.
 */

const LANGUAGES = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'];

/** Read a locale file as JSON text and walk it structurally, counting every literal key. */
function duplicateKeysIn(text: string): { path: string; key: string }[] {
  const found: { path: string; key: string }[] = [];
  const scopes: { path: string; lastKey: string; seen: Map<string, number> }[] = [];
  const isSpace = (c: string) => c === ' ' || c === '\n' || c === '\r' || c === '\t';
  let i = 0;

  /** `from` is the index of the opening quote; returns the decoded string and the index after it. */
  const readString = (from: number): { value: string; end: number } => {
    let out = '';
    let j = from + 1;
    while (j < text.length && text[j] !== '"') {
      if (text[j] === '\\') { out += text[j + 1]; j += 2; continue; }
      out += text[j];
      j++;
    }
    return { value: out, end: j + 1 };
  };

  while (i < text.length) {
    const c = text[i];
    if (isSpace(c) || c === ',' || c === ':') { i++; continue; }
    if (c === '{' || c === '[') {
      const parent = scopes[scopes.length - 1];
      const path = !parent ? '' : parent.lastKey
        ? (parent.path ? `${parent.path}.${parent.lastKey}` : parent.lastKey)
        : parent.path;
      scopes.push({ path, lastKey: '', seen: new Map() });
      i++;
      continue;
    }
    if (c === '}' || c === ']') { scopes.pop(); i++; continue; }
    if (c !== '"') { i++; continue; }

    const { value, end } = readString(i);
    let k = end;
    while (k < text.length && isSpace(text[k])) k++;
    if (text[k] === ':' && scopes.length) {
      const scope = scopes[scopes.length - 1];
      scope.lastKey = value;
      const count = (scope.seen.get(value) ?? 0) + 1;
      scope.seen.set(value, count);
      if (count === 2) {
        found.push({ path: scope.path ? `${scope.path}.${value}` : value, key: value });
      }
    }
    i = end;
  }

  return found;
}

const catalogue = (lng: string) =>
  readFileSync(fileURLToPath(new URL(`../i18n/locales/${lng}.json`, import.meta.url)), 'utf8');

/** The same file as a parser would see it. Both views are needed: a duplicated key only exists in
 *  the text, and a control's words only exist once parsed. */
const parsedCatalogue = (lng: string) => JSON.parse(catalogue(lng)) as Record<string, any>;

describe('the copy catalogue defines each sentence once', () => {
  /* The detector's own contract. Without it, a walker that never finds anything would keep this
   * gate green forever — which is exactly how the real defect survived as long as it did. */
  it('finds a key defined twice, and ignores the same key in two different objects', () => {
    const twice = duplicateKeysIn('{ "a": { "x": "1", "x": "2" }, "b": { "x": "3" } }');
    expect(twice.map((d) => d.path)).toEqual(['a.x']);

    const onceEach = duplicateKeysIn('{ "a": { "x": "1" }, "b": { "x": "2" } }');
    expect(onceEach).toEqual([]);
  });

  for (const lng of LANGUAGES) {
    it(`${lng}.json names no key twice`, () => {
      const duplicates = duplicateKeysIn(catalogue(lng));
      expect(duplicates.map((d) => d.path)).toEqual([]);
    });
  }

  /* The same class of defect, one level up: one control named in two places. The auction dock held
   * its own relist / pay now / accept second chance / notify me / buy now beside the detail model's
   * table, and a "Watching" label beside the state word. Two homes for one control have already
   * produced two different English strings and, in Korean, two different translations of the same
   * button. The dock keeps its own words for what only the dock says — "Accepting…", "Processing…",
   * "Saving…", "More", "Manage auction" — and shares nothing with the model's table. */
  it('an auction control is worded in one place', () => {
    const auction = parsedCatalogue('en').commerce.auction;
    const dockWords = Object.keys(auction.dock.actions);
    const modelWords = Object.keys(auction.presentation.action);
    const stateWords = Object.keys(auction.presentation.state);

    const sharedWithModel = dockWords.filter((k) => modelWords.includes(k));
    expect(sharedWithModel).toEqual([]);
    expect(dockWords.filter((k) => stateWords.includes(k))).toEqual([]);
  });

  /* The two category failures are two states, and each one now resolves to the words written for
   * it — the index failing, and the listings inside a category failing. Read through the same
   * flattening the app builds its resources from, because the defect was invisible below parse. */
  it('the category index and the listings inside a category say what actually failed', async () => {
    const { flattenedResources } = await import('../i18n/locales');
    const browse = flattenedResources.browse;

    expect(browse['category.loadFailedBody']).toContain("Categories couldn't load");

    expect(browse['category.listingsLoadFailedTitle']).toBeTruthy();
    expect(browse['category.listingsLoadFailedBody']).toContain('this category');

    // And each screen asks for the one that describes its own failure: the index renders a body
    // beside a "Browse marketplace" action; the category's listings render the title/body pair
    // beside a retry that re-fetches them.
    const index = readFileSync(fileURLToPath(new URL('../screens/CategoryTreeScreen.tsx', import.meta.url)), 'utf8');
    const detail = readFileSync(fileURLToPath(new URL('../screens/CategoryDetailScreen.tsx', import.meta.url)), 'utf8');
    expect(index).toMatch(/t\('category\.loadFailedBody'\)/);
    expect(index).not.toMatch(/category\.listingsLoadFailed/);
    expect(detail).toMatch(/category\.listingsLoadFailedTitle/);
    expect(detail).toMatch(/category\.listingsLoadFailedBody/);
    expect(detail).not.toMatch(/browseT\('category\.loadFailedBody'\)/);
  });
});
