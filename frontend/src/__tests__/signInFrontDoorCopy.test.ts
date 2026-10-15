/**
 * The sign-in front door: every string the auth landing screen, its hook and the shared
 * login components used to author in English now resolves through the auth namespace in all
 * thirteen languages this app ships.
 *
 * Two things are pinned here that are easy to lose. First, the English wording in the
 * catalogues is the wording the source already had - the copy moved, nobody rewrote it.
 * Second, the source files no longer contain those strings at all: a translated flow that
 * still held an English fallback would pass a catalogue-only test and still show English.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { SupportedLocale } from '../i18n';
import { namespaceT, setI18nLocale } from '../i18n/i18n';

const LANGUAGES: SupportedLocale[] = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'];

const readCatalogue = (lang: SupportedLocale) => JSON.parse(
  readFileSync(new URL(`../i18n/locales/${lang}.json`, import.meta.url), 'utf8'),
) as Record<string, unknown>;

const readSource = (relative: string) => readFileSync(
  new URL(relative, import.meta.url), 'utf8',
);

// The exact wording the app already showed, byte for byte.
const ENGLISH: Record<string, string> = {
  'signIn.continueWithApple': 'Continue with Apple',
  'signIn.continueWithGoogle': 'Continue with Google',
  'signIn.appleHint': 'Authenticate using your Apple ID',
  'signIn.googleHint': 'Authenticate using your Google account',
  'signIn.orContinueWith': 'or continue with',
  'signIn.passkeyAction': 'Use passkey',
  'signIn.passkeyLabel': 'Sign in with passkey',
  'signIn.passkeyHint': 'Use Face ID, Touch ID, or a security key to sign in',
  'signIn.signUpWithEmail': 'Sign up with email',
  'signIn.signUpHint': 'Opens the sign-up screen',
  'signIn.loginExisting': 'Already have an account? Log in',
  'signIn.loginExistingLabel': 'Log in to existing account',
  'signIn.loginHint': 'Opens the login screen',
  'signIn.createAccount': 'Create account',
  'signIn.newToApp': 'New to Thryftverse?',
  'signIn.magicLinkLoading': 'Signing you in from your email link...',
  'signIn.sessionExpired': 'You were signed out — your session expired. Sign in again to continue.',
  'signIn.dismissError': 'Dismiss error',
  'signIn.dismissErrorHint': 'Clears the sign-in error so you can try again.',
  'legal.line': 'by continuing, you agree to our {{terms}} and {{privacy}}.',
  'legal.terms': 'terms',
  'legal.privacy': 'privacy policy',
  'twoFactor.title': 'Two-factor authentication required',
  'twoFactor.body': 'Enter the code from your authenticator app to continue signing in.',
  'twoFactor.recoveryLabel': 'Recovery code',
  'twoFactor.authenticatorLabel': 'Authenticator code',
  'twoFactor.useRecovery': 'Use recovery code',
  'twoFactor.useRecoveryHint': 'Use recovery code instead',
  'twoFactor.useAuthenticator': 'Use authenticator code',
  'twoFactor.useAuthenticatorHint': 'Use authenticator code instead',
  'twoFactor.verifyLabel': 'Verify two-factor code',
  'twoFactor.verifyHint': 'Submits your two-factor code and continues signing in',
  'twoFactor.cancelHint': 'Dismisses the two-factor prompt and returns to the sign-in screen',
  'twoFactor.recoveryRequired': 'Enter your recovery code.',
  'twoFactor.authenticatorRequired': 'Enter the 6-digit code from your authenticator app.',
  'twoFactor.verifyFailed': 'Unable to verify two-factor code.',
  'errors.googleNotConfigured': 'Google sign-in unavailable. Configure Google OAuth client IDs in your Expo environment.',
  'errors.googleFailed': 'Google sign-in failed: {{message}}',
  'errors.googleTokenUnavailable': 'Unable to get Google identity token.',
  'errors.appleUnavailable': 'Apple sign-in is only available on supported iOS devices.',
  'errors.appleFailed': 'Apple sign-in failed: {{message}}',
  'errors.appleTokenMissing': 'Missing Apple identity token',
  'errors.magicLinkFailed': 'Magic link failed: {{message}}',
};
const KEYS = Object.keys(ENGLISH);

const pick = (catalogue: Record<string, unknown>, key: string): unknown =>
  key.split('.').reduce<unknown>(
    (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
    catalogue,
  );

const text = (catalogue: Record<string, unknown>, key: string) => {
  const value = pick(catalogue, key);
  expect(typeof value, key).toBe('string');
  return value as string;
};

const slots = (value: string) => [...value.matchAll(/\{\{[A-Za-z0-9_.]+\}\}/g)].map((m) => m[0]).sort().join('|');

describe('the sign-in front door resolves through the auth namespace', () => {
  it('carries every auth key and the shared verify button in all thirteen catalogues', () => {
    expect(KEYS).toHaveLength(43);
    for (const lang of LANGUAGES) {
      const catalogue = readCatalogue(lang);
      for (const key of KEYS) text(catalogue, 'auth.' + key);
      expect(text(catalogue, 'common.buttons.verify').length).toBeGreaterThan(0);
    }
  });

  it('keeps the English the screens already said, so nothing was rewritten on the way', () => {
    const en = readCatalogue('en');
    for (const key of KEYS) expect(text(en, 'auth.' + key)).toBe(ENGLISH[key]);
  });

  it('translates rather than copies: no other language echoes the English sentence', () => {
    for (const lang of LANGUAGES) {
      if (lang === 'en') continue;
      const catalogue = readCatalogue(lang);
      for (const key of KEYS) {
        const value = text(catalogue, 'auth.' + key);
        expect(value.length, lang + ' ' + key).toBeGreaterThan(0);
        expect(value, lang + ' ' + key + ' is still the English text').not.toBe(ENGLISH[key]);
      }
    }
  });

  it('keeps the slots that carry a reason or a link, and leaves nothing in single braces', () => {
    for (const lang of LANGUAGES) {
      const catalogue = readCatalogue(lang);
      for (const key of ['errors.googleFailed', 'errors.appleFailed', 'errors.magicLinkFailed']) {
        expect(slots(text(catalogue, 'auth.' + key)), lang + ' ' + key).toBe('{{message}}');
      }
      expect(slots(text(catalogue, 'auth.legal.line')), lang).toBe('{{privacy}}|{{terms}}');
      expect(slots(text(catalogue, 'auth.errors.googleTokenUnavailable')), lang).toBe('');
      for (const key of KEYS) {
        expect(text(catalogue, 'auth.' + key).replace(/\{\{[^}]*\}\}/g, ''), lang + ' ' + key)
          .not.toMatch(/\{\{|\}\}/);
      }
    }
  });

  it('interpolates a reason into a translated sentence instead of gluing English fragments together', async () => {
    try {
      for (const lang of ['de', 'ja', 'ko', 'zh', 'pt', 'ru'] as SupportedLocale[]) {
        await setI18nLocale(lang);
        const t = namespaceT('auth');
        const reason = t('errors.appleTokenMissing');
        const value = t('errors.appleFailed', { message: reason });
        expect(value).toContain(reason);
        expect(value.length).toBeGreaterThan(reason.length);
        expect(value).not.toContain('{{message}}');
        expect(value).not.toContain('errors.appleFailed');
      }
    } finally {
      await setI18nLocale('en');
    }
  });

  it('answers in the language the person chose, not in English', async () => {
    const expected: Record<string, [string, string]> = {
      de: ['Mit Apple fortfahren', 'Zwei-Faktor-Authentifizierung erforderlich'],
      ja: ['Apple で続行', '2段階認証が必要です'],
      ko: ['Apple로 계속', '2단계 인증이 필요합니다'],
      zh: ['使用 Apple 继续', '需要双重验证'],
      es: ['Continuar con Apple', 'Se requiere autenticación de dos factores'],
      ar: ['المتابعة عبر Apple', 'مطلوب المصادقة ثنائية العوامل'],
    };
    try {
      for (const [lang, needles] of Object.entries(expected) as Array<[SupportedLocale, [string, string]]>) {
        await setI18nLocale(lang);
        const t = namespaceT('auth');
        expect(t('signIn.continueWithApple')).toBe(needles[0]);
        expect(t('twoFactor.title')).toBe(needles[1]);
        expect(t('signIn.passkeyAction')).not.toBe('Use passkey');
        expect(t('common:buttons.verify')).not.toBe('Verify');
      }
    } finally {
      await setI18nLocale('en');
    }
  });

  it('keeps the numeric promise the two-factor prompt makes: every language says six', () => {
    for (const lang of LANGUAGES) {
      expect(text(readCatalogue(lang), 'auth.twoFactor.authenticatorRequired'), lang)
        .toMatch(/6/);
    }
  });

  it('does not let a provider that is absent claim it worked', () => {
    for (const lang of LANGUAGES) {
      const catalogue = readCatalogue(lang);
      const unavailable = text(catalogue, 'auth.errors.appleUnavailable');
      expect(unavailable).toMatch(/Apple/i);
      expect(unavailable).toMatch(/iOS/i);
      expect(text(catalogue, 'auth.errors.googleNotConfigured')).toMatch(/Google/i);
    }
  });

  it('the screens and components no longer author any of this copy themselves', () => {
    const sources = [
      '../screens/AuthLandingScreen.tsx',
      '../hooks/authlanding/useAuthLanding.ts',
      '../hooks/login/useSocialSignIn.ts',
      '../components/login/LoginSocialSection.tsx',
      '../components/login/LoginStatusFooter.tsx',
    ];
    const moved = [
      'Continue with Apple', 'Continue with Google', 'Use passkey', 'Sign up with email',
      'Already have an account? Log in', 'Create account', 'New to Thryftverse?', 'Dismiss error',
      'Two-factor authentication required', 'label="Recovery code"', 'label="Authenticator code"',
      'Use recovery code', 'Verify two-factor code', "new Error('Missing Apple identity token')",
      'or continue with', 'by continuing, you agree to our', 'Signing you in from your email link',
      'You were signed out — your session expired', 'Enter your recovery code.',
      'Enter the 6-digit code from your authenticator app.', 'Unable to verify two-factor code.',
      'Magic link failed: ${', 'Google sign-in failed: ${', 'Apple sign-in failed: ${',
    ];
    for (const source of sources) {
      const raw = readSource(source);
      for (const phrase of moved) {
        expect(raw, source + ' still writes: ' + phrase).not.toContain(phrase);
      }
    }
  });

  it('wires the copy through the runtime the app already uses, not at module scope', () => {
    for (const screen of ['../screens/AuthLandingScreen.tsx', '../components/login/LoginSocialSection.tsx', '../components/login/LoginStatusFooter.tsx']) {
      expect(readSource(screen)).toContain("useAppTranslation('auth')");
    }
    for (const hook of ['../hooks/authlanding/useAuthLanding.ts', '../hooks/login/useSocialSignIn.ts']) {
      const source = readSource(hook);
      expect(source).toContain("namespaceT('auth')");
      // src/i18n/i18n.ts documents this explicitly: a translator captured at module scope is
      // evaluated once at import and keeps answering in whatever language that happened to be.
      expect(source, hook + ' captured the translator at module scope').not.toMatch(/^const \w+ = namespaceT\('auth'\);/m);
    }
  });
});
