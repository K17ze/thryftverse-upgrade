import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/**
 * Common-password screening for NEW password creation (signup, password
 * change, password-reset confirm). Login never screens — an existing
 * password stays valid regardless of what the deny-list says today.
 *
 * The list is a shipped data asset (assets/security/common-passwords.json)
 * with an honest provenance header: a conservative, high-precision subset of
 * the leaked-password canon curated offline, not a fetched HIBP dump. Its
 * coverage is multiplied by the normalizer below — a submitted password is
 * expanded into candidate forms before matching, so ~180 canonical entries
 * cover thousands of mutated spellings:
 *
 *   Password1!  -> "password1!" -> alnum "password1" -> strip digits "password"  (hit)
 *   P@ssw0rd    -> leet-fold "password"                                                      (hit)
 *   Welcome2024 -> "welcome2024" -> strip digits "welcome"                                (hit)
 *   Tr0ub4d0r&3 -> leet-fold "troubadour3" -> no entry                                    (miss)
 *
 * Fail-open is the caller's decision, not this module's: the asset load
 * throws on a missing or malformed file, and the auth routes wrap the call
 * in try/catch + log (the password-reset email-budget pattern) so an
 * internal error degrades to "no screening" rather than locking every new
 * password out. Nothing here swallows an error silently.
 */

const catalogueSchema = z.object({
  version: z.number().int().positive(),
  passwords: z.array(z.string().min(1)),
});

let cachedSet: Set<string> | undefined;

/**
 * Lowercase + fold the common homoglyph substitutions that alphanumeric
 * stripping cannot fix (@/a, 3/e, 0/o, 5/s, 7/t, $/s). Digit→letter and
 * symbol→letter folds (1/l, 1/i, !/i) are deliberately NOT here — they are
 * ambiguous (1 is both l and i in the wild), and the alphanumeric-strip and
 * trailing-digit-strip candidates already collapse those spellings.
 */
const LEET_FOLDS: Readonly<Record<string, string>> = {
  '@': 'a',
  '3': 'e',
  '0': 'o',
  '5': 's',
  '7': 't',
  $: 's',
};

function leetFold(value: string): string {
  let out = '';
  for (const char of value) {
    out += LEET_FOLDS[char] ?? char;
  }
  return out;
}

function alnumOnly(value: string): string {
  return value.replace(/[^a-z0-9]/g, '');
}

/** Removes one trailing run of digits — "password123" -> "password". */
function stripTrailingDigits(value: string): string {
  return value.replace(/[0-9]+$/, '');
}

/**
 * Every normalized form of a submitted password that should be matched
 * against the deny-list. Empty candidates are dropped (an all-digit or
 * all-symbol password strips to nothing and has nothing left to match).
 */
export function passwordCandidateForms(password: string): string[] {
  const lower = password.toLowerCase();
  const folded = leetFold(lower);
  const forms = [
    lower,
    folded,
    alnumOnly(lower),
    alnumOnly(folded),
    stripTrailingDigits(alnumOnly(lower)),
    stripTrailingDigits(alnumOnly(folded)),
  ];
  return [...new Set(forms.filter((form) => form.length > 0))];
}

function loadDenyList(): Set<string> {
  if (cachedSet) {
    return cachedSet;
  }
  const bytes = readFileSync(
    fileURLToPath(new URL('../../assets/security/common-passwords.json', import.meta.url)),
  );
  const catalogue = catalogueSchema.parse(JSON.parse(bytes.toString('utf8')));
  // Fold the stored entries too: a list that carries "P@ssw0rd" as written
  // normalizes to the same key as "password", and the Set de-duplicates.
  cachedSet = new Set(catalogue.passwords.map((entry) => leetFold(entry.toLowerCase())));
  return cachedSet;
}

/**
 * True when any normalized form of `password` matches the bundled
 * common-password deny-list. Throws only when the asset itself cannot be
 * read or parsed — callers fail open on that (see module doc).
 */
export function isCommonPassword(password: string): boolean {
  const denyList = loadDenyList();
  return passwordCandidateForms(password).some((form) => denyList.has(form));
}

/** Test-only: drop the cached deny-list so a swapped asset is re-read. */
export function resetPasswordScreeningCache(): void {
  cachedSet = undefined;
}