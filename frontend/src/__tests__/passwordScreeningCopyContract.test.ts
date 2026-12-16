import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The frontend half of the common-password screen (backend: routes/auth.ts
 * + lib/passwordScreening.ts, pinned in the node:test suite).
 *
 * The refusal must arrive honestly and where it can be acted on:
 *   - the copy is specific ("Choose a less common password") and lives in
 *     the catalogue, additive-only per the auth family convention;
 *   - the screen branches on the typed error code
 *     (PASSWORD_TOO_COMMON), never on message text — a reworded server
 *     sentence must not silently downgrade the branch;
 *   - the rejection routes back to the PASSWORD step: the fix lives in that
 *     field, and an error about a password nobody can see is not honest
 *     error placement.
 */

const SRC = join(__dirname, '..');
const read = (file: string): string => readFileSync(join(SRC, file), 'utf8');

describe('the common-password rejection copy', () => {
  it('exists in the catalogue as specific, additive copy', () => {
    const catalogue = JSON.parse(read('i18n/locales/en.json')) as {
      auth: { signUp: { validation: Record<string, string> } };
    };
    const copy = catalogue.auth.signUp.validation.passwordTooCommon;
    expect(typeof copy).toBe('string');
    expect(copy.length).toBeGreaterThan(0);
    expect(copy).toBe('Choose a less common password.');
  });
});

describe('the signup screen handles the refusal honestly', () => {
  const screen = read('screens/SignUpScreen.tsx');

  it('branches on the typed code, never on message text', () => {
    expect(screen).toContain("signupError.code === 'PASSWORD_TOO_COMMON'");
    // The branch must not degrade into substring matching.
    const branch = screen.slice(
      screen.indexOf("signupError.code === 'PASSWORD_TOO_COMMON'"),
      screen.indexOf("signupError.code === 'PASSWORD_TOO_COMMON'")  + 900,
    );
    expect(branch).not.toMatch(/test\(message\)/);
  });

  it('routes the rejection back to the password step with the field error', () => {
    const branch = screen.slice(
      screen.indexOf("signupError.code === 'PASSWORD_TOO_COMMON'"),
      screen.indexOf("signupError.code === 'PASSWORD_TOO_COMMON'")  + 900,
    );
    expect(branch).toContain('setStep(1)');
    expect(branch).toContain("setPasswordError(t('signUp.validation.passwordTooCommon'))");
  });
});