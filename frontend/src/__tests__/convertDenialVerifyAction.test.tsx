/**
 * The KYC-required denial's verify action (item 6) — the convert error
 * step's decision boundary.
 *
 * The contract under test: a conversion refused by the KYC-required
 * compliance gate (WALLET_CAPABILITY_KYC_REQUIRED, carried to the step by
 * useConvertSubmission's error state) swaps the error step's primary
 * action from the futile "Try again" to "Verify identity" — the denial's
 * honest fix. Every other failure keeps "Try again". The shared
 * FlagshipState shell is captured at its prop boundary (the
 * auctionDetailDockNotice pattern): this test pins what the error step
 * DECIDES to hand the shell, not the shell's own rendering.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { ConvertErrorStep } from '../components/wallet/ConvertErrorStep';

const captured = vi.hoisted(() => ({ stateProps: null as Record<string, unknown> | null }));

vi.mock('../components/flagship/FlagshipState', () => ({
  FlagshipState: (props: Record<string, unknown>) => {
    captured.stateProps = props;
    return null;
  },
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: {} }),
}));

function renderStep(props: Partial<React.ComponentProps<typeof ConvertErrorStep>>) {
  captured.stateProps = null;
  act(() => {
    TestRenderer.create(
      <ConvertErrorStep
        errorMessage="Complete identity verification to continue with this wallet operation."
        correlationId={null}
        onTryAgain={vi.fn()}
        onCancel={vi.fn()}
        {...props}
      />,
    );
  });
}

describe('the convert error step — denial-paced actions', () => {
  it('a KYC-required refusal offers verification, not a retry that cannot change the outcome', () => {
    const onVerifyIdentity = vi.fn();
    const onTryAgain = vi.fn();
    renderStep({
      requiresIdentityVerification: true,
      onTryAgain,
      onVerifyIdentity,
    });
    const props = captured.stateProps;

    expect(props?.actionLabel).toBe('Verify identity');
    // The primary action IS the verify handler — not the retry.
    expect(props?.onAction).toBe(onVerifyIdentity);
    // Cancel remains — the honest action set for a compliance denial is
    // verify-or-leave, never a retry.
    expect(props?.secondaryActionLabel).toBe('Cancel');
  });

  it('every other failure keeps the try-again recovery', () => {
    renderStep({ requiresIdentityVerification: false });

    expect(captured.stateProps?.actionLabel).toBe('Try again');
  });

  it('the default (prop omitted) keeps the try-again recovery', () => {
    renderStep({});

    expect(captured.stateProps?.actionLabel).toBe('Try again');
  });
});