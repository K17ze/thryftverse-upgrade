'use client';

/**
 * Contribution composer — the join/commit surface of a pool. Amount in,
 * live share of the pooled buy out, then commit. Every non-open phase
 * degrades to a quiet notice; guests get the soft signup wall on commit.
 *
 * P1 (2026-12-14 audit): a contribution runs through the persisted-intent
 * lifecycle (lib/hooks/syndicate-queries.ts) — the idempotency key belongs
 * to the intent, so a lost response retries under the SAME key. An
 * unconfirmed outcome is a state, not a failure: the amount survives, the
 * intent is stated, and "Check result" resolves it by replay. A cold start
 * (reload, reopened tab) with a pending intent restores the amount and
 * resolves it the same way — never with a fresh key.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';
import { gbp } from '@/components/coown/format';
import { RiskDisclosureRecoverySheet } from '@/components/coown/RiskDisclosureRecoverySheet';
import { coOwnComplianceRecovery } from '@/lib/utils/coownComplianceDenials';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import type { CoOwnAsset } from '@/lib/contracts/coown';
import type { Syndicate } from '@/lib/contracts/syndicate';
import {
  isMemberCapReached,
  memberByUserId,
  remainingGbp,
  sharePctOfPool,
  syndicatePhase,
  unitsForContribution,
} from '@/lib/contracts/syndicate';
import {
  peekContributionIntent,
  useSyndicateActions,
  type ContributeIssue,
  type SyndicateContributionIntent,
} from '@/lib/hooks/syndicate-queries';
import { useWalletData } from '@/components/wallet/useWalletData';
import { useSession } from '@/lib/session/SessionProvider';

const ISSUE_COPY: Record<ContributeIssue, string> = {
  pool_closed: 'This pool is no longer accepting funds.',
  member_cap: 'This pool has reached its member cap.',
  below_min: '',
  above_max: '',
  over_remaining: '',
  insufficient_funds: '',
};

function parseAmount(raw: string): number | null {
  const n = Number(raw);
  return raw.trim() !== '' && Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

export function ContributionComposer({
  syndicate,
  asset,
}: {
  syndicate: Syndicate;
  asset: CoOwnAsset;
}) {
  const { user, isGuest } = useSession();
  const { requireAuth, wall } = useSignupWall();
  const { contribute, resolveContribution } = useSyndicateActions();
  const { data: wallet } = useWalletData();
  const { show } = useToast();
  const router = useRouter();
  // The RISK_DISCLOSURE_REQUIRED recovery — the consent mutation records
  // the server-side row that satisfies the eligibility gate.
  const [riskRecoveryOpen, setRiskRecoveryOpen] = useState(false);

  /**
   * A contribution failure that is a compliance denial carries its
   * recovery instead of being a dead-end reason — the machine CODE
   * decides, never the prose (coownComplianceDenials): the KYC family
   * routes to identity verification; the disclosure denial opens the
   * accept sheet, whose consent row satisfies the gate. Halt / exit /
   * sanctions / jurisdiction / limit denials have no in-app recovery and
   * stay text.
   */
  const showContributionFailure = (error: unknown) => {
    const parsed = parseApiError(error, 'Contribution failed — try again.');
    const recovery = coOwnComplianceRecovery(parsed.code);
    const action =
      recovery === 'verify_identity'
        ? { label: 'Verify identity', onPress: () => router.push('/verification') }
        : recovery === 'accept_risk_disclosure'
          ? { label: 'Review disclosure', onPress: () => setRiskRecoveryOpen(true) }
          : undefined;
    show(parsed.message, 'error', action);
  };
  const [raw, setRaw] = useState('');
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // P1 — an unresolved persisted intent for this pool (submitted with a
  // lost response, or found on a cold start). Drives the restored amount
  // and the confirming / check-result row.
  const [pendingIntent, setPendingIntent] = useState<SyndicateContributionIntent | null>(null);
  const [resolving, setResolving] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const actor = user
    ? { id: user.id, username: user.username, displayName: null, avatar: user.avatar }
    : null;

  /** Fold one lifecycle outcome into the composer's visible state — the
   *  single place an outcome becomes UI, so the cold start, the commit and
   *  the check-result action can never drift apart. */
  const applyOutcome = (result: Awaited<ReturnType<typeof contribute>>) => {
    if (!mounted.current) return;
    if (result.ok) {
      setPendingIntent(null);
      // A confirmed commit is the only thing that consumes the amount.
      setRaw('');
      setTouched(false);
      show(
        result.funded
          ? 'Committed — the pool is fully funded'
          : 'Contribution committed — debited from your wallet',
        'success',
      );
      return;
    }
    if ('outcome' in result) {
      if (result.outcome === 'ignored') return;
      if (result.outcome === 'unconfirmed') {
        // §37.7 unknown outcome — a state, not a failure. The intent and
        // its key persist; the row below offers the same-key resolve.
        setPendingIntent(result.intent);
        show('Your contribution couldn’t be confirmed — check the result.', 'info');
        return;
      }
      if (result.outcome === 'pending') {
        setPendingIntent(result.intent);
        setRaw(String(result.intent.amountGbp));
        show('Your last contribution is still being confirmed — check the result first.', 'info');
        return;
      }
    }
    // Definite rejection or a pool-rule verdict — the intent is dead or
    // was never ambiguous; state the reason, keep the amount for a
    // correction.
    setPendingIntent(null);
    show(
      result.issue === 'insufficient_funds'
        ? 'Not enough in your wallet to commit that amount'
        : 'Contribution not accepted — check the pool rules',
      'error',
    );
  };

  // Cold start: a persisted intent from an abandoned or killed session is
  // restored and resolved by replaying the SAME key — the server's replay
  // check answers with the stored response when the original committed,
  // so this is a lookup of the person's own intent, never a fresh one.
  useEffect(() => {
    if (DATA_MODE !== 'live' || !actor) return;
    const intent = peekContributionIntent(actor.id, syndicate.id);
    if (!intent) return;
    setPendingIntent(intent);
    setRaw(String(intent.amountGbp));
    setResolving(true);
    void resolveContribution(syndicate.id, actor)
      .then(applyOutcome)
      .catch((error: unknown) => {
        if (mounted.current) showContributionFailure(error);
      })
      .finally(() => {
        if (mounted.current) setResolving(false);
      });
    // The effect is keyed on the pool and the resolved identity; actor and
    // the action closures are stable enough for one mount-time resolve.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syndicate.id, actor?.id, DATA_MODE]);

  const checkResult = async () => {
    if (!actor || resolving || submitting) return;
    setResolving(true);
    try {
      applyOutcome(await resolveContribution(syndicate.id, actor));
    } catch (error) {
      if (mounted.current) showContributionFailure(error);
    } finally {
      if (mounted.current) setResolving(false);
    }
  };

  const phase = syndicatePhase(syndicate, asset);
  const member = user ? memberByUserId(syndicate, user.id) : undefined;
  const cappedOut = isMemberCapReached(syndicate) && !member;
  const headroom = Math.max(0, syndicate.maxContributionGbp - (member?.contributionGbp ?? 0));
  const remaining = remainingGbp(syndicate, asset);
  const amount = parseAmount(raw);

  // The funding pocket differs by mode: fixture commitments debit the
  // GBP wallet; live commitments debit the 1ZE position (converted at
  // the settlement quote server-side). The pocket's server-computed fiat
  // value scaled to spendable units is the honest local check — null
  // when unpriced, in which case the server stays the only arbiter.
  const fundsGbp = useMemo<number | null>(() => {
    if (DATA_MODE !== 'live') return wallet ? wallet.available : null;
    const ize = wallet?.ize;
    if (!ize || ize.userFiatValue == null || ize.settled <= 0) return null;
    return (ize.userFiatValue * ize.available) / ize.settled;
  }, [wallet]);

  // Live validation — the same rules the action enforces, surfaced early.
  // The funds gate is real too: commitments debit money, not a promise.
  const issue = useMemo<ContributeIssue | null>(() => {
    if (phase !== 'open') return 'pool_closed';
    if (cappedOut) return 'member_cap';
    if (amount == null) return null;
    if (amount < syndicate.minContributionGbp) return 'below_min';
    if (amount > headroom + 0.005) return 'above_max';
    if (amount > remaining + 0.005) return 'over_remaining';
    if (fundsGbp != null && amount > fundsGbp + 0.005) return 'insufficient_funds';
    return null;
  }, [phase, cappedOut, amount, syndicate.minContributionGbp, headroom, remaining, fundsGbp]);

  const issueText =
    issue === 'below_min'
      ? `Minimum contribution is ${gbp(syndicate.minContributionGbp)}`
      : issue === 'above_max'
        ? `Your total commitment can't exceed ${gbp(syndicate.maxContributionGbp)} — you can add up to ${gbp(headroom)}`
        : issue === 'over_remaining'
          ? `Only ${gbp(remaining)} left to fund`
          : issue === 'insufficient_funds'
            ? `Your wallet has ${gbp(fundsGbp ?? 0)} available`
            : issue
              ? ISSUE_COPY[issue]
              : null;

  const preview = amount != null && issue == null && amount > 0;

  const commit = async () => {
    if (amount == null || issue != null) {
      setTouched(true);
      return;
    }
    if (!requireAuth('purchase')) return;
    if (!user || !actor) return;
    if (submitting || resolving) return;
    setSubmitting(true);
    try {
      applyOutcome(await contribute(syndicate.id, amount, actor));
    } catch (error) {
      if (mounted.current) showContributionFailure(error);
    } finally {
      if (mounted.current) setSubmitting(false);
    }
  };

  if (phase === 'executed') {
    return (
      <p className="flex items-start gap-2 text-meta text-text-secondary">
        <Icon name="check" size={14} className="mt-0.5 shrink-0 text-coown-up" />
        Buy executed — {syndicate.unitsTarget} units allocated to members pro-rata.
      </p>
    );
  }
  if (phase === 'dissolved') {
    return (
      <p className="flex items-start gap-2 text-meta text-text-secondary">
        <Icon name="info" size={14} className="mt-0.5 shrink-0 text-text-muted" />
        This pool was dissolved and contributions returned.
      </p>
    );
  }
  if (phase === 'funded') {
    return (
      <p className="flex items-start gap-2 text-meta text-text-secondary">
        <Icon name="check" size={14} className="mt-0.5 shrink-0 text-antique-gold" />
        Pool fully funded — the pooled buy is queued for settlement.
      </p>
    );
  }
  if (cappedOut) {
    return (
      <p className="flex items-start gap-2 text-meta text-text-secondary">
        <Icon name="people" size={14} className="mt-0.5 shrink-0 text-text-muted" />
        Member cap reached — this pool isn&rsquo;t taking new members.
      </p>
    );
  }

  return (
    <div>
      <label htmlFor="pool-amount" className="text-label text-text-muted">
        Your contribution
      </label>
      <div className="relative mt-2">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-body text-text-muted">
          £
        </span>
        <input
          id="pool-amount"
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          onBlur={() => setTouched(true)}
          placeholder={gbp(syndicate.minContributionGbp).replace('£', '')}
          aria-invalid={touched && issue != null}
          className="h-11 w-full rounded-md border border-border bg-input pl-8 pr-3.5 text-body tnum text-input-text placeholder:text-text-muted transition-colors focus:border-text-muted"
        />
      </div>
      <p className="mt-1.5 text-meta text-text-muted">
        {gbp(syndicate.minContributionGbp)}–{gbp(syndicate.maxContributionGbp)} per member
        {member ? ` · ${gbp(headroom)} headroom left` : ''}
        {fundsGbp != null ? ` · ${gbp(fundsGbp)} in wallet` : ''}
      </p>

      {touched && issue != null && amount != null ? (
        <p className="mt-2 flex items-start gap-1.5 text-meta text-danger-text" role="alert">
          <Icon name="alert" size={14} className="mt-0.5 shrink-0" />
          {issueText}
        </p>
      ) : null}

      {preview ? (
        <p className="mt-2 text-meta text-text-secondary">
          Your share:{' '}
          <span className="font-semibold text-text-primary tnum">
            {sharePctOfPool(amount, syndicate, asset).toFixed(1)}%
          </span>
          {' · ≈'}
          <span className="tnum">{unitsForContribution(amount, asset).toFixed(2)}</span> units
          {member ? (
            <>
              {' · total '}
              <span className="tnum">{gbp(member.contributionGbp + amount)}</span>
            </>
          ) : null}
        </p>
      ) : null}

      {/* P1 — an unresolved persisted intent: the amount above is the
          restored one. While resolving, the replay of the SAME key is in
          flight; once it lands ambiguous, this row is the §37.7 "check
          result" treatment — the intent is never re-fired with a new key
          and never claimed as settled. */}
      {pendingIntent ? (
        <div className="mt-2 flex items-start justify-between gap-3 text-meta" role="status">
          <span className="text-text-secondary">
            {resolving
              ? 'Confirming your last contribution…'
              : 'Your last contribution couldn’t be confirmed. Check the result before committing again.'}
          </span>
          {!resolving ? (
            <button
              type="button"
              className="shrink-0 font-semibold text-text-primary underline underline-offset-2 disabled:opacity-50"
              disabled={submitting || resolving}
              onClick={() => void checkResult()}
            >
              Check result
            </button>
          ) : null}
        </div>
      ) : null}

      <Button
        variant="primary"
        size="md"
        fullWidth
        className="mt-4"
        disabled={amount == null || (touched && issue != null) || submitting || resolving}
        onClick={commit}
      >
        {submitting || resolving
          ? 'Confirming…'
          : isGuest ? 'Sign in to join' : member ? 'Add funds' : 'Join this pool'}
      </Button>

      {/* The RISK_DISCLOSURE_REQUIRED recovery — accepting records the
          server-side consent row that satisfies the contribution gate. */}
      <RiskDisclosureRecoverySheet
        open={riskRecoveryOpen}
        onClose={() => setRiskRecoveryOpen(false)}
        assetId={asset.id}
        surface="pool_contribution"
      />
      {wall}
    </div>
  );
}
