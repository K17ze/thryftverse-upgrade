/**
 * SellerTaxStatementScreen — the seller's annual money statement (commerce leg).
 *
 * Holds the surface to its contract:
 *
 *   1. the summary renders from the contract — each stated figure appears
 *      under its label, and zero legs render nothing (the document never
 *      pads itself with rows of zeros that read like data);
 *   2. an unstated payout fee (null — unknown) renders NO fee line:
 *      fail-closed, unknown is not £0.00;
 *   3. a year with no rows is an honest empty statement — one line saying
 *      so, never a table of zeros;
 *   4. the years-with-activity picker lists the backend's real years and a
 *      chip re-fetches that year;
 *   5. the load failure channel renders the retry surface, not a document.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  fetchSellerTaxSummary: vi.fn(),
  shareSellerTaxSummaryCsv: vi.fn(),
  goBack: vi.fn(),
  show: vi.fn(),
}));

const COLORS = {
  background: '#101010',
  surface: '#181818',
  textPrimary: '#FFFFFF',
  textSecondary: '#C4C4C4',
  textMuted: '#A3A3A3',
  brand: '#C9A227',
  border: '#333333',
  borderSubtle: '#2A2A2A',
  dangerText: '#FF8A8A',
};

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: COLORS, isDark: true }),
}));

vi.mock('../i18n/useAppTranslation', () => ({
  // The key IS the assertion surface: the copy catalogue's job is to give
  // each key a sentence; this test holds the screen to WHICH keys it asks
  // for and with which figures.
  useAppTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: vi.fn(), goBack: h.goBack }),
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: h.show }),
}));

vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: false, isConnected: true, connectionType: 'wifi' }),
}));

vi.mock('../services/taxSummary', () => ({
  fetchSellerTaxSummary: (...args: unknown[]) => h.fetchSellerTaxSummary(...args),
  shareSellerTaxSummaryCsv: (...args: unknown[]) => h.shareSellerTaxSummaryCsv(...args),
}));

vi.mock('../lib/apiClient', () => ({
  parseApiError: (cause: unknown, fallback?: string) => ({
    message: (fallback as string) ?? 'request failed',
  }),
}));

vi.mock('../utils/currency', () => ({
  formatCoOwnGbp: (value: number | null | undefined) =>
    value == null ? '—' : `£${value.toFixed(2)}`,
}));

vi.mock('../utils/readerLocale', () => ({
  readerLocale: () => 'en-GB',
}));

vi.mock('../components/flagship', () => {
  const ReactModule = require('react');
  return {
    FlagshipScreen: ({ header, children }: { header?: React.ReactNode; children?: React.ReactNode }) =>
      ReactModule.createElement(ReactModule.Fragment, null, header, children),
    FlagshipHeader: ({ title, onBack }: { title?: string; onBack?: () => void }) =>
      ReactModule.createElement(
        'View',
        null,
        ReactModule.createElement('Text', null, title),
        ReactModule.createElement('Text', { onPress: onBack }, 'back'),
      ),
  };
});

vi.mock('../components/ui/AppButton', () => {
  const ReactModule = require('react');
  return {
    AppButton: ({ title, onPress, disabled }: { title?: string; onPress?: () => void; disabled?: boolean }) =>
      ReactModule.createElement(
        'View',
        { testID: 'app-button', disabled },
        ReactModule.createElement('Text', { onPress, testID: 'app-button-title' }, title),
      ),
  };
});

vi.mock('../components/ui/AppInput', () => {
  const ReactModule = require('react');
  return {
    AppInput: ({ label, value, onChangeText, placeholder }: { label?: string; value?: string; onChangeText?: (t: string) => void; placeholder?: string }) =>
      ReactModule.createElement(
        'View',
        { testID: 'app-input' },
        ReactModule.createElement('Text', null, label),
        ReactModule.createElement('TextInput', { value, onChangeText, placeholder }),
      ),
  };
});

vi.mock('../components/EmptyState', () => {
  const ReactModule = require('react');
  return {
    EmptyState: ({ title, subtitle }: { title?: string; subtitle?: string }) =>
      ReactModule.createElement(
        'View',
        { testID: 'empty-state' },
        ReactModule.createElement('Text', null, title),
        ReactModule.createElement('Text', null, subtitle),
      ),
  };
});

vi.mock('../components/OfflineBanner', () => {
  const ReactModule = require('react');
  return { OfflineBanner: () => null };
});

import SellerTaxStatementScreen from '../screens/SellerTaxStatementScreen';
import type { SellerTaxSummary } from '../services/taxSummary';

// ── helpers ────────────────────────────────────────────────────────────────

function flattenNode(node: TestRenderer.ReactTestInstance | string): string {
  return typeof node === 'string' ? node : node.children.map(flattenNode).join('');
}

function text(tree: TestRenderer.ReactTestRenderer): string {
  return flattenNode(tree.root);
}

function populated(
  documentOverrides: Partial<Omit<SellerTaxSummary, 'summary'>> = {},
  summaryOverrides: Partial<SellerTaxSummary['summary']> = {},
): SellerTaxSummary {
  return {
    taxYear: '2025-2026',
    startDate: '2025-04-06',
    endDate: '2026-04-06',
    timezone: 'Europe/London',
    currency: 'GBP',
    summary: {
      grossSaleProceedsGbpMinor: 250_000,
      refundsNetGbpMinor: 12_050,
      platformFeesGbpMinor: 7_500,
      shippingFeesCollectedGbpMinor: 3_200,
      shippingFeesPaidGbpMinor: 900,
      payoutFeesGbpMinor: null,
      payoutFeeStatementsMissingCount: 2,
      payoutRequestsCount: 3,
      payoutsPaidGbpMinor: 180_000,
      netToWalletGbpMinor: 232_750,
      ...summaryOverrides,
    },
    years: ['2025-2026', '2024-2025'],
    yearsTruncated: false,
    generatedAt: '2026-12-20T10:00:00.000Z',
    ...documentOverrides,
  };
}

async function mount(): Promise<TestRenderer.ReactTestRenderer> {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<SellerTaxStatementScreen />);
  });
  // Flush the mount fetch and the state it sets.
  await act(async () => {
    await Promise.resolve();
  });
  return tree;
}

beforeEach(() => {
  h.fetchSellerTaxSummary.mockReset();
  h.shareSellerTaxSummaryCsv.mockReset();
  h.goBack.mockReset();
  h.show.mockReset();
});

describe('SellerTaxStatementScreen', () => {
  it('opens on the backend-stated current year and renders the contract figures', async () => {
    const document = populated();
    h.fetchSellerTaxSummary.mockResolvedValue(document);

    const tree = await mount();
    const rendered = text(tree);

    // The mount read asks for no year — the backend states which year is current.
    expect(h.fetchSellerTaxSummary).toHaveBeenCalledTimes(1);
    expect(h.fetchSellerTaxSummary).toHaveBeenCalledWith(undefined);

    // Every stated leg renders under its label, in GBP major units.
    expect(rendered).toContain('grossSaleProceeds');
    expect(rendered).toContain('£2500.00');
    expect(rendered).toContain('refunds');
    expect(rendered).toContain('£120.50');
    expect(rendered).toContain('platformFees');
    expect(rendered).toContain('£75.00');
    expect(rendered).toContain('shippingFeesCollected');
    expect(rendered).toContain('£32.00');
    expect(rendered).toContain('shippingFeesPaid');
    expect(rendered).toContain('£9.00');
    expect(rendered).toContain('payoutsPaid');
    expect(rendered).toContain('£1800.00');
    expect(rendered).toContain('netToWallet');
    expect(rendered).toContain('£2327.50');
    expect(rendered).toContain('notTaxAdvice');
  });

  it('renders no fee line for an unstated payout fee — unknown is not £0.00', async () => {
    h.fetchSellerTaxSummary.mockResolvedValue(populated({}, { payoutFeesGbpMinor: null }));

    const tree = await mount();
    const rendered = text(tree);

    expect(rendered).not.toContain('payoutFees');
    // The stated legs still render — the unknown leg is absent, not zero.
    expect(rendered).toContain('payoutsPaid');
  });

  it('renders a stated payout fee when the backend states one', async () => {
    h.fetchSellerTaxSummary.mockResolvedValue(populated({}, { payoutFeesGbpMinor: 250, payoutFeeStatementsMissingCount: 0 }));

    const tree = await mount();
    const rendered = text(tree);

    expect(rendered).toContain('payoutFees');
    expect(rendered).toContain('£2.50');
  });

  it('hides zero legs — the document never pads itself with rows of zeros', async () => {
    h.fetchSellerTaxSummary.mockResolvedValue(populated({}, {
      refundsNetGbpMinor: 0,
      platformFeesGbpMinor: 0,
      shippingFeesCollectedGbpMinor: 0,
      shippingFeesPaidGbpMinor: 0,
      payoutsPaidGbpMinor: 0,
      payoutFeesGbpMinor: 0,
      payoutRequestsCount: 0,
    }));

    const tree = await mount();
    const rendered = text(tree);

    expect(rendered).not.toContain('refunds');
    expect(rendered).not.toContain('platformFees');
    expect(rendered).not.toContain('shippingFeesCollected');
    expect(rendered).not.toContain('shippingFeesPaid');
    expect(rendered).not.toContain('payoutFees');
    expect(rendered).not.toContain('payoutsPaid');
    // Gross and the net identity still render — they are the document.
    expect(rendered).toContain('grossSaleProceeds');
    expect(rendered).toContain('netToWallet');
  });

  it('a year with no rows is an honest empty statement — one line, not a table of zeros', async () => {
    h.fetchSellerTaxSummary.mockResolvedValue({
      ...populated(),
      years: [],
      summary: {
        grossSaleProceedsGbpMinor: 0,
        refundsNetGbpMinor: 0,
        platformFeesGbpMinor: 0,
        shippingFeesCollectedGbpMinor: 0,
        shippingFeesPaidGbpMinor: 0,
        payoutFeesGbpMinor: 0,
        payoutFeeStatementsMissingCount: 0,
        payoutRequestsCount: 0,
        payoutsPaidGbpMinor: 0,
        netToWalletGbpMinor: 0,
      },
    });

    const tree = await mount();
    const rendered = text(tree);

    expect(rendered).toContain('noActivity');
    expect(rendered).not.toContain('grossSaleProceeds');
    expect(rendered).not.toContain('netToWallet');
    // No years to pick — no picker row.
    expect(rendered).not.toContain('yearsWithActivity');
  });

  it('the picker lists the backend\'s real years and a chip re-fetches that year', async () => {
    h.fetchSellerTaxSummary.mockResolvedValue(populated());

    const tree = await mount();

    expect(text(tree)).toContain('yearsWithActivity');

    // Find the chip for the older year and press it.
    const chip = tree.root
      .findAll((node) => node.props?.onPress !== undefined)
      .find((node) => flattenNode(node) === '2024-2025');
    expect(chip, 'a chip for the older activity year is rendered').toBeTruthy();

    h.fetchSellerTaxSummary.mockResolvedValue(populated({ taxYear: '2024-2025' }));
    await act(async () => {
      chip!.props.onPress();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(h.fetchSellerTaxSummary).toHaveBeenLastCalledWith('2024-2025');
  });

  it('the load failure channel renders the retry surface, not a document', async () => {
    h.fetchSellerTaxSummary.mockRejectedValue(new Error('network'));

    const tree = await mount();

    expect(text(tree)).toContain('loadErrorTitle');
    expect(tree.root.findAll((node) => node.props.testID === 'empty-state')).toHaveLength(1);
    expect(text(tree)).not.toContain('grossSaleProceeds');
  });

  it('the CSV action hands the loaded statement to the export, never a re-derived document', async () => {
    const document = populated();
    h.fetchSellerTaxSummary.mockResolvedValue(document);
    h.shareSellerTaxSummaryCsv.mockResolvedValue(undefined);

    const tree = await mount();

    const button = tree.root
      .findAll((node) => node.props?.onPress !== undefined)
      .find((node) => flattenNode(node).includes('downloadCsv'));
    expect(button, 'the CSV action is rendered').toBeTruthy();

    await act(async () => {
      button!.props.onPress();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(h.shareSellerTaxSummaryCsv).toHaveBeenCalledTimes(1);
    expect(h.shareSellerTaxSummaryCsv).toHaveBeenCalledWith(document);
  });
});