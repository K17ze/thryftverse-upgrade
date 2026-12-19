import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { buildI18nResources } from '../i18n/locales';
import { hasGoogleOAuthConfig, googleIdTokenAuthRequestConfig } from '../lib/googleOAuthConfig';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('social-button', props),
}));
import { LoginSocialSection } from '../components/login/LoginSocialSection';

// The section now reads its labels from the auth namespace. The test is about which
// sign-in methods this device exposes, so it renders in the app's default language and
// asserts the label through the same instance rather than hard-coding English.
const instance = createInstance();

const render = (element: React.ReactElement) => <I18nextProvider i18n={instance}>{element}</I18nextProvider>;

describe('available social sign-in methods', () => {
  beforeAll(async () => {
    await instance.init({ resources: buildI18nResources(), lng: 'en', fallbackLng: 'en', keySeparator: false });
  });

  it('omits the whole provider section when no supported method is configured', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(render(<LoginSocialSection hasAppleSignIn={false} hasGoogleOAuth={false} socialLoading={null} isSubmitting={false} onAppleSignIn={vi.fn()} onGoogleSignIn={vi.fn()} />));
    });
    expect(tree.toJSON()).toBeNull();
    await act(async () => tree.unmount());
  });

  it('keeps the configured Google action reachable when the native Apple flow is unavailable', async () => {
    const onGoogle = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(render(<LoginSocialSection hasAppleSignIn={false} hasGoogleOAuth socialLoading={null} isSubmitting={false} onAppleSignIn={vi.fn()} onGoogleSignIn={onGoogle} />));
    });
    const buttons = tree.root.findAllByType('social-button' as React.ElementType);
    expect(buttons.map((button) => button.props.accessibilityLabel)).toEqual([instance.t('signIn.continueWithGoogle', { ns: 'auth' })]);
    await act(async () => buttons[0].props.onPress());
    expect(onGoogle).toHaveBeenCalledOnce();
    await act(async () => tree.unmount());
  });

  it('preserves the supported Apple action and blocks duplicate input during sign-in', async () => {
    const onApple = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(render(<LoginSocialSection hasAppleSignIn hasGoogleOAuth={false} socialLoading={null} isSubmitting={false} onAppleSignIn={onApple} onGoogleSignIn={vi.fn()} />));
    });
    await act(async () => tree.root.findByType('social-button' as React.ElementType).props.onPress());
    expect(onApple).toHaveBeenCalledOnce();
    await act(async () => {
      tree.update(render(<LoginSocialSection hasAppleSignIn hasGoogleOAuth={false} socialLoading="apple" isSubmitting={false} onAppleSignIn={onApple} onGoogleSignIn={vi.fn()} />));
    });
    expect(tree.root.findByType('social-button' as React.ElementType).props.disabled).toBe(true);
    await act(async () => tree.unmount());
  });
});

/**
 * The gate every social surface consults before offering Google: a build
 * whose client ids are missing, blank, or placeholders must offer no Google
 * button. The old rule was "any client id present", so a build that forgot
 * its ids — or copied .env.example, whose values are
 * `your-google-android-client-id`-shaped — offered a button whose request
 * carried an id Google does not recognise: an external error page where a
 * sign-in button should be. The rule now fails closed on the id THIS
 * platform's request resolves to, and the crash-guard placeholders in the
 * request config never reach Google because the button is not offered.
 */
