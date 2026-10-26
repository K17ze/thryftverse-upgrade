'use client';

/**
 * PoolActions — the lifecycle rail of a pool detail. What shows is
 * phase-driven and limited to what the contract exposes: members of an
 * open pool can withdraw their commitment, and the organizer of a
 * funded pool can execute the pooled buy
 * (POST /co-own/syndicates/:id/execute — live mode only; fixture pools
 * settle narratively). 'dissolved' is a backend-set status, so it is
 * never offered here.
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
  const { withdraw, execute } = usePoolLifecycle();
  const { show } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [confirmingExecute, setConfirmingExecute] = useState(false);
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

  // Withdrawal is open to every member of an open pool — the wire
  // contract draws no organizer/member distinction for it. Execution is
  // organizer-only and only once the target is covered.
  const canWithdraw = phase === 'open' && member != null;
  const canExecute =
    DATA_MODE === 'live' && phase === 'funded' && user?.id === syndicate.organizerId;

  if (!canWithdraw && !canExecute) return null;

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
    </div>
  );
}
