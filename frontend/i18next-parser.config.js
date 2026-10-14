/**
 * String extraction for the i18n catalogues.
 *
 * This used to write straight into src/i18n/locales/$LOCALE.json, and `npm run
 * i18n:check` ran it and then failed on `git diff` - which meant the "check"
 * was an overwrite. Measured on this tree, one run removed 7,627 lines across
 * en/es/fr/de.json: every namespace group the app actually loads.
 * src/i18n/locales/index.ts treats each top-level group of en.json as an
 * i18next namespace (25 groups, ~1,966 entries, 13 locales), while this config
 * knew four locales and `keepRemoved: false` deleted anything the extractor
 * could not see. src/__tests__/messageBubbleA11y.test.tsx, which asserts the
 * announced English copy of chat bubbles by flattening en.json.messaging,
 * passed against the committed catalogue and could not run against the
 * rewritten one.
 *
 * So extraction writes to src/i18n/.extract/ - a directory nothing imports -
 * and the checks that guard copy quality are the read-only ones:
 *   npm run i18n:check   -> scripts/check-i18n-usage.mjs (keys the code asks
 *                           for that no reachable namespace can resolve)
 *   npm run i18n:parity  -> scripts/validate-locales.mjs (key parity between
 *                           English and the other locales)
 *
 * A run here is a report to read, not a gate to pass and not a change to
 * commit. Moving extracted copy into src/i18n/locales/ is a human decision,
 * one namespace at a time, with the English wording chosen deliberately.
 *
 * Note the scope gap, unchanged from before and worth knowing: this parses
 * four locales while src/i18n/i18n.ts loads thirteen.
 */
export default {
  input: ['src/**/*.{ts,tsx}'],
  // $NAMESPACE is part of the path because the app is namespace-based: without
  // it every namespace in the app would be flattened into one file.
  output: 'src/i18n/.extract/$LOCALE.$NAMESPACE.json',
  locales: ['en', 'es', 'fr', 'de'],
  defaultNamespace: 'common',
  namespaceSeparator: ':',
  keySeparator: false,
  pluralSeparator: '_',
  contextSeparator: '_',
  lineEnding: 'lf',
  sort: true,
  keepRemoved: false,
  createOldCatalogs: false,
  indentation: 2,
  skipDefaultValues: true,
  verbose: false,
  customTranslations: {
    useAppTranslation: ['useTranslation'],
  },
};
