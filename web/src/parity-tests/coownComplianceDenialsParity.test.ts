/**
 * coownComplianceDenialsParity.test.ts — Item B.2: the compliance-denial
 * recovery (native commit eec2ad7df — coOwnComplianceDenials.ts, the
 * code-keyed recovery mapping; "a denial that routes somewhere that
 * cannot fix it is worse than no action at all"). Before this wave the
 * web's two denial surfaces were message-verbatim dead-ends: the trade
 * path's preview refusal and the pools contribution rejection toasted the
 * server's prose with no recovery action.
 *
 * Pinned here:
 *   1. The mapping is the native mapping — the KYC family routes to
 *      identity verification, RISK_DISCLOSURE_REQUIRED to the disclosure
 *      accept, everything else (sanctions, halt, jurisdiction, limits,
 *      asset lifecycle) stays text-only. Keys off the machine CODE, never
 *      the prose.
 *   2. The probe precedence: an asset-owned code present means the
 *      displayed message is the asset's — no recovery beside it.
 *   3. The wire carries the codes: the eligibility probe's reasonCodes
 *      ride through the web service (the backend emits them), and the
 *      contribution denial's code rides in the error details.
 *   4. The 403 refinement (the native's KEY DISCOVERY): a 403 carrying a
 *      trading-policy denial code is a DEFINITE rejection (the policy
 *      runs after the idempotency replay check — the key has no row),
 *      while an unlisted 403 stays ambiguous. This is what lets the
 *      recovery lead somewhere instead of stranding the user in an
 *      unresolvable "check result" loop. (The pre-existing durability
 *      suite pins the unlisted-403-ambiguous side with FORBIDDEN; this
 *      file pins the policy-code-definite side.)
 *   5. Both dead-ends consume the mapping: the trade gate's recovery
 *      control + the preview refusal's toast action; the contribution
 *      rejection's toast action.
 *
 * Recorded deviation — the pools surface's disclosure recovery opens the
 * accept sheet directly instead of routing to the pool's asset: the native
 * routes there because the native asset detail carries the accept flow;
 * the web's asset surface has no standalone accept (its only accept is the
 * trade review's checkbox, which the same denial gates). Routing web users
 * to a page that cannot fix the denial is the exact anti-pattern this
 * module exists to prevent.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

// The wallet hook in syndicate-queries' import chain reaches
// SessionProvider.tsx — same mock the contribution-durability suite uses
// (the mock keeps the session out of the graph; the lifecycle under test
// never renders one).
vi.mock('@/lib/session/SessionProvider', () => ({
  useSession: () => ({ user: null, isGuest: true }),
}));

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));
// The real http module is import-free — only the network edge is mocked,
// so ApiRequestError/parseApiError behave exactly as production does and
// the 403 code extraction under test is the real one.
vi.mock('@/lib/api/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/http')>();
  return { ...actual, fetchJson: transport.fetchJson };
});

import {
  coOwnComplianceRecovery,
  coOwnEligibilityRecovery,
} from '@/lib/utils/coownComplianceDenials';
import { fetchCoOwnEligibility } from '@/lib/api/services/coown';
import {
  readContributionIntent,
  runLiveSyndicateContribution,
} from '@/lib/hooks/syndicate-queries';
import { ApiRequestError } from '@/lib/api/http';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const NATIVE_MODULE = read('../../../frontend/src/utils/coOwnComplianceDenials.ts');
const NATIVE_ATTEMPT = read('../../../frontend/src/services/syndicateContributionAttempt.ts');
const NATIVE_PANEL = read('../../../frontend/src/components/coown/syndicate/SyndicatePoolsPanel.tsx');
const NATIVE_TRADE = read('../../../frontend/src/screens/TradeScreen.tsx');
const BACKEND_COMPLIANCE = read('../../../backend/api/src/lib/compliance.ts');
const BACKEND_POLICY = read('../../../backend/api/src/lib/coOwnEligibility.ts');
const WEB_SERVICE = read('../lib/api/services/coown.ts');
const WEB_CONTRACT = read('../lib/contracts/coown.ts');
const WEB_WORKFLOW = read('../components/coown/asset/trading/useTradeWorkflow.ts');
const WEB_COMPOSER = read('../components/coown/asset/trading/TradeFormComposer.tsx');
const WEB_POOLS = read('../components/pools/ContributionComposer.tsx');
const WEB_SHEET = read('../components/coown/RiskDisclosureRecoverySheet.tsx');
const WEB_QUERIES = read('../lib/hooks/syndicate-queries.ts');

/** The trading-policy denial vocabulary — the native's set, verbatim. */
const POLICY_CODES = [
  'JURISDICTION_RULE_MISSING',
  'JURISDICTION_BLOCKED',
  'SANCTIONS_BLOCKED',
  'SANCTIONS_REVIEW_REQUIRED',
  'TRADING_DISABLED',
  'KYC_REQUIRED',
  'KYC_LEVEL_INSUFFICIENT',
  'RISK_DISCLOSURE_REQUIRED',
  'MAX_ORDER_NOTIONAL_EXCEEDED',
  'MAX_DAILY_NOTIONAL_EXCEEDED',
  'MAX_OPEN_ORDERS_EXCEEDED',
];

