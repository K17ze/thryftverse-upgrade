import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Modal, Pressable, ScrollView } from 'react-native';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: { background: '#fff', overlay: '#000', border: '#ccc', surfaceAlt: '#eee', textPrimary: '#000', textSecondary: '#555', textMuted: '#666', brand: '#000', borderSubtle: '#ddd' } }) }));
vi.mock('../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value}` }) }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/ui/AppButton', () => ({ AppButton: () => null }));

import { MakeOfferReviewSheet } from '../components/offers/MakeOfferReviewSheet';

describe('offer review modal', () => {
  it('keeps the review scrollable and supports dismissal', () => {
    const onDismiss = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<MakeOfferReviewSheet
      isCounterOffer={false} previousOffer={undefined} itemImageUri={undefined} title="Jacket"
      price={100} numericOfferGbp={80} platformChargeGbp={4} total={84} expiryHours={24}
      message=""
      errorMsg="" isSubmitting={false} counterpartyHandle={null} counterpartyStanding={null}
      counterpartyPauseLine={null} onMessageSeller={vi.fn()} onDismiss={onDismiss}
      onRetry={vi.fn()} onConfirm={vi.fn()} />); });
    const modal = renderer.root.findByType(Modal);
    expect(renderer.root.findAllByType(ScrollView)).toHaveLength(1);
    act(() => modal.props.onRequestClose());
    expect(onDismiss).toHaveBeenCalledOnce();
    const backdrop = renderer.root.findAllByType(Pressable).find(node => node.props.accessibilityLabel === 'offers:make.a11y.cancelReview');
    expect(backdrop?.props.disabled).toBe(false);
    act(() => { renderer.update(<MakeOfferReviewSheet
      isCounterOffer={false} previousOffer={undefined} itemImageUri={undefined} title="Jacket"
      price={100} numericOfferGbp={80} platformChargeGbp={4} total={84} expiryHours={24}
      message=""
      errorMsg="" isSubmitting counterpartyHandle={null} counterpartyStanding={null}
      counterpartyPauseLine={null} onMessageSeller={vi.fn()} onDismiss={onDismiss}
      onRetry={vi.fn()} onConfirm={vi.fn()} />); });
    act(() => renderer.root.findByType(Modal).props.onRequestClose());
    expect(onDismiss).toHaveBeenCalledOnce();
    expect(renderer.root.findAllByType(Pressable).find(node => node.props.accessibilityLabel === 'offers:make.a11y.cancelReview')?.props.disabled).toBe(true);
    act(() => renderer.unmount());
  });
});
