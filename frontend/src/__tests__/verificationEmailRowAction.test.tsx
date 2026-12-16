/**
 * The verification surface's email row — action, honest pending copy and
 * failure attribution.
 *
 * The row used to be a dead status read: "Pending — check your inbox"
 * while no verification email could ever be sent (the completion path did
 * not exist). The row is now the send control while the address is
 * unverified, and its copy tells the truth per lifecycle state — only the
 * `sent` state may claim an inbox.
 *
 * Harness: the appInlineBannerFamily pattern — react-test-renderer with
 * the theme/icon/translation modules mocked, the section real.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { StyleSheet, Text } from 'react-native';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../components/common/AppIcon', () => ({
  AppIcon: (props: Record<string, unknown>) => React.createElement('verif-icon', props),
}));
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

import { VerificationStatusSection } from '../components/verification/VerificationStatusSection';
import { resolveEmailRowKeys } from '../domain/verification';

const flat = (style: unknown): Record<string, unknown> =>
  (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;

/** The rendered string content of a node (composite Text keeps its string
 *  child in props.children; array children may hold raw strings). */
function textOf(node: unknown): string {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  const children = (node as { props?: { children?: unknown } }).props?.children;
  if (children == null) return '';
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map((child) => textOf(child)).join('');
  return '';
}

async function render(element: React.ReactElement) {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(element);
  });
  return tree;
}

const baseProps = {
  emailVerified: false,
  kycVerified: false,
  kycStatus: 'not_started' as const,
};

/** The pressable rows — the email row is the first when only it is actionable. */
function pressablesOf(tree: TestRenderer.ReactTestRenderer) {
  return tree.root.findAllByProps({ accessibilityRole: 'button' });
}

function renderedText(tree: TestRenderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll(() => true)
    .map((node) => textOf(node))
    .filter((value) => value.length > 0);
}

function textsWithColor(tree: TestRenderer.ReactTestRenderer, color: string) {
  return tree.root
    .findAllByType(Text)
    .filter((node) => flat(node.props.style).color === color);
}

describe('the email row is the send control while unverified', () => {
  it('idle: the row is pressable, labelled as the send action, badge Verify', async () => {
    const onSend = vi.fn();
    const tree = await render(
      <VerificationStatusSection {...baseProps} onSendVerificationEmail={onSend} />,
    );

    const emailRow = pressablesOf(tree).find(
      (node) => node.props.accessibilityLabel === 'steps.emailSendA11y',
    );
    expect(emailRow).toBeDefined();

    // The row's copy states what pressing does — not a claim that mail
    // is already on the way.
    const body = renderedText(tree);
    expect(body).toContain('steps.emailSubtitleSend');
    expect(body).toContain('steps.emailValueVerify');

    await act(async () => emailRow!.props.onPress());
    expect(onSend).toHaveBeenCalledOnce();
    await act(async () => tree.unmount());
  });

  it('sending: the row is a status read — no double-tap, honest copy', async () => {
    const onSend = vi.fn();
    const tree = await render(
      <VerificationStatusSection
        {...baseProps}
        onSendVerificationEmail={onSend}
        verificationSendState="sending"
      />,
    );

    const sendRow = pressablesOf(tree).find(
      (node) => node.props.accessibilityLabel === 'steps.emailSendA11y',
    );
    expect(sendRow).toBeUndefined();

    const body = renderedText(tree);
    expect(body).toContain('steps.emailSubtitleSending');
    expect(body).toContain('steps.emailValuePending');

    await act(async () => tree.unmount());
  });

  it('sent: only this state may claim an inbox', async () => {
    const tree = await render(
      <VerificationStatusSection
        {...baseProps}
        onSendVerificationEmail={vi.fn()}
        verificationSendState="sent"
      />,
    );

    const body = renderedText(tree);
    expect(body).toContain('steps.emailSubtitleSent');
    // The old untruthful pending copy is gone from the resolved states.
    expect(body).not.toContain('steps.emailPending');

    await act(async () => tree.unmount());
  });

  it('error: the resolved failure message renders in the danger tone and the row retries', async () => {
    const onSend = vi.fn();
    const tree = await render(
      <VerificationStatusSection
        {...baseProps}
        onSendVerificationEmail={onSend}
        verificationSendState="error"
        verificationSendError="Too many attempts. Wait a moment and try again."
      />,
    );

    // The failure is attributed honestly — the server/transport reason,
    // not a generic "something went wrong".
    const errorTexts = textsWithColor(tree, LIGHT_COLORS.dangerText);
    expect(
      errorTexts.some((node) => textOf(node) === 'Too many attempts. Wait a moment and try again.'),
    ).toBe(true);

    const emailRow = pressablesOf(tree).find(
      (node) => node.props.accessibilityLabel === 'steps.emailSendA11y',
    );
    expect(emailRow).toBeDefined();
    await act(async () => emailRow!.props.onPress());
    expect(onSend).toHaveBeenCalledTimes(1);

    await act(async () => tree.unmount());
  });

  it('verified: no action — the row is a plain status read', async () => {
    const tree = await render(
      <VerificationStatusSection
        {...baseProps}
        emailVerified
        onSendVerificationEmail={vi.fn()}
      />,
    );

    const sendRow = pressablesOf(tree).find(
      (node) => node.props.accessibilityLabel === 'steps.emailSendA11y',
    );
    expect(sendRow).toBeUndefined();

    const body = renderedText(tree);
    expect(body).toContain('steps.emailConfirmed');
    expect(body).toContain('steps.emailValueConfirmed');

    await act(async () => tree.unmount());
  });

  it('without a send handler the unverified row stays a status read (no dead affordance)', async () => {
    const tree = await render(<VerificationStatusSection {...baseProps} />);

    const sendRow = pressablesOf(tree).find(
      (node) => node.props.accessibilityLabel === 'steps.emailSendA11y',
    );
    expect(sendRow).toBeUndefined();

    await act(async () => tree.unmount());
  });
});

