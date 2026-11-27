/**
 * The English bundle, read the way a person reads it.
 *
 * Product copy lives in `src/i18n/locales/en.json`. A unit test does not boot
 * i18next, so a component that renders `t('overflow.saveVideo')` renders the key
 * there, and a test that expects the words a person sees fails on a name rather
 * than on a missing string. This resolves the key through the same file the app
 * loads, so a test that asserts on copy asserts on the copy that ships.
 *
 * Missing keys stay missing: a key the bundle does not carry resolves to the key,
 * which is exactly what a person would see, and what a test expecting words
 * fails on. Plurals follow i18next's `_one` / `_other` suffixes and `{{param}}`
 * interpolation is filled from the params the call site passed.
 *
 * Tests only. Nothing in the app imports this.
 */
import en from '../../i18n/locales/en.json';

type Params = Record<string, unknown>;

const walk = (path: string[]): string | null => {
  let node: unknown = en as Record<string, unknown>;
  for (const part of path) {
    if (node === null || typeof node !== 'object') return null;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : null;
};

const fill = (template: string, params: Params) =>
  template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, name: string) => String(params[name] ?? ''));

/** `namespace` is the namespace the call site asked the hook for. */
export function englishCopy(namespace: string, key: string, params: Params = {}): string {
  // i18next accepts `namespace:key` through its `nsSeparator`, so a surface that
  // reads another owner's copy — `t('orders:shipment.trackingNumber')` from a
  // `messaging`-bound hook — is written that way. The remainder after the
  // separator is an ordinary dotted key path, so it resolves the same way.
  const [scope, ...rest] = key.split(':');
  const ns = rest.length ? scope : namespace;
  const path = (rest.length ? rest.join('.') : key).split('.');
  const last = path[path.length - 1];
  if (typeof params.count === 'number') {
    const pluralised = walk([ns, ...path.slice(0, -1), `${last}_${params.count === 1 ? 'one' : 'other'}`]);
    if (pluralised !== null) return fill(pluralised, params);
  }
  const direct = walk([ns, ...path]);
  return direct !== null ? fill(direct, params) : key;
}

/** Drop-in stand-in for `useAppTranslation`, for `vi.mock` factories. */
export function appTranslationWithEnglish() {
  return {
    useAppTranslation: (namespace: string) => ({
      t: (key: string, params?: Params) => englishCopy(namespace, key, params ?? {}),
      i18n: {
        language: 'en',
        changeLanguage: async () => undefined,
        exists: (key: string) => englishCopy(namespace, key) !== key,
      },
    }),
  };
}
