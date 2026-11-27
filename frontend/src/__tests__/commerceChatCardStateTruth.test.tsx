/**
 * The commerce card that arrives inside a chat thread.
 *
 * What this file exists because of:
 *
 * 1. A status chip beside the title. The card rendered "Payment confirmed" with a
 *    "PAID" chip, "Order cancelled" with a "CANCELLED" chip, "Confirm receipt"
 *    with "ACTION NEEDED" — the same fact printed twice, in a coloured fill that
 *    did no work, in capital letters, in English only, while the title beside it
 *    was translated. Eleven hardcoded strings restating a title the card already
 *    had.
 * 2. A present-tense "Next:" line under a past announcement. This card is a chat
 *    message: it announces one event at one moment (`order_placed` is emitted for
 *    every order status — backend/api/src/lib/orderChatCards.ts), so
 *    "Seller preparing for dispatch" printed beside a months-old card describes a
 *    state this surface never observed, in English, while the order surfaces
 *    derive the real forward path from the order row (`resolveReceiptNextSteps`).
 * 3. Dead configuration that read as behaviour. `isFailure` and `failureLabel`
 *    carried 'Cancelled' / 'Refunded' — hardcoded English strings overriding the
 *    labels `OrderStatusStepper` resolves through the status owner — but a
 *    terminal state carries no `stage`, so the stepper never rendered and the
 *    labels were unreachable. They are gone. Plus invented English fallbacks for
 *    a missing item title ('Order Item') and a missing carrier ('TRACKED').
 *
 * Every assertion compares the card to its owners — the English bundle for copy,
 * `OrderStatusStepper` itself for progress, the date formatter for the one value
 * a seller actually sent.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { appTranslationWithEnglish, englishCopy } from './helpers/englishCopy';
import { formatShortDateTime } from '../utils/dateFormat';
import { OrderStatusStepper } from '../components/orders/OrderStatusStepper';
import { CommerceStateCard, type CommerceStateType } from '../components/chat/CommerceStateCard';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }),
}));

vi.mock('../i18n/useAppTranslation', () => appTranslationWithEnglish());

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (amount: number) => `£${(amount / 100).toFixed(2)}`,
    currencyCode: 'GBP',
  }),
}));

vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('CardPress', props),
}));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('CardImage', props),
}));

const ORDER_ID = 'ord-77b3c1';

function open(props: { type: CommerceStateType } & Record<string, unknown>): TestRenderer.ReactTestRenderer {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<CommerceStateCard orderId={ORDER_ID} {...props} />);
  });
  return tree;
}

function allText(tree: TestRenderer.ReactTestRenderer): string {
  const texts: string[] = [];
  for (const node of tree.root.findAll(() => true)) {
    for (const child of node.children) if (typeof child === 'string') texts.push(child);
  }
  return texts.join('\n');
}

/** Count the progress ladders a render actually draws. */
function ladders(tree: TestRenderer.ReactTestRenderer): number {
  return tree.root.findAll((node) => node.type === OrderStatusStepper).length;
}

/** The forward path the order surfaces own. A chat card must not restate it. */
const OWNED_FORWARD_PATH = [
  'pay',
  'dispatch',
  'deliver',
  'confirm_review',
].map((step) => englishCopy('commerce', `order.receipt.next.${step}`));

describe('the commerce card states the announced state once', () => {
  it('renders the translated state title with no capital restatement beside it', () => {
    const paid = open({ type: 'payment_confirmed', itemTitle: 'Wool overshirt' });
    const text = allText(paid);
    expect(text).toContain(englishCopy('messaging', 'orders.paymentConfirmed'));
    expect(text).not.toContain('PAID');
    expect(text).not.toContain('DISPATCHED');
  });

  it('does not caption a cancelled order twice', () => {
    const text = allText(open({ type: 'order_cancelled' }));
    expect(text).toContain(englishCopy('messaging', 'orders.cancelled'));
    expect(text).not.toContain('CANCELLED');
  });

  it('states the state once: no second sentence describing what happens next', () => {
    for (const type of ['order_placed', 'payment_confirmed', 'order_shipped', 'order_in_transit', 'label_created'] as const) {
      const text = allText(open({ type }));
      for (const sentence of OWNED_FORWARD_PATH) {
        expect(text, `${type} claims a forward path the order surfaces own`).not.toContain(sentence);
      }
      expect(text).not.toContain('Next:');
    }
  });

  it('draws no progress ladder under a terminal state, and one under a live one', () => {
    // A cancelled or refunded order is not still in progress. The card used to
    // carry `isFailure` / `failureLabel` for a ladder it never rendered.
    expect(ladders(open({ type: 'order_cancelled' }))).toBe(0);
    expect(ladders(open({ type: 'order_refunded' }))).toBe(0);
    expect(ladders(open({ type: 'order_shipped' }))).toBe(1);

    const text = allText(open({ type: 'order_refunded' }));
    expect(text).toContain(englishCopy('messaging', 'orders.refunded'));
    expect(text).not.toContain('REFUNDED');
  });
});

describe('the commerce card shows what it was actually given', () => {
  const PROPOSED = '2026-12-04T09:00:00.000Z';

  it('keeps the dispatch date a seller proposed, worded by its existing key', () => {
    const text = allText(open({
      type: 'extension_requested',
      extensionDays: 3,
      proposedShipBy: PROPOSED,
    }));
    expect(text).toContain(englishCopy('messaging', 'orders.extensionRequestedBody', { count: 3 }));
    expect(text).toContain(englishCopy('messaging', 'orders.extensionNewDeadline', {
      date: formatShortDateTime(PROPOSED),
    }));
  });

  it('invents nothing when a request carries no date', () => {
    const text = allText(open({ type: 'extension_requested' }));
    expect(text).toContain(englishCopy('messaging', 'orders.extensionRequestedBodyGeneric'));
    expect(text).not.toContain('Awaiting');
    expect(text).not.toContain('REQUEST');
  });

  it('labels a tracking number through the shipment owner when no carrier is named', () => {
    const text = allText(open({ type: 'order_shipped', trackingNumber: 'RM123456789GB' }));
    expect(text).toContain(englishCopy('orders', 'shipment.trackingNumber'));
    expect(text).toContain('RM123456789GB');
    expect(text).not.toContain('TRACKED');
  });

  it('does not invent a title for an item the card only carries as media', () => {
    const text = allText(open({ type: 'order_shipped', itemImage: 'overshirt.jpg' }));
    expect(text).not.toContain('Order Item');
    expect(text).toContain(`#${ORDER_ID.slice(0, 8).toUpperCase()}`);
  });

  it('gives a prompt a verb, and an announcement the order link', () => {
    const confirm = allText(open({ type: 'delivery_confirm_prompt' }));
    expect(confirm).toContain(englishCopy('messaging', 'orders.confirmReceiptCta'));
    expect(confirm).not.toContain(englishCopy('messaging', 'orders.viewDetails'));

    const announced = allText(open({ type: 'order_delivered' }));
    expect(announced).toContain(englishCopy('messaging', 'orders.viewDetails'));
  });
});