describe('the Google OAuth gate fails closed on placeholder client ids', () => {
  const ENV_KEYS = [
    'EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID',
    'EXPO_PUBLIC_GOOGLE_OAUTH_IOS_CLIENT_ID',
    'EXPO_PUBLIC_GOOGLE_OAUTH_ANDROID_CLIENT_ID',
    'EXPO_PUBLIC_GOOGLE_OAUTH_WEB_CLIENT_ID',
  ] as const;

  /** A Google-issued id's shape: <digits>-<random>.apps.googleusercontent.com */
  const REAL_ID = '1234567890123-abc456def789.apps.googleusercontent.com';

  let savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

  beforeEach(() => {
    // Env state is blocked here, per test — never in the describe body, so
    // collection-time state cannot leak between files or tests.
    savedEnv = {};
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  const setIds = (ids: Partial<Record<(typeof ENV_KEYS)[number], string>>) => {
    for (const [key, value] of Object.entries(ids)) {
      process.env[key] = value;
    }
  };

  it('offers no Google button when the build carries no client ids at all', () => {
    for (const platform of ['ios', 'android', 'web']) {
      expect(hasGoogleOAuthConfig(platform), `${platform} offered Google with no ids configured`).toBe(false);
    }
  });

  const placeholderCases: Array<{ placeholder: string; key: (typeof ENV_KEYS)[number] }> = [
    { placeholder: 'dev-client-id-placeholder', key: 'EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID' },
    { placeholder: 'dev-android-client-id-placeholder', key: 'EXPO_PUBLIC_GOOGLE_OAUTH_ANDROID_CLIENT_ID' },
    { placeholder: 'your-google-android-client-id', key: 'EXPO_PUBLIC_GOOGLE_OAUTH_ANDROID_CLIENT_ID' },
    { placeholder: 'your-google-ios-client-id', key: 'EXPO_PUBLIC_GOOGLE_OAUTH_IOS_CLIENT_ID' },
    { placeholder: 'your-google-web-client-id', key: 'EXPO_PUBLIC_GOOGLE_OAUTH_WEB_CLIENT_ID' },
  ];

  it.each(placeholderCases)('offers no Google button for the $placeholder placeholder in $key', ({ placeholder, key }) => {
    process.env[key] = placeholder;
    for (const platform of ['ios', 'android', 'web']) {
      expect(hasGoogleOAuthConfig(platform), `${platform} offered Google for placeholder "${placeholder}"`).toBe(false);
    }
  });

  it('counts a blank or whitespace-only id as unset', () => {
    setIds({ EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID: '   ' });
    expect(hasGoogleOAuthConfig('ios')).toBe(false);
    expect(hasGoogleOAuthConfig('android')).toBe(false);
  });

  it('offers Google when the platform slot carries a Google-issued id', () => {
    setIds({ EXPO_PUBLIC_GOOGLE_OAUTH_ANDROID_CLIENT_ID: REAL_ID });
    expect(hasGoogleOAuthConfig('android')).toBe(true);
    // The iOS request resolves through iosClientId ?? clientId — the Android
    // id never reaches it, so iOS is not offered a button that would fail.
    expect(hasGoogleOAuthConfig('ios')).toBe(false);
  });

  it('offers Google on every platform when the shared client id is Google-issued', () => {
    setIds({ EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID: REAL_ID });
    for (const platform of ['ios', 'android', 'web']) {
      expect(hasGoogleOAuthConfig(platform), `${platform} was not offered Google with a real shared client id`).toBe(true);
    }
  });

  it('the shared request config never hands the hook an undefined id, and passes real ids through', () => {
    // The hook throws on an undefined resolved id, which would take the whole
    // screen down in a build with no OAuth configured — the crash-guards keep
    // that from happening. They are unreachable through the UI: the button is
    // offered only when the gate above is true.
    const unconfigured = googleIdTokenAuthRequestConfig();
    expect(typeof unconfigured.clientId).toBe('string');
    expect(typeof unconfigured.androidClientId).toBe('string');

    setIds({ EXPO_PUBLIC_GOOGLE_OAUTH_ANDROID_CLIENT_ID: REAL_ID });
    const configured = googleIdTokenAuthRequestConfig();
    expect(configured.androidClientId).toBe(REAL_ID);
    expect(configured.iosClientId).toBeUndefined();
  });
});

describe('every social surface routes the Google gate through the shared module', () => {
  const SRC = path.resolve(__dirname, '..');
  const read = (relative: string) => readFileSync(path.join(SRC, relative), 'utf8');

  const surfaces = [
    'screens/SignUpScreen.tsx',
    'screens/DeleteAccountScreen.tsx',
    'hooks/authlanding/useAuthLanding.ts',
    'hooks/login/useSocialSignIn.ts',
  ];

  it.each(surfaces)('%s offers Google only through the shared gate and config', (relative) => {
    const source = read(relative);
    expect(source, `${relative} no longer imports the shared Google OAuth module`).toContain('lib/googleOAuthConfig');
    // No inline placeholder fallbacks and no direct env reads: the gate and
    // the request config exist once, in lib/googleOAuthConfig.ts.
    expect(source, `${relative} inlines a placeholder client id`).not.toMatch(/dev-client-id-placeholder|dev-android-client-id-placeholder/);
    expect(source, `${relative} reads the Google OAuth env directly`).not.toMatch(/process\.env\.EXPO_PUBLIC_GOOGLE_OAUTH/);
  });

  it('the login view-models module no longer keeps its own copy of the gate', () => {
    const source = read('components/login/loginViewModels.ts');
    expect(source).not.toMatch(/export function hasGoogleOAuthConfig/);
  });
});
