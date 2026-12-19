/**
 * withdrawSemanticsClosure.test.ts
 *
 * Route-truth guards for the withdraw surface's semantics (wallet research
 * backlog, item 1 + item 3):
 *
 *  1. The wallet's Withdraw entry gates on sale proceeds. The withdraw rail
 *     moves completed sale proceeds (seller_payable → payout account); the
 *     1ZE position has no bank-withdrawal rail — the backend corridor that
 *     could one day provide one settles with a fabricated rail reference
 *     (executeReservedWithdrawal mints `${rail}_${runtimeId}`; no provider
 *     client exists), so exposing it would render a fabricated money
 *     movement. The entry is therefore offered only when the ledger-backed
 *     seller read states withdrawable proceeds, and a failed or absent read
 *     gates it too (fail-closed).
 *  2. The 1ZE sub-balance row names the movement the balance actually
 *     supports — Convert to the fiat pocket — and opens that screen. The
 *     "Withdrawable" claim beside a Withdraw action that withdraws something
 *     else is gone: every figure on the wallet maps to an executable path.
 *  3. No client-side money constant remains on the confirm step. The fee is
 *     stated by the server on the payout-request response and rendered on
 *     the receipt; a `formatFromFiat(0, …)` on a money confirmation would
 *     silently lie the day the server starts charging.
 *  4. The receipt's fee line is server truth: rendered only when the
 *     response stated a fee, passed through exactly (never a zero pin), and
 *     absent when the response omitted the statement.
 *
 * Harness: whitespace-tolerant source-slice asserts in the
 * walletLedgerTruth dialect plus the English catalogue's copy for the two
 * new wallet strings.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveWithdrawReceiveLabel } from '../components/withdraw/withdrawViewModels';

const source = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const WALLET_SCREEN = source('../screens/WalletScreen.tsx');
const ACTION_ROW = source('../components/wallet/WalletActionRow.tsx');
const SUB_BALANCE = source('../components/wallet/WalletSubBalanceSection.tsx');
const WITHDRAW_SCREEN = source('../screens/WithdrawScreen.tsx');
const CONFIRM_STEP = source('../components/withdraw/WithdrawConfirmStep.tsx');
const SUCCESS_STEP = source('../components/withdraw/WithdrawSuccessStep.tsx');
const SUBMISSION = source('../hooks/withdraw/useWithdrawSubmission.ts');

describe('the wallet withdraw entry gates on sale proceeds', () => {
  it('WalletScreen derives the gate from the ledger-backed seller read', () => {
    // The gate is the seller_payable figure the balances read states — the
    // same number the Withdraw screen itself hydrates. A client-side guess
    // or the 1ZE position would gate on money this rail cannot move.
    expect(WALLET_SCREEN).toContain('sellerBalances !== null && sellerBalances.availableGbp > 0');
    expect(WALLET_SCREEN).toContain('canWithdraw={canWithdraw}');
  });

  it('the gate fails closed on an unread seller position', () => {
    // sellerBalances stays null when the read fails (useWalletData's
    // sellerBalancesError channel) — null gates the entry; an unverifiable
    // balance is not a withdrawable one.
    expect(WALLET_SCREEN).not.toMatch(/sellerBalances\s*\?\.\s*availableGbp\s*>\s*0/);
    expect(WALLET_SCREEN).toContain('sellerBalances !== null');
  });

  it('the Withdraw button is disabled by the gate, not merely muted', () => {
    expect(ACTION_ROW).toContain('const withdrawEnabled = isWalletOperational && canWithdraw;');
    expect(ACTION_ROW).toContain('disabled={!withdrawEnabled}');
    // The old wiring gated only on the reconciliation flag.
    expect(ACTION_ROW).not.toMatch(/onWithdraw\b[\s\S]{0,220}disabled=\{!isWalletOperational\}/);
  });

  it('a gated Withdraw never announces a flow that will not open', () => {
    // The hint switches on the gate: with proceeds it promises the flow,
    // without them it names what the action needs. A disabled control that
    // still says "Opens the withdraw flow" is an untruthful affordance.
    expect(ACTION_ROW).toContain("canWithdraw\n            ? t('commerce:wallet.a11y.opensWithdrawFlow')");
    expect(ACTION_ROW).toContain("t('commerce:wallet.a11y.withdrawMovesSaleProceeds')");
  });
});

describe('the 1ZE sub-balance row names the actual path', () => {
  it('the exit row opens the Convert screen', () => {
    expect(SUB_BALANCE).toContain("navigation.navigate('WalletConvert')");
  });

  it('the row label names the convert movement, not a withdrawal', () => {
    expect(SUB_BALANCE).toContain("t('commerce:wallet.convertToFiat')");
    // The old claim is gone from the surface entirely — comments stripped,
    // since the component's history note legitimately quotes the old label.
    const withoutComments = SUB_BALANCE
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
    expect(withoutComments).not.toContain("wallet.withdrawable'");
    expect(withoutComments).not.toContain('Withdrawable');
  });

  it('the row speaks the Convert action’s icon language', () => {
    // The trade glyph is the WalletActionRow Convert button's own icon —
    // one icon family, one meaning, across the surface.
    expect(SUB_BALANCE).toContain('name="trade"');
  });

  it('the English copy names the movement and the proceeds source', () => {
    const en = JSON.parse(source('../i18n/locales/en.json'));
    const wallet = en?.commerce?.wallet ?? {};
    expect(wallet.convertToFiat).toBe('Convert to fiat');
    expect(wallet.a11y?.withdrawMovesSaleProceeds).toContain('sale proceeds');
    // The gated hint says what the action needs; it must not read as a
    // claim that the user has (or lacks) proceeds.
    expect(wallet.a11y?.withdrawMovesSaleProceeds).not.toContain('no sale proceeds');
  });
});

describe('no client-side money constant remains on the confirm step', () => {
  it('the confirm step carries no fee line at all', () => {
    // The fee is stated by the server on the response and rendered on the
    // receipt. The confirm summary makes no fee claim — not a computed
    // zero, not copy either: absence is the honest pre-submission state.
    expect(CONFIRM_STEP).not.toContain('feeLabel');
    expect(CONFIRM_STEP).not.toMatch(/label="Fee"/);
    expect(WITHDRAW_SCREEN).not.toContain('feeLabel');
  });

  it('no withdraw confirm surface formats a literal zero fee', () => {
    // The bug shape: formatFromFiat(0, 'GBP', …) — a client constant
    // asserting the fee on a money confirmation.
    for (const [name, text] of [
      ['WithdrawScreen', WITHDRAW_SCREEN],
      ['WithdrawConfirmStep', CONFIRM_STEP],
      ['WithdrawFormFooter', source('../components/withdraw/WithdrawFormFooter.tsx')],
    ] as const) {
      expect(text, `${name} formats a literal zero fee`).not.toMatch(/formatFromFiat\(\s*0\s*,/);
    }
  });
});

describe('the receipt fee is server truth', () => {
  it('the success step renders the fee only when the response stated one', () => {
    expect(SUCCESS_STEP).toContain('successData.feeGbp !== null');
    expect(SUCCESS_STEP).toContain('formatFromFiat(successData.feeGbp');
  });

  it('the submission hook passes the stated fee through exactly', () => {
    // A number guard, not a truthy check: a stated 0 must reach the
    // receipt as 0, and an absent statement must stay null.
    expect(SUBMISSION).toContain("typeof payoutResponse.fee?.amountGbp === 'number'");
    expect(SUBMISSION).toContain('feeGbp: typeof payoutResponse.fee?.amountGbp === \'number\' ? payoutResponse.fee.amountGbp : null');
  });

  it('the reconciled unknown outcome restates the persisted fee statement', () => {
    // The fee is persisted on the payout_requests row (backend migration
    // 411), so the key-lookup acknowledgement carries the statement the
    // request was charged — the reconciled receipt restates it with the
    // same number guard. A row without a statement stays null: no fee
    // line, never a guess.
    expect(SUBMISSION).toContain("typeof payoutRequest.fee?.amountGbp === 'number'");
    expect(SUBMISSION).toContain('feeGbp: typeof payoutRequest.fee?.amountGbp === \'number\' ? payoutRequest.fee.amountGbp : null');
    // The old omission (the receipt silently stated no fee on the
    // reconciled path) is gone.
    expect(SUBMISSION).not.toMatch(/feeGbp: null,\s*\/\/[\s\S]{0,200}payoutCurrency: payoutRequest\.amountCurrency/);
  });
});

describe('the confirm receive line is coupled to fee state', () => {
  it('the "You receive" line derives through resolveWithdrawReceiveLabel', () => {
    // The full-amount claim lives in exactly one derivation: with a stated
    // non-zero fee the helper renders the net, so a non-zero-fee case
    // structurally cannot render the full-amount label on the confirm step.
    expect(CONFIRM_STEP).toContain('resolveWithdrawReceiveLabel(');
    expect(CONFIRM_STEP).toContain('statedFeeGbp');
    const viewModel = source('../components/withdraw/withdrawViewModels.ts');
    expect(viewModel).toContain('export function resolveWithdrawReceiveLabel(');
  });

  it('the helper renders the net for a non-zero stated fee — never the full amount', () => {
    // Behavioural pin of the derivation the confirm step renders through.
    const format = (v: number) => `£${v.toFixed(2)}`;
    // No fee stated (today's state): the line stands at the full amount.
    expect(resolveWithdrawReceiveLabel('£100.00', 100, null, format)).toBe('£100.00');
    // A stated zero fee: the claim is true, the copy may stay.
    expect(resolveWithdrawReceiveLabel('£100.00', 100, 0, format)).toBe('£100.00');
    // A stated non-zero fee: the full-amount claim is structurally
    // impossible — the line renders the net instead.
    expect(resolveWithdrawReceiveLabel('£100.00', 100, 2.5, format)).toBe('£97.50');
  });
});