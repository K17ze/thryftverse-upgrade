/**
 * externalLink — the read-side rule for a link a person typed.
 *
 * The profile field asks for a website and accepts it with or without a scheme
 * (`schemas/profileSchemas.ts:20`). Every surface that *reads* that field then
 * has to complete it into something a device can open, and each one wrote its
 * own completion: ProfileHero, MyProfileIdentityHero (twice), UserProfileAboutTab
 * and StorefrontAboutTab each carry the same four lines, and each ends in
 * `Linking.openURL(normalized).catch(() => {})`.
 *
 * That last line is the actual defect: on a device with no handler for the URL,
 * or for a value that isn't really a host, the row was tapped, the promise
 * rejected into nothing, and the person got no answer and no way forward. A
 * control that promises a destination must deliver one, or say why it cannot.
 *
 * Two narrow rules. A value that already carries a scheme (https:, http:,
 * mailto:, tel:, an app:// route) is passed through unchanged — prefixing is what
 * turns "mailto:studio@x.com" into "https://mailto:studio@x.com", which opens
 * nothing. A value with no scheme is read as a host and given https://, which is
 * what the field asks for. Anything that cannot be read as a host resolves to
 * null: the caller says so, instead of pressing a control that does nothing.
 */

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** A host: at least one label, a dot, and a letter TLD. "just words" is not a destination. */
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+/i;

export function resolveOpenableLink(value?: string | null): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return null;
  if (SCHEME.test(trimmed)) return trimmed;
  if (!HOST.test(trimmed)) return null;
  return `https://${trimmed}`;
}