describe('the row copy resolver is pure and total', () => {
  it('maps every lifecycle state to its keys', () => {
    expect(resolveEmailRowKeys(true)).toEqual({
      subtitleKey: 'steps.emailConfirmed',
      valueKey: 'steps.emailValueConfirmed',
    });
    expect(resolveEmailRowKeys(false, 'idle')).toEqual({
      subtitleKey: 'steps.emailSubtitleSend',
      valueKey: 'steps.emailValueVerify',
    });
    expect(resolveEmailRowKeys(false, 'sending')).toEqual({
      subtitleKey: 'steps.emailSubtitleSending',
      valueKey: 'steps.emailValuePending',
    });
    expect(resolveEmailRowKeys(false, 'sent')).toEqual({
      subtitleKey: 'steps.emailSubtitleSent',
      valueKey: 'steps.emailValuePending',
    });
    // The error state re-offers the action; the resolved message renders
    // over the subtitle slot in the section.
    expect(resolveEmailRowKeys(false, 'error')).toEqual({
      subtitleKey: 'steps.emailSubtitleSend',
      valueKey: 'steps.emailValueVerify',
    });
  });
});

describe('the copy catalogue carries every key the row resolves', () => {
  const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const en = JSON.parse(
    readFileSync(path.join(SRC, 'i18n', 'locales', 'en.json'), 'utf8'),
  ) as { verification: { steps: Record<string, string> } };

  it('the new email-row keys exist in English', () => {
    expect(en.verification.steps.emailValueVerify).toBe('Verify');
    expect(en.verification.steps.emailSubtitleSend).toBe('Send a verification link to this address');
    expect(en.verification.steps.emailSubtitleSending).toBe('Sending link…');
    expect(en.verification.steps.emailSubtitleSent).toBe('Link sent — check your inbox');
    expect(en.verification.steps.emailSendA11y).toBe('Send a verification link');
  });

  it('additive-only: the keys the row no longer resolves stay in the catalogue', () => {
    // emailPending is no longer rendered by the resolver, but removing
    // catalogue copy is not this change's to make — it stays for the
    // translation pipeline.
    expect(en.verification.steps.emailPending).toBeDefined();
    expect(en.verification.steps.emailValuePending).toBeDefined();
  });
});