describe('the mapping is the native mapping — code-keyed, never prose', () => {
  it('the KYC family routes to identity verification', () => {
    for (const code of [
      'KYC_REQUIRED',
      'KYC_LEVEL_INSUFFICIENT',
      'WALLET_CAPABILITY_KYC_REQUIRED',
    ]) {
      expect(coOwnComplianceRecovery(code)).toBe('verify_identity');
    }
  });

  it('the one disclosure code routes to the disclosure accept', () => {
    expect(coOwnComplianceRecovery('RISK_DISCLOSURE_REQUIRED')).toBe('accept_risk_disclosure');
  });

  it('everything the user cannot fix offers no recovery action', () => {
    for (const code of [
      ...POLICY_CODES.filter((c) => c !== 'KYC_REQUIRED' && c !== 'KYC_LEVEL_INSUFFICIENT' && c !== 'RISK_DISCLOSURE_REQUIRED'),
      'WALLET_CAPABILITY_OTHER',
      'ASSET_NOT_FOUND',
      'ASSET_CLOSED',
      'ASSET_NOT_LIVE',
      'ALREADY_FULL_OWNER',
      'CO_OWN_RECONCILIATION_HALT',
      'CO_OWN_EXIT_ACTIVE',
      'SOMETHING_NEW',
      '',
      null,
      undefined,
    ]) {
      expect(coOwnComplianceRecovery(code)).toBeNull();
    }
  });

  it('the probe precedence — an asset-owned code suppresses the recovery', () => {
    // Asset lifecycle codes stack ahead of the compliance decision's code;
    // the displayed message is the asset's, so no action is offered.
    expect(coOwnEligibilityRecovery(['ASSET_CLOSED', 'KYC_REQUIRED'])).toBeNull();
    expect(coOwnEligibilityRecovery(['ASSET_NOT_FOUND'])).toBeNull();
    expect(coOwnEligibilityRecovery(['ALREADY_FULL_OWNER', 'RISK_DISCLOSURE_REQUIRED'])).toBeNull();
    // Without an asset code, the first resolvable code decides.
    expect(coOwnEligibilityRecovery(['MAX_ORDER_NOTIONAL_EXCEEDED', 'KYC_REQUIRED'])).toBe('verify_identity');
    expect(coOwnEligibilityRecovery(['RISK_DISCLOSURE_REQUIRED'])).toBe('accept_risk_disclosure');
    expect(coOwnEligibilityRecovery([])).toBeNull();
    expect(coOwnEligibilityRecovery(null)).toBeNull();
  });

  it('both modules declare the same code sets', () => {
    for (const source of [NATIVE_MODULE, read('../lib/utils/coownComplianceDenials.ts')]) {
      expect(source).toMatch(/'KYC_REQUIRED'/);
      expect(source).toMatch(/'KYC_LEVEL_INSUFFICIENT'/);
      expect(source).toMatch(/'WALLET_CAPABILITY_KYC_REQUIRED'/);
      expect(source).toMatch(/'RISK_DISCLOSURE_REQUIRED'/);
      expect(source).toMatch(/'ASSET_NOT_FOUND'/);
      expect(source).toMatch(/'ASSET_CLOSED'/);
      expect(source).toMatch(/'ALREADY_FULL_OWNER'/);
    }
    // The backend's deny vocabulary owns these codes — the mapping keys
    // off codes that exist.
    for (const code of POLICY_CODES) {
      expect(BACKEND_COMPLIANCE).toMatch(new RegExp(`'${code}'`));
    }
    expect(BACKEND_POLICY).toMatch(/CO_OWN_RECONCILIATION_HALT/);
    expect(BACKEND_POLICY).toMatch(/CO_OWN_EXIT_ACTIVE/);
  });
});

