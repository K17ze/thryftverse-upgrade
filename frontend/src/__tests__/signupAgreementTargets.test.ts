/**
 * The signup agreement row must have two distinct kinds of target.
 *
 * Device finding (emulator, release build): tapping the "Terms of Service" or
 * "Privacy Policy" text opened the browser and did NOT toggle the agreement. The
 * links were nested `Text onPress` handlers inside the checkbox Pressable — the
 * checkbox claimed the whole row as its box while its own copy swallowed the taps.
 * That is both a control-semantics problem and an accessibility one: a control with
 * role `checkbox` that contains two links is not one thing.
 *
 * The fix splits them: one checkbox toggle target with plain copy, and a separate
 * row of link targets (44pt inline floor) beneath it.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const signUpSource = readFileSync(path.join(SRC, 'screens', 'SignUpScreen.tsx'), 'utf8');
const en = JSON.parse(readFileSync(path.join(SRC, 'i18n', 'locales', 'en.json'), 'utf8'));
const signUpCopy = en.auth.signUp;

describe('signup agreement targets', () => {
  it('keeps the checkbox copy link-free', () => {
    const rowStart = signUpSource.indexOf('accessibilityRole="checkbox"');
    expect(rowStart).toBeGreaterThan(0);
    const rowEnd = signUpSource.indexOf('termsLinksRow', rowStart);
    expect(rowEnd).toBeGreaterThan(rowStart);
    const checkboxBlock = signUpSource.slice(rowStart, rowEnd);
    // No nested press handlers inside the checkbox's own copy.
    expect(checkboxBlock).not.toContain('Linking.openURL');
    // Copy is localized — assert the i18n wiring and the en.json value.
    expect(checkboxBlock).toContain("t('signUp.terms.agree')");
    expect(signUpCopy.terms.agree).toBe('I agree to the Terms of Service and Privacy Policy');
  });

  it('renders each legal link as its own labelled link target', () => {
    expect(signUpSource).toMatch(/accessibilityRole="link"[\s\S]{0,200}signUp\.terms\.openTermsA11y/);
    expect(signUpSource).toMatch(/accessibilityRole="link"[\s\S]{0,200}signUp\.terms\.openPrivacyA11y/);
    expect(signUpCopy.terms.openTermsA11y).toBe('Open the Terms of Service');
    expect(signUpCopy.terms.openPrivacyA11y).toBe('Open the Privacy Policy');
    expect(signUpSource).toContain("Linking.openURL('https://thryftverse.com/terms')");
    expect(signUpSource).toContain("Linking.openURL('https://thryftverse.com/privacy')");
  });

  it('gives the link row the inline-control floor without hitSlop', () => {
    expect(signUpSource).toMatch(/termsLinkTarget:\s*\{[\s\S]{0,120}minHeight: Control\.hit/);
    const linksBlock = signUpSource.slice(signUpSource.indexOf('termsLinksRow'));
    expect(linksBlock.slice(0, 2500)).not.toContain('hitSlop');
  });
});
