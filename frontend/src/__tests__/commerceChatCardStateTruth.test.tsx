/**
 * The commerce card that arrives inside a chat thread.
 *
 * What this file exists because of:
 *
 * 1. A status chip beside the title. The card rendered "Payment confirmed" with a
 *    "PAID" chip, "Order cancelled" with "CANCELLED", "Confirm receipt" with
 *    "ACTION NEEDED" — the same fact printed twice, in a coloured fill that did
 *    no work, in capital letters, in English only, while the title beside it was
 *    translated. Eleven hardcoded strings restating a title the card already had.
 * 2. A present-tense "Next:" line under a past announcement. This card is a chat
 *    message: it announces one event at one moment (`order_placed` is emitted for
 *    every order status — backend/api/src/lib/orderChatCards.ts), so "Seller
 *    preparing for dispatch" printed beside a months-old card describes a state
 *    this surface never observed, in English, while the order surfaces derive the
 *    real forward path from the order row (`resolveReceiptNextSteps`).
 * 3. Dead configuration that read as behaviour. `isFailure` and `failureLabel`
 *    carried 'Cancelled' / 'Refunded' — hardcoded English strings overriding the
 *    labels `OrderStatusStepper` resolves through the status owner — but a
 *    terminal state carries no `stage`, so the stepper never rendered and the
 *    labels were unreachable. They are gone. Plus invented English fallbacks for
 *    a missing item title ('Order Item') and a missing carrier ('TRACKED').
 * 4. A five-stage progress ladder inside the card. The card announces ONE event,
 *    so a Placed/Paid/Shipped/In transit/Delivered ladder stated a present-tense
 *    progress this surface never observed — and its labels truncated at the
 *    ~340pt card edge. The order surfaces own the live progress. No state of
 *    this card draws a ladder now, terminal or live.
 * 5. Four glyph containers on one card — a header squircle, a fallback shirt
 *    tile, a tracking chip's package glyph, a footer chevron — plus surfaceAlt
 *    panels wrapped around the item and the tracking number. The card is one
 *    quiet object: title, body, item, optional quiet lines. Tone is the title's
 *    text colour; the item's thumbnail appears only when the backend sent one.
 * 6. A "View details →" footer restating the card's own pressability. The card
 *    is the press target; prompt states keep their verb as one quiet brand line.
 * 7. A restated heading on a prompt card. The delivery_confirm_prompt title
 *    (`orders.confirmReceipt`) and its action (`orders.confirmReceiptCta`) are
 *    the same phrase — "Confirm receipt" — so the card printed the heading
 *    twice: once as the state, once as the brand line beneath it. The action
 *    line now renders only when it says what the title does not already say.
 *
 * Every assertion compares the card to its owners — the English bundle for copy,
 * `OrderStatusStepper` for the ladders it must no longer draw, the theme for the
 * tone it must carry in ink, the date formatter for the one value a seller
 * actually sent.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { appTranslationWithEnglish, englishCopy } from './helpers/englishCopy';
import { formatShortDateTime } from '../utils/dateFormat';
import { OrderStatusStepper } from '../components/orders/OrderStatusStepper';
import { AppIcon } from '../components/common/AppIcon';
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

/** Every string a render prints, one entry per text node, in order. */
function textStrings(tree: TestRenderer.ReactTestRenderer): string[] {
  const texts: string[] = [];
  for (const node of tree.root.findAll(() => true)) {
    for (const child of node.children) if (typeof child === 'string') texts.push(child);
  }
  return texts;
}

function allText(tree: TestRenderer.ReactTestRenderer): string {
  return textStrings(tree).join('\n');
}

/** Count the progress ladders a render actually draws. */
function ladders(tree: TestRenderer.ReactTestRenderer): number {
  return tree.root.findAll((node) => node.type === OrderStatusStepper).length;
}

/** Count the glyph containers a render actually draws. */
function glyphs(tree: TestRenderer.ReactTestRenderer): number {
  return tree.root.findAll((node) => node.type === AppIcon).length;
}

/** Every text colour any rendered node carries, tone checks included. */
function textInks(tree: TestRenderer.ReactTestRenderer): string[] {
  const inks: string[] = [];
  for (const node of tree.root.findAll(() => true)) {
    const style = node.props?.style;
    const entries = Array.isArray(style) ? style : [style];
    for (const entry of entries) {
      if (entry && typeof entry === 'object' && 'color' in entry) {
        inks.push(String((entry as { color?: unknown }).color));
      }
    }
  }
  return inks;
}

/** Every background fill any rendered node carries — a nested panel is a fill. */
function surfaceFills(tree: TestRenderer.ReactTestRenderer): string[] {
  const fills: string[] = [];
  for (const node of tree.root.findAll(() => true)) {
    const style = node.props?.style;
    const entries = Array.isArray(style) ? style : [style];
    for (const entry of entries) {
      if (entry && typeof entry === 'object' && 'backgroundColor' in entry) {
        fills.push(String((entry as { backgroundColor?: unknown }).backgroundColor));
      }
    }
  }
  return fills;
}

/** The forward path the order surfaces own. A chat card must not restate it. */
const OWNED_FORWARD_PATH = [
  'pay',
  'dispatch',
  'deliver',
  'confirm_review',
].map((step) => englishCopy('commerce', `order.receipt.next.${step}`));

