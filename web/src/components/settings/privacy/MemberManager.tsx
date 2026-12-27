'use client';

import { useDeferredValue, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { USERS } from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import { searchUsers } from '@/lib/api/services/users';
import { useResolvedUsers } from '@/lib/hooks/home-modules';
import { useSession } from '@/lib/session/SessionProvider';

const LIVE = DATA_MODE === 'live';

export interface MemberManagerProps {
  /** 'block' | 'restrict' | 'mute' — drives labels and copy. */
  kind: 'block' | 'restrict' | 'mute';
  ids: string[];
  /** Resolves when the write landed, rejects when it did not — the caller
   *  gates its success toast on this promise (a failed write toasts its own
   *  failure from the owner, and the success line must never fire for it). */
  onAdd: (id: string) => void | Promise<void>;
  onRemove: (id: string) => void | Promise<void>;
  emptyText: string;
}

interface KindCopy {
  verb: string;
  did: string;
  undid: string;
  removeVerb: string;
  rowSub: string;
  emptyIcon: 'ban' | 'eyeOff' | 'notificationsOff';
  /** The confirmation this rung owes before it commits — the consequence
   *  copy is stated BEFORE the mutation fires (the OfferConfirmSheet rule).
   *  Absent on the rungs that are silent and reversible (mute): the mobile
   *  ladder's rule for reversible rungs, stated the same way on the profile
   *  surface. */
  confirm?: { title: string; body: string };
}

const KIND_COPY: Record<MemberManagerProps['kind'], KindCopy> = {
  block: {
    verb: 'Block',
    did: 'blocked',
    undid: 'unblocked',
    removeVerb: 'Unblock',
    rowSub: 'Can’t message you, follow you or see your listings',
    emptyIcon: 'ban',
    // The verified impact set (round 65's enforcement audit): DM creation is
    // rejected bidirectionally and their sends hit BLOCKED_BY_RECIPIENT;
    // following hits BLOCKED_BY_TARGET; the profile route 404s them
    // (existence not disclosed); the feed/search exclusions are bidirectional.
    // The same claims the mobile confirmation sheet states.
    confirm: {
      title: 'Block this member?',
      body: 'They can’t follow, message, or view your profile — and their listings leave your feed and search. You can unblock anytime.',
    },
  },
  restrict: {
    verb: 'Restrict',
    did: 'restricted',
    undid: 'unrestricted',
    removeVerb: 'Unrestrict',
    rowSub: 'Their messages go to requests — they aren’t told',
    emptyIcon: 'eyeOff',
    // The verified restrict claims (round 66's audit): the restrict route
    // moves shared DM threads to requests, DM creation always demotes a
    // restricted sender, receipts/typing are withheld, and — unlike block —
    // the profile stays visible. The copy states the profile visibility too,
    // so the rung is not mistaken for a softer block.
    confirm: {
      title: 'Restrict this member?',
      body: 'Their messages move to your requests and they won’t see read receipts or typing from you. They won’t know they’re restricted — and they can still see your profile.',
    },
  },
  mute: {
    verb: 'Mute',
    did: 'muted',
    undid: 'unmuted',
    removeVerb: 'Unmute',
    rowSub: 'Their message notifications go quiet — they aren’t told',
    emptyIcon: 'notificationsOff',
    // No confirm: mute is silent and reversible — no sheet, per the ladder
    // rule. The commit still gates its success toast on the write.
  },
};

/** The confirmation a kind owes before it commits — null for the rungs that
 *  are silent and reversible (mute). Exported so the ladder rule is
 *  unit-testable, not just rendered. */
export function confirmFor(
  kind: MemberManagerProps['kind'],
): { title: string; body: string } | null {
  return KIND_COPY[kind].confirm ?? null;
}

export function MemberManager({ kind, ids, onAdd, onRemove, emptyText }: MemberManagerProps) {
  const { show } = useToast();
  const { user } = useSession();
  const [query, setQuery] = useState('');
  const deferredQ = useDeferredValue(query.trim().toLowerCase().replace(/^@/, ''));

  // Member rows resolve through the shared user resolver — live ids
  // fetch real profiles, misses drop; fixture ids read USERS.
  const { items: resolvedMembers } = useResolvedUsers(ids);

  // Live member search — the real directory, not the fixture pool.
  const searchQuery = useQuery({
    queryKey: ['privacy-member-search', deferredQ],
    queryFn: ({ signal }) => searchUsers(deferredQ, signal),
    enabled: LIVE && deferredQ.length > 0,
    staleTime: 30_000,
  });

  const members = useMemo(() => {
    if (LIVE) return resolvedMembers;
    return ids.map((id) => USERS.find((u) => u.id === id)).filter((u) => u != null);
  }, [resolvedMembers, ids]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^@/, '');
    if (!q) return [];
    if (LIVE) {
      return (searchQuery.data ?? [])
        .filter((u) => u.id !== user?.id && !ids.includes(u.id))
        .slice(0, 4);
    }
    return USERS.filter(
      (u) => u.id !== 'me' && !ids.includes(u.id) && u.username.toLowerCase().includes(q),
    ).slice(0, 4);
  }, [query, ids, searchQuery.data, user?.id]);

  const copy = KIND_COPY[kind];
  const verb = copy.verb;
  const [pendingConfirm, setPendingConfirm] = useState<{ id: string; username: string } | null>(null);
  const [committing, setCommitting] = useState(false);

  // One commit path for all three rungs: the write fires, and the success
  // line fires only once it resolved — a failed write toasts its own failure
  // from PrivacyView, and this line must never fire for it (§11: no success
  // for an unconfirmed outcome). Block/restrict reach it through the confirm
  // sheet; mute (silent and reversible) commits straight.
  const commit = async (u: { id: string; username: string }, action: 'add' | 'remove') => {
    setPendingConfirm(null);
    setCommitting(true);
    try {
      if (action === 'add') await onAdd(u.id);
      else await onRemove(u.id);
      show(`@${u.username} ${action === 'add' ? copy.did : copy.undid}`, 'info');
    } catch {
      // PrivacyView already toasted the failure — silence here.
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div>
      <div className="px-4 pb-3 pt-3 sm:px-5">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`${verb} a member — search username`}
          aria-label={`Search members to ${verb.toLowerCase()}`}
          className="h-11 w-full rounded-md border border-border bg-input px-3.5 text-body text-input-text placeholder:text-text-muted focus:border-text-muted lg:max-w-dialog"
        />
      </div>

      {matches.length > 0 ? (
        <ul className="divide-y divide-border-subtle border-b border-border-subtle">
          {matches.map((u) => (
            <li key={u.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
              <Avatar src={u.avatar} name={u.username} size={36} />
              <span className="min-w-0 flex-1 clamp-1 text-body text-text-primary">
                @{u.username}
              </span>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  // Block/restrict owe a confirmation stating the consequence;
                  // mute commits straight (silent and reversible).
                  if (copy.confirm) {
                    setPendingConfirm({ id: u.id, username: u.username });
                    return;
                  }
                  void commit(u, 'add');
                }}
                className="pressable rounded-md px-2.5 py-1.5 text-caption font-semibold text-danger-text hover:bg-danger-subtle"
              >
                {verb}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {members.length > 0 ? (
        <ul className="divide-y divide-border-subtle">
          {members.map((u) => (
            <li key={u.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
              <Avatar src={u.avatar} name={u.username} size={36} />
              <div className="min-w-0 flex-1">
                <p className="clamp-1 text-body text-text-primary">@{u.username}</p>
                <p className="text-caption text-text-muted">{copy.rowSub}</p>
              </div>
              <button
                type="button"
                onClick={() => { void commit(u, 'remove'); }}
                className="pressable rounded-md px-2.5 py-1.5 text-caption font-semibold text-text-primary hover:bg-surface-alt"
              >
                {copy.removeVerb}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-col items-center px-5 py-8 text-center">
          <Icon name={copy.emptyIcon} size={24} className="text-text-muted" />
          <p className="mt-2.5 max-w-bubble text-body text-text-secondary">{emptyText}</p>
        </div>
      )}

      {/* The confirmation block/restrict owe before the commit — the
          OfferConfirmSheet grammar: the consequence stated BEFORE the
          mutation fires, the sheet locked while the write is in flight, and
          400 (the rung grammar's confirm width). Mute commits without a
          sheet — silent and reversible, per the ladder rule. */}
      <Sheet
        open={pendingConfirm !== null}
        onClose={committing ? () => {} : () => setPendingConfirm(null)}
        title={copy.confirm?.title}
        ariaLabel={`Confirm ${verb.toLowerCase()}`}
        maxWidth={400}
      >
        {pendingConfirm && copy.confirm ? (
          <div className="px-5 py-5">
            <p className="text-body font-medium text-text-primary">@{pendingConfirm.username}</p>
            <p className="mt-2 text-body text-text-secondary">{copy.confirm.body}</p>
            {/* Busy state is a state change a non-sighted reader needs — the
                sheet also refuses to close while the write flies. */}
            <p className="sr-only" role="status">
              {committing ? 'Working — please wait.' : ''}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <Button
                variant="quiet"
                size="md"
                onClick={() => setPendingConfirm(null)}
                disabled={committing}
                aria-label="Cancel and close"
              >
                Cancel
              </Button>
              <Button
                variant={kind === 'block' ? 'danger' : 'primary'}
                size="md"
                onClick={() => void commit(pendingConfirm, 'add')}
                disabled={committing}
                aria-busy={committing}
                aria-label={`${verb} @${pendingConfirm.username}`}
              >
                {verb}
              </Button>
            </div>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
