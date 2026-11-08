'use client';

/**
 * PoolActions — the lifecycle rail of a pool detail. What shows is
 * phase-driven and limited to what the contract exposes: members of an
 * open pool can withdraw their commitment, the organizer of a funded
 * pool can execute the pooled buy
 * (POST /co-own/syndicates/:id/execute — live mode only; fixture pools
 * have no order book), and the organizer of any still-open pool —
 * funded included — can dissolve it so escrowed commitments refund
 * (POST /co-own/syndicates/:id/dissolve, live mode only).
 */

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { gbp } from '@/components/coown/format';
import { DATA_MODE } from '@/lib/api/client';
import type { CoOwnAsset } from '@/lib/contracts/coown';
import type { Syndicate } from '@/lib/contracts/syndicate';
import { memberByUserId, syndicatePhase } from '@/lib/contracts/syndicate';
import { useSession } from '@/lib/session/SessionProvider';
import { usePoolLifecycle } from './poolLifecycle';

export function PoolActions({
  syndicate,
  asset,
}: {
  syndicate: Syndicate;
  asset: CoOwnAsset;
}) {
  const { user } = useSession();
  const { withdraw, execute, dissolve } = usePoolLifecycle();
  const { show } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [confirmingExecute, setConfirmingExecute] = useState(false);
  const [confirmingDissolve, setConfirmingDissolve] = useState(false);
  const [busy, setBusy] = useState(false);

  const phase = syndicatePhase(syndicate, asset);
  const member = user ? memberByUserId(syndicate, user.id) : undefined;

  const doWithdraw = async () => {
    if (!user) return;
    const r = await withdraw(syndicate, user.id);
    if (!r.ok) show(r.reason, 'error');
    else show('Commitment withdrawn', 'success');
    setConfirming(false);
  };

  const doExecute = async () => {
    setBusy(true);
    const r = await execute(syndicate);
    setBusy(false);
    if (!r.ok) show(r.reason, 'error');
    else show('Pooled buy executed — units allocated to members', 'success');
    setConfirmingExecute(false);
  };

  const doDissolve = async () => {
    setBusy(true);
    const r = await dissolve(syndicate);
    setBusy(false);
    if (!r.ok) show(r.reason, 'error');
    else show('Pool dissolved — commitments refunded', 'success');
    setConfirmingDissolve(false);
  };

  // Withdrawal is open to every member of an open pool — the wire
  // contract draws no organizer/member distinction for it. Execution is
  // organizer-only and only once the target is covered. Dissolve is the
  // organizer's recourse on any still-open pool (funded included): it
  // refunds every member's escrowed commitment — the way funds are never
  // hostage to organizer inaction (C1).
  const isOrganizer = user?.id === syndicate.organizerId;
  const canWithdraw = phase === 'open' && member != null;
  const canExecute = DATA_MODE === 'live' && phase === 'funded' && isOrganizer;
  const canDissolve = DATA_MODE === 'live' && (phase === 'open' || phase === 'funded') && isOrganizer;

  if (!canWithdraw && !canExecute && !canDissolve) return null;

  return (
    <div className="mt-3 space-y-2.5">
      {canExecute ? (
        <Button
          variant="primary"
          size="md"
          fullWidth
          onClick={() => setConfirmingExecute(true)}
        >
          Execute pooled buy
        </Button>
      ) : null}

      {canWithdraw ? (
        <Button
          variant="outline"
          size="md"
          fullWidth
          onClick={() => setConfirming(true)}
        >
          Withdraw {gbp(member!.contributionGbp)}
        </Button>
      ) : null}

      {canDissolve ? (
        <Button
          variant="outline"
          size="md"
          fullWidth
          className="border-danger-border text-danger-text hover:bg-danger-subtle"
          onClick={() => setConfirmingDissolve(true)}
        >
          Dissolve pool — refund all
        </Button>
      ) : null}

      <Sheet
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Withdraw commitment?"
        maxWidth={400}
      >
        <div className="p-5">
          <p className="flex items-start gap-2 text-body text-text-secondary">
            <Icon name="info" size={16} className="mt-0.5 shrink-0 text-text-muted" />
            Your {gbp(member?.contributionGbp ?? 0)} commitment is released and you leave the
            pool. You can rejoin while it stays open.
          </p>
          <div className="mt-5 flex gap-2">
            <Button variant="outline" fullWidth onClick={() => setConfirming(false)}>
              Keep pool
            </Button>
            <Button variant="primary" fullWidth onClick={() => void doWithdraw()}>
              Withdraw
            </Button>
          </div>
        </div>
      </Sheet>

      <Sheet
        open={confirmingExecute}
        onClose={() => (busy ? undefined : setConfirmingExecute(false))}
        title="Execute the pooled buy?"
        maxWidth={400}
      >
        <div className="p-5">
          <p className="flex items-start gap-2 text-body text-text-secondary">
            <Icon name="info" size={16} className="mt-0.5 shrink-0 text-text-muted" />
            Buys {syndicate.unitsTarget} units of {asset.title} against the primary
            allocation and allocates them to members pro-rata — this can&rsquo;t be
            undone.
          </p>
          <div className="mt-5 flex gap-2">
            <Button
              variant="outline"
              fullWidth
              disabled={busy}
              onClick={() => setConfirmingExecute(false)}
            >
              Not yet
            </Button>
            <Button variant="primary" fullWidth disabled={busy} onClick={() => void doExecute()}>
              {busy ? 'Executing…' : 'Execute buy'}
            </Button>
          </div>
        </div>
      </Sheet>

      <Sheet
        open={confirmingDissolve}
        onClose={() => (busy ? undefined : setConfirmingDissolve(false))}
        title="Dissolve this pool?"
        maxWidth={400}
      >
        <div className="p-5">
          <p className="flex items-start gap-2 text-body text-text-secondary">
            <Icon name="warning" size={16} className="mt-0.5 shrink-0 text-danger-text" />
            Every member&rsquo;s commitment is refunded to their balance and the pool
            closes. This can&rsquo;t be undone.
          </p>
          <div className="mt-5 flex gap-2">
            <Button
              variant="outline"
              fullWidth
              disabled={busy}
              onClick={() => setConfirmingDissolve(false)}
            >
              Keep pool
            </Button>
            <Button
              variant="primary"
              fullWidth
              disabled={busy}
              onClick={() => void doDissolve()}
            >
              {busy ? 'Dissolving…' : 'Dissolve pool'}
            </Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