const ANNOUNCED_STATES = [
  'order_placed',
  'payment_confirmed',
  'label_created',
  'order_shipped',
  'order_in_transit',
  'order_delivered',
] as const;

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
    for (const type of ANNOUNCED_STATES) {
      const text = allText(open({ type }));
      for (const sentence of OWNED_FORWARD_PATH) {
        expect(text, `${type} claims a forward path the order surfaces own`).not.toContain(sentence);
      }
      expect(text).not.toContain('Next:');
    }
  });

  it('draws no progress ladder under any state — the card announces one event, not a journey', () => {
    // A cancelled or refunded order is not still in progress, and a live one is
    // not a progress report either: the backend emits `order_placed` for every
    // status, so the ladder would state a present-tense position this surface
    // never observed. The order surfaces draw the real ladder from the order row.
    for (const type of [...ANNOUNCED_STATES, 'order_cancelled', 'order_refunded', 'order_partially_refunded'] as const) {
      expect(ladders(open({ type })), `${type} draws a progress ladder`).toBe(0);
    }

    const text = allText(open({ type: 'order_refunded' }));
    expect(text).toContain(englishCopy('messaging', 'orders.refunded'));
    expect(text).not.toContain('REFUNDED');
  });
});

describe('the commerce card is one quiet object', () => {
  it('draws no glyph containers — tone is the title\'s ink, not an icon', () => {
    for (const type of [...ANNOUNCED_STATES, 'delivery_confirm_prompt', 'order_cancelled', 'extension_requested'] as const) {
      const tree = open({ type, itemImage: 'overshirt.jpg', trackingNumber: 'RM123456789GB' });
      expect(glyphs(tree), `${type} draws a glyph container`).toBe(0);
    }
  });

  it('carries a terminal state\'s tone in the title\'s ink', () => {
    const cancelled = open({ type: 'order_cancelled' });
    expect(textInks(cancelled)).toContain(LIGHT_COLORS.dangerText);

    const placed = open({ type: 'order_placed' });
    const placedInks = textInks(placed);
    expect(placedInks).not.toContain(LIGHT_COLORS.dangerText);
    expect(placedInks).not.toContain(LIGHT_COLORS.successText);
  });

  it('nests nothing: no surfaceAlt panel inside the card', () => {
    // The item and the tracking number used to sit in surfaceAlt boxes on the
    // card's own surface. They sit on the canvas now.
    for (const type of ['order_shipped', 'order_cancelled', 'extension_requested'] as const) {
      const tree = open({ type, itemImage: 'overshirt.jpg', itemTitle: 'Wool overshirt', trackingNumber: 'RM123456789GB' });
      expect(surfaceFills(tree), `${type} nests a surfaceAlt panel`).not.toContain(LIGHT_COLORS.surfaceAlt);
    }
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

  it('shows the carrier the backend named, as the backend named it', () => {
    const text = allText(open({ type: 'order_shipped', carrier: 'Royal Mail', trackingNumber: 'RM123456789GB' }));
    expect(text).toContain('Royal Mail');
    expect(text).toContain('RM123456789GB');
  });

  it('does not invent a title for an item the card only carries as media', () => {
    const text = allText(open({ type: 'order_shipped', itemImage: 'overshirt.jpg' }));
    expect(text).not.toContain('Order Item');
    expect(text).toContain(`#${ORDER_ID.slice(0, 8).toUpperCase()}`);
  });

  it('gives every prompt its verb once, and every announcement no footer at all', () => {
    // delivery_confirm_prompt's CTA key repeats its title verbatim, so the verb
    // rides on the title and prints exactly once; the other two prompts carry
    // distinct pairs and keep their verb on the quiet brand line.
    expect(textStrings(open({ type: 'delivery_confirm_prompt' }))
      .filter((line) => line === englishCopy('messaging', 'orders.confirmReceiptCta'))).toHaveLength(1);
    expect(allText(open({ type: 'feedback_prompt' })))
      .toContain(englishCopy('messaging', 'orders.leaveFeedbackCta'));
    expect(allText(open({ type: 'extension_requested' })))
      .toContain(englishCopy('messaging', 'orders.reviewRequestCta'));

    // The card itself is the press target; a "View details" row only restated it.
    for (const type of [...ANNOUNCED_STATES, 'order_cancelled'] as const) {
      const text = allText(open({ type }));
      expect(text, `${type} grew a footer restating the card's pressability`)
        .not.toContain(englishCopy('messaging', 'orders.viewDetails'));
    }
  });

  it('restates no heading: a prompt card never prints one phrase twice', () => {
    // The delivery_confirm_prompt title and CTA are the same phrase in the
    // bundle ("Confirm receipt"); printing both announced the state as the
    // heading and again as the action beneath it. The action line renders only
    // when it says what the title does not.
    for (const type of ['delivery_confirm_prompt', 'feedback_prompt', 'extension_requested'] as const) {
      const rendered = textStrings(open({ type, itemTitle: 'Wool overshirt' }));
      const repeated = rendered.filter((line, index) => rendered.indexOf(line) !== index);
      expect(repeated, `${type} renders one phrase twice`).toEqual([]);
    }
  });
});
