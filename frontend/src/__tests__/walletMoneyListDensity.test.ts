/**
 * walletMoneyListDensity.test.ts
 *
 * Wave 94 — the money lists opt in to the compact density posture.
 *
 * Robinhood's money family is table-dense by census; the app's compact
 * posture (theme/density.ts) already states that grammar — 56pt rows inside
 * the Design.md C2 dense-value band, 8pt row padding, zero row gap (the
 * hairline separator does the separating work), the posture's section gap
 * opening the day/month bands. What was missing was the opt-in: the wallet
 * lists carried local row geometry (a private 56 constant on one path,
 * Control.row — a control height, not a dense-value row height — on the
 * other), so the two ledger list paths could disagree about a row and the
 * posture stayed decorative.
 *
 * These locks hold the opt-in: both text-only money list paths source their
 * row geometry from the one posture, the retired local constant stays
 * retired, and the posture's stated geometry matches the band it claims.
 * Media-bearing position cards are deliberately NOT here — they wear the
 * regular rhythm; the posture applies where the rows are text-only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DENSITY_CONFIGS } from '../theme/density';

const source = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe('the wallet money lists read the compact density posture', () => {
  it('the Activity list sources its row geometry from the posture', () => {
    const text = source('components/wallet/WalletTransactionHistory.tsx');
    // One source for the posture — imported from the theme, not re-declared.
    expect(text).toContain("from '../../theme/density'");
    expect(text).toContain('DENSITY_CONFIGS.compact');
    // The row, the skeleton that mirrors it, and the day bands all read the
    // posture: row height, row padding, section gap.
    expect(text).toContain('compact.rowHeight');
    expect(text).toContain('compact.rowVerticalPadding');
    expect(text).toContain('compact.sectionGap');
    // The retired local row-height constant stays gone — one source for the
    // row height, so the two ledger paths cannot drift apart again.
    expect(text).not.toContain('WALLET_TRANSACTION_ROW_HEIGHT');
  });

  it('the month-rail ledger row sources its geometry from the same posture', () => {
    const text = source('components/wallet/LedgerRow.tsx');
    expect(text).toContain("from '../../theme/density'");
    expect(text).toContain('DENSITY_CONFIGS.compact');
    expect(text).toContain('compact.rowHeight');
    expect(text).toContain('compact.rowVerticalPadding');
    expect(text).toContain('compact.sectionGap');
    // Control.row (48) is a control height, not a dense-value row height —
    // the month-rail path no longer sits below the Design.md C2 band while
    // the Activity path honors it.
    expect(text).not.toMatch(/minHeight: Control\.row/);
  });

  it('the commerce ledger list sources its geometry from the same posture', () => {
    // Wave 102: the unified commerce money ledger joined the family — its
    // rows read the one posture the wallet lists read, so one grammar rules
    // every money list in the app.
    const text = source('screens/BalanceHistoryScreen.tsx');
    expect(text).toContain("from '../theme/density'");
    expect(text).toContain('DENSITY_CONFIGS.compact');
    expect(text).toContain('compact.rowHeight');
    expect(text).toContain('compact.rowVerticalPadding');
    expect(text).toContain('compact.sectionGap');
  });

  it('the posture itself states the geometry both paths now read', () => {
    // 56pt rows — a named point inside the Design.md C2 52–64pt dense-value
    // band — 8pt row padding, and zero row gap: the hairline separator is
    // the separating work, not spacing.
    expect(DENSITY_CONFIGS.compact.rowHeight).toBe(56);
    expect(DENSITY_CONFIGS.compact.rowVerticalPadding).toBe(8);
    expect(DENSITY_CONFIGS.compact.rowGap).toBe(0);
  });
});