describe('the wire carries the machine codes', () => {
  it('the eligibility probe carries reasonCodes through the web service', async () => {
    transport.fetchJson.mockResolvedValueOnce({
      ok: true,
      eligible: false,
      reasonCodes: ['KYC_REQUIRED'],
      message: 'Complete identity verification before trading.',
    });
    const eligibility = await fetchCoOwnEligibility('asset-1');
    expect(transport.fetchJson.mock.calls[0][0]).toBe('/co-own/eligibility/asset-1');
    expect(eligibility.reasonCodes).toEqual(['KYC_REQUIRED']);
    expect(eligibility.eligible).toBe(false);
  });

  it('a payload without the field maps to null — the recovery stays fail-closed', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true, eligible: true });
    const eligibility = await fetchCoOwnEligibility('asset-1');
    expect(eligibility.reasonCodes).toBeNull();
  });

  it('the contract and both services declare the carry-through', () => {
    expect(WEB_CONTRACT).toMatch(/reasonCodes\?: string\[\] \| null/);
    expect(WEB_SERVICE).toMatch(/reasonCodes: Array\.isArray\(payload\.reasonCodes\)/);
    // The backend emits the codes (asset lifecycle stacked ahead of the
    // compliance decision's) — shorthand property in the response.
    const route = read('../../../backend/api/src/routes/coOwn.ts');
    expect(route).toMatch(/reasonCodes,/);
  });
});

describe('the 403 refinement — policy denials are definite, unlisted stay ambiguous', () => {
  class MemStorage implements Storage {
    private values = new Map<string, string>();
    get length() { return this.values.size; }
    clear() { this.values.clear(); }
    getItem(key: string) { return this.values.get(key) ?? null; }
    key(index: number) { return [...this.values.keys()][index] ?? null; }
    removeItem(key: string) { this.values.delete(key); }
    setItem(key: string, value: string) { this.values.set(key, value); }
  }

  const actor = { id: 'u1' };
  const target = { syndicateId: 'syn-1' };

  const runWith = async (error: unknown) => {
    const storage = new MemStorage();
    let posted = 0;
    const outcome = await runLiveSyndicateContribution(
      storage,
      actor,
      target,
      { kind: 'submit', amountGbp: 120 },
      {
        submit: async () => {
          posted += 1;
          throw error;
        },
      },
    );
    return {
      outcome,
      posted,
      intent: readContributionIntent(storage, 'u1', 'syn-1'),
    };
  };

  it('a 403 with a trading-policy code is a definite rejection — the intent clears', async () => {
    for (const code of POLICY_CODES) {
      const { outcome, intent } = await runWith(
        new ApiRequestError('Denied', 403, { code, error: 'Denied' }),
      );
      expect(outcome.status, code).toBe('rejected');
      expect(intent.status, code).toBe('none');
    }
    // The WALLET_CAPABILITY_* family — the whole prefix.
    const wallet = await runWith(
      new ApiRequestError('Denied', 403, { code: 'WALLET_CAPABILITY_KYC_REQUIRED' }),
    );
    expect(wallet.outcome.status).toBe('rejected');
  });

  it('an unlisted 403 stays ambiguous — the intent persists for the same-key resolve', async () => {
    const { outcome, intent } = await runWith(
      new ApiRequestError('Forbidden', 403, { code: 'FORBIDDEN' }),
    );
    expect(outcome.status).toBe('unconfirmed');
    expect(intent.status).toBe('intent');
  });

  it('401 / 408 / 429 / 5xx / network stay ambiguous regardless of code', async () => {
    for (const status of [401, 408, 429, 500, undefined]) {
      const { outcome, intent } = await runWith(
        new ApiRequestError('Denied', status, { code: 'KYC_REQUIRED' }),
      );
      expect(outcome.status, String(status)).toBe('unconfirmed');
      expect(intent.status, String(status)).toBe('intent');
    }
  });

  it('the native fix and the web port declare the same allow-list', () => {
    expect(NATIVE_ATTEMPT).toMatch(/TRADING_POLICY_DENIAL_CODES/);
    expect(WEB_QUERIES).toMatch(/TRADING_POLICY_DENIAL_CODES/);
    for (const code of POLICY_CODES) {
      expect(WEB_QUERIES).toMatch(`'${code}'`);
    }
    // The fail-safe direction is stated in both.
    expect(WEB_QUERIES).toMatch(/UNLISTED 403 stays ambiguous/);
  });
});

