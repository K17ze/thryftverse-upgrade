/**
 * Link sticker URL normalisation — what the picker accepts, what it writes.
 *
 * The old gate was `startsWith('http://' || 'https://')`, which meant a
 * creator pasting "depop.com/user/shop" was told no, while "javascript:…"
 * wasn't covered at all (no scheme check beyond the prefix test — anything
 * after the allowed prefix was trusted). Snapchat/IG both normalise
 * scheme-less input to https and hard-reject non-web schemes; that is what
 * this does, as a pure function so the gate and the payload write share
 * exactly one rule.
 */

export type LinkUrlResult =
  | { ok: true; url: string; host: string }
  | { ok: false; reason: 'empty' | 'invalid' | 'unsupportedScheme' | 'tooLong' };

const MAX_URL_LENGTH = 2048;

const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export function normalizeLinkUrl(input: string): LinkUrlResult {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, reason: 'empty' };
  if (trimmed.length > MAX_URL_LENGTH) return { ok: false, reason: 'tooLong' };

  // Bare host/path input upgrades to https — the common paste case.
  const candidate = SCHEME_RE.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, reason: 'invalid' };
  }

  // Web links only: javascript:, data:, file:, mailto:, intent: and every
  // other scheme are rejected outright — never silently re-schemed.
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'unsupportedScheme' };
  }

  return { ok: true, url: parsed.toString(), host: parsed.hostname };
}
