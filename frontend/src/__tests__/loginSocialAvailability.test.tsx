import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { buildI18nResources } from '../i18n/locales';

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