describe('both dead-ends consume the mapping', () => {
  it('the trade workflow derives the recovery from the probe codes', () => {
    expect(WEB_WORKFLOW).toMatch(/coOwnEligibilityRecovery\(eligibility\.reasonCodes\)/);
    expect(WEB_WORKFLOW).toMatch(/denialRecovery/);
    // The preview refusal's toast carries the recovery, code-keyed.
    expect(WEB_WORKFLOW).toMatch(/coOwnComplianceRecovery\(code\)/);
    expect(WEB_WORKFLOW).toMatch(/Verify identity/);
    expect(WEB_WORKFLOW).toMatch(/router\.push\('\/verification'\)/);
  });

  it('the trade gate renders ONE recovery control, keyed off the code', () => {
    expect(WEB_COMPOSER).toMatch(/denialRecovery === 'verify_identity'/);
    expect(WEB_COMPOSER).toMatch(/denialRecovery === 'accept_risk_disclosure'/);
    expect(WEB_COMPOSER).toMatch(/href="\/verification"/);
    expect(WEB_COMPOSER).toMatch(/Review the risk disclosure/);
  });

  it('the pools rejection toast carries the recovery, code-keyed', () => {
    expect(WEB_POOLS).toMatch(/coOwnComplianceRecovery\(parsed\.code\)/);
    expect(WEB_POOLS).toMatch(/Verify identity/);
    expect(WEB_POOLS).toMatch(/Review disclosure/);
    expect(WEB_POOLS).toMatch(/<RiskDisclosureRecoverySheet/);
  });

  it('the accept sheet records the consent and re-reads what the denial gated', () => {
    expect(WEB_SHEET).toMatch(/acceptRiskDisclosure/);
    expect(WEB_SHEET).toMatch(/\['compliance', 'risk-disclosure'\]/);
    expect(WEB_SHEET).toMatch(/\['coown', 'eligibility'\]/);
    // Fail-closed: no active document means no accept button.
    expect(WEB_SHEET).toMatch(/No active risk disclosure document/);
  });

  it('the native surfaces this mirrors carry the same recoveries', () => {
    // TradeScreen: the two recovery actions keyed off the probe codes.
    expect(NATIVE_TRADE).toMatch(/denialRecovery === 'verify_identity'/);
    expect(NATIVE_TRADE).toMatch(/denialRecovery === 'accept_risk_disclosure'/);
    // The pools panel: the toast action, code-keyed.
    expect(NATIVE_PANEL).toMatch(/coOwnComplianceRecovery\(denial\.code\)/);
    expect(NATIVE_PANEL).toMatch(/onVerifyIdentity/);
  });
});