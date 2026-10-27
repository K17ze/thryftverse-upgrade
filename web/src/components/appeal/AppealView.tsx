'use client';

/**
 * AppealView — the /appeal surface.
 *
 * Web port of the mobile AppealScreen. With a `?decision=<id>` deep link
 * in live mode it runs the real DSA Article 20 flow: GET
 * /appeals/:decisionId renders the decision summary and POST /appeals
 * files the appeal.
 *
 * Without a decision id — and always in fixture mode — the support
 * fallback stays: the member picks the kind of decision and writes
 * grounds, live files through the unbound support-conversation intake
 * (POST /support/conversations + first message — the same channel
 * SettingsSheets and DsaReportSheet use; the order-bound ticket route
 * can't take an unbound appeal), fixture writes the simulated session
 * ticket the /support list renders.
 */

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { RadioMark } from '@/components/ui/CheckMark';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { EmptyState } from '@/components/ui/EmptyState';
import type { SupportTopicId } from '@/lib/contracts/support';
import { useSession } from '@/lib/session/SessionProvider';
import { useSupportActions, useSupportTickets } from '@/components/support/useSupportTickets';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import * as appealsService from '@/lib/api/services/appeals';
import {
  createSupportConversation,
  sendSupportConversationMessage,
} from '@/lib/api/services/support';

const LIVE = DATA_MODE === 'live';

const FIELD_CLASS =
  'w-full rounded-lg border border-border bg-input px-3.5 text-body text-input-text placeholder:text-text-muted focus:border-text-muted';

function formatDecisionDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function AppealView() {
  const searchParams = useSearchParams();
  // The decision route exists only on the live backend — outside it the
  // param degrades to the reference the support request carries.
  const rawDecision = searchParams.get('decision')?.trim() ?? '';
  const decisionId =
    LIVE && rawDecision.length >= 4 && rawDecision.length <= 120
      ? rawDecision
      : null;

  return (
    <div className="mx-auto w-full max-w-column pb-16 pt-2 md:pt-6">
      {decisionId ? (
        <DecisionAppeal decisionId={decisionId} />
      ) : (
        <TicketAppeal referenceSeed={rawDecision} />
      )}
    </div>
  );
}

// ── Decision flow — GET /appeals/:decisionId + POST /appeals ────────────

/** Decision enum → the labels the mobile screen renders. */
const DECISION_LABELS: Record<string, string> = {
  no_violation: 'No violation',
  restrict: 'Content restricted',
  escalate: 'Escalated',
  emergency_hold: 'Emergency hold',
};

function decisionLabel(code: string): string {
  const known = DECISION_LABELS[code];
  if (known) return known;
  const humanized = code.replace(/_/g, ' ').trim();
  return humanized ? humanized.charAt(0).toUpperCase() + humanized.slice(1) : code;
}

function DecisionAppeal({ decisionId }: { decisionId: string }) {
  const router = useRouter();
  const { show } = useToast();
  const { user: me, sessionLoading } = useSession();
  const decisionQuery = useQuery({
    queryKey: ['appeal-decision', decisionId],
    queryFn: ({ signal }) => appealsService.fetchAppealDecision(decisionId, signal),
    // Appeals are account-bound — a guest would only churn a 401.
    enabled: !sessionLoading && Boolean(me),
    retry: false,
    staleTime: 30_000,
  });

  const [grounds, setGrounds] = useState('');
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{ appealId: string } | null>(null);

  const decision = decisionQuery.data;
  const canSubmit =
    Boolean(decision?.withinComplaintWindow) &&
    grounds.trim().length >= 10 &&
    !submitting;

  const submit = async () => {
    setTouched(true);
    if (!canSubmit) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await appealsService.submitAppeal({
        decisionId,
        grounds: grounds.trim(),
      });
      if (!res.ok || !res.appealId) {
        throw new Error('Appeal submission was not confirmed');
      }
      setSubmitted({ appealId: res.appealId });
    } catch (error) {
      // Wire `error` fields carry the honest copy ('An appeal for this
      // decision is already under review', '…complaint window … expired',
      // 'Decision not found') — parseApiError surfaces them verbatim.
      const parsed = parseApiError(
        error,
        "Couldn't submit the appeal — try again.",
      );
      setSubmitError(parsed.message);
      show(parsed.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const header = (
    <div className="flex items-center px-2 sm:px-4">
      <IconButton
        name="back"
        aria-label="Back"
        onClick={() => router.back()}
        className="-ml-1"
      />
      <h1 className="ml-1 text-screen-title text-text-primary">
        Appeal a decision
      </h1>
    </div>
  );

  if (submitted) {
    return (
      <>
        {header}
        <div className="flex flex-col items-center px-8 pt-16 text-center">
          <Icon name="check" size={32} className="text-text-primary" />
          <h2 className="mt-4 text-section-title font-semibold text-text-primary">
            Appeal submitted
          </h2>
          <p className="tnum mt-1.5 text-body font-semibold text-text-primary">
            Appeal {submitted.appealId}
          </p>
          <p className="mt-1.5 max-w-bubble text-caption leading-relaxed text-text-muted">
            We&apos;ll review and let you know the outcome — reference this
            number in any follow-up.
          </p>
          <div className="mt-6 flex flex-col items-center gap-2">
            <Button
              variant="primary"
              size="md"
              onClick={() => router.back()}
            >
              Done
            </Button>
            <button
              type="button"
              onClick={() => router.push('/settings')}
              className="pressable flex h-11 items-center px-4 text-body text-text-muted hover:text-text-secondary"
            >
              Back to settings
            </button>
          </div>
        </div>
      </>
    );
  }

  if (sessionLoading || (me && decisionQuery.isLoading)) {
    return (
      <>
        {header}
        <div
          role="status"
          aria-label="Loading decision"
          aria-busy
          className="mt-4 px-4 sm:px-5"
        >
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="mt-8 h-40 w-full rounded-lg" />
        </div>
      </>
    );
  }

  if (!me) {
    return (
      <>
        {header}
        <div className="flex justify-center px-4 pt-16">
          <EmptyState
            icon="profile"
            title="Sign in to appeal"
            subtitle="Appeals are filed on the account the decision affects."
            actionLabel="Sign in"
            onAction={() => router.push('/auth')}
          />
        </div>
      </>
    );
  }

  if (decisionQuery.isError || !decision) {
    return (
      <>
        {header}
        <div className="flex flex-col items-center px-8 pt-16 text-center">
          <Icon name="alert" size={32} className="text-text-muted" />
          <h2 className="mt-4 text-section-title font-semibold text-text-primary">
            Couldn&apos;t load the decision
          </h2>
          <p className="mt-1.5 max-w-bubble text-caption leading-relaxed text-text-muted">
            We couldn&apos;t retrieve the decision details — check the link
            or try again.
          </p>
          <div className="mt-6 flex flex-col items-center gap-2">
            <Button
              variant="primary"
              size="md"
              onClick={() => void decisionQuery.refetch()}
            >
              Try again
            </Button>
            <button
              type="button"
              onClick={() => router.back()}
              className="pressable flex h-11 items-center px-4 text-body text-text-muted hover:text-text-secondary"
            >
              Go back
            </button>
          </div>
        </div>
      </>
    );
  }

  if (!decision.withinComplaintWindow) {
    return (
      <>
        {header}
        <div className="flex flex-col items-center px-8 pt-16 text-center">
          <Icon name="clock" size={32} className="text-text-muted" />
          <h2 className="mt-4 text-section-title font-semibold text-text-primary">
            Appeal window closed
          </h2>
          <p className="mt-1.5 max-w-bubble text-caption leading-relaxed text-text-muted">
            Decisions can be appealed within 6 months. This decision was
            communicated on {formatDecisionDate(decision.decidedAt)}.
          </p>
          <div className="mt-6">
            <Button
              variant="primary"
              size="md"
              onClick={() => router.back()}
            >
              Go back
            </Button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {header}
      <div className="mt-4">
        {/* Decision summary — the row the member is appealing, rendered
            from GET /appeals/:decisionId. */}
        <section aria-label="Decision" className="px-4 sm:px-5">
          <div className="rounded-lg border border-border bg-surface px-4 py-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-surface-alt">
                <Icon name="lock" size={18} className="text-text-primary" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-body font-semibold text-text-primary">
                  {decisionLabel(decision.decision)}
                </p>
                <p className="text-caption text-text-muted">
                  {formatDecisionDate(decision.decidedAt)}
                </p>
              </div>
            </div>
            {decision.summary ? (
              <p className="clamp-3 mt-2.5 text-caption leading-relaxed text-text-secondary">
                {decision.summary}
              </p>
            ) : null}
            {decision.durationKind === 'temporary' && decision.durationUntil ? (
              <p className="mt-2 text-meta font-medium text-text-muted">
                Until {formatDecisionDate(decision.durationUntil)}
              </p>
            ) : decision.durationKind === 'permanent' ? (
              <p className="mt-2 text-meta font-medium text-text-muted">
                Permanent
              </p>
            ) : null}
          </div>
        </section>

        {/* Grounds — the dominant input. */}
        <section aria-label="Why are you appealing" className="mt-8 px-4 sm:px-5">
          <label
            htmlFor="appeal-grounds"
            className="text-label text-text-muted"
          >
            Why do you think this decision was wrong?
          </label>
          <textarea
            id="appeal-grounds"
            value={grounds}
            onChange={(e) => setGrounds(e.target.value)}
            rows={6}
            maxLength={2000}
            placeholder="Explain why the decision should be reconsidered."
            className={`mt-1.5 min-h-30 resize-y py-3 ${FIELD_CLASS}`}
          />
          <p className="mt-1.5 text-right text-meta text-text-muted">
            <span className="tnum">{grounds.length}</span>/2000
          </p>
          {touched && grounds.trim().length < 10 ? (
            <p className="mt-1 text-caption text-danger-text">
              Give us a sentence or two — at least 10 characters.
            </p>
          ) : null}
        </section>

        <div className="mt-6 px-4 sm:px-5">
          {submitError ? (
            <p className="mb-3 text-caption text-danger-text" role="alert">
              {submitError}
            </p>
          ) : null}
          <Button
            variant="primary"
            size="lg"
            fullWidth
            disabled={!canSubmit}
            onClick={submit}
          >
            {submitting ? 'Submitting…' : 'Submit appeal'}
          </Button>
        </div>
      </div>
    </>
  );
}

// ── Support fallback — no decision id, or fixture mode ──────────────────

interface DecisionOption {
  id: string;
  label: string;
  sub: string;
  /** Support topic the appeal case is filed under. */
  topicId: SupportTopicId;
}

const DECISIONS: DecisionOption[] = [
  {
    id: 'account',
    label: 'Account restriction',
    sub: 'Your account was restricted or suspended',
    topicId: 'other',
  },
  {
    id: 'listing',
    label: 'Listing removed',
    sub: 'A listing was taken down for a policy violation',
    topicId: 'other',
  },
  {
    id: 'verification',
    label: 'Verification declined',
    sub: 'Identity or seller verification was declined',
    topicId: 'verification',
  },
  {
    id: 'payout',
    label: 'Payout or payment held',
    sub: 'A payout or payment was held for review',
    topicId: 'payments',
  },
  {
    id: 'other',
    label: 'Another decision',
    sub: 'Any other moderation decision you disagree with',
    topicId: 'other',
  },
];

function TicketAppeal({ referenceSeed }: { referenceSeed: string }) {
  const router = useRouter();
  const { show } = useToast();
  // subscribe so the ticket cache is warm before submit — createTicket
  // writes into it, and a cold cache would silently drop the case.
  const { data: tickets, isLoading } = useSupportTickets();
  const { createTicket } = useSupportActions();

  const [decisionId, setDecisionId] = useState<string | null>(null);
  const [reference, setReference] = useState(referenceSeed);
  const [grounds, setGrounds] = useState('');
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState<
    { kind: 'ticket'; id: string; ref: string } | { kind: 'conversation'; ref: string } | null
  >(null);

  const decision = DECISIONS.find((d) => d.id === decisionId) ?? null;
  const canSubmit =
    decision !== null &&
    grounds.trim().length >= 10 &&
    !sending &&
    tickets !== undefined;

  const submit = async () => {
    setTouched(true);
    if (!canSubmit || !decision) return;
    const ref = reference.trim();
    const body =
      `Appeal — ${decision.label}` +
      (ref ? `\nReference: ${ref}` : '') +
      `\n\n${grounds.trim()}`;
    setSending(true);
    try {
      if (LIVE) {
        // The order-bound ticket route can't take an unbound appeal — the
        // support-conversation channel is the live intake (same grammar
        // as SettingsSheets' problem report).
        const conversation = await createSupportConversation({
          contextKind: 'general',
        });
        await sendSupportConversationMessage(conversation.id, body);
        setSubmitted({ kind: 'conversation', ref: conversation.id });
      } else {
        const ticket = await createTicket({
          topicId: decision.topicId,
          orderRef: null,
          message: body,
        });
        setSubmitted({ kind: 'ticket', id: ticket.id, ref: ticket.ref });
      }
    } catch {
      show('Could not send the appeal — try again.', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <div className="flex items-center px-2 sm:px-4">
        <IconButton
          name="back"
          aria-label="Back"
          onClick={() => router.back()}
          className="-ml-1"
        />
        <h1 className="ml-1 text-screen-title text-text-primary">
          Appeal a decision
        </h1>
      </div>

      {submitted ? (
        /* Submitted — fixture shows the simulated case; the live intake
           answers with the conversation reference (support conversations
           aren't listed under /support, so there's no case link). */
        <div className="flex flex-col items-center px-8 pt-16 text-center">
          <Icon name="check" size={32} className="text-text-primary" />
          <h2 className="mt-4 text-section-title font-semibold text-text-primary">
            Appeal submitted
          </h2>
          <p className="tnum mt-1.5 text-body font-semibold text-text-primary">
            {submitted.kind === 'ticket' ? `Case ${submitted.ref}` : `Reference ${submitted.ref}`}
          </p>
          <p className="mt-1.5 max-w-bubble text-caption leading-relaxed text-text-muted">
            {submitted.kind === 'ticket'
              ? 'Open and queued for review — the team responds on the case in Support.'
              : 'The team will review and respond — keep the reference for any follow-up.'}
          </p>
          <div className="mt-6 flex flex-col items-center gap-2">
            {submitted.kind === 'ticket' ? (
              <Button
                variant="primary"
                size="md"
                onClick={() => router.push(`/support/${submitted.id}`)}
              >
                View case
              </Button>
            ) : (
              <Button
                variant="primary"
                size="md"
                onClick={() => router.back()}
              >
                Done
              </Button>
            )}
            <button
              type="button"
              onClick={() => router.push('/settings')}
              className="pressable flex h-11 items-center px-4 text-body text-text-muted hover:text-text-secondary"
            >
              Back to settings
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4">
          {/* Decision type — the picker mobile resolves from decisionId. */}
          <section aria-label="Decision type">
            <h2 className="px-4 pb-2 text-label text-text-muted sm:px-5">
              What are you appealing?
            </h2>
            {isLoading ? (
              <div role="status" aria-label="Loading appeal options" className="divide-y divide-border-subtle border-y border-border-subtle" aria-busy>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-14 w-full rounded-none" />
                ))}
              </div>
            ) : (
              <ul
                role="radiogroup"
                aria-label="Decision type"
                className="divide-y divide-border-subtle border-y border-border-subtle"
              >
                {DECISIONS.map((d) => {
                  const selected = decisionId === d.id;
                  return (
                    <li key={d.id}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setDecisionId(d.id)}
                        className={`pressable flex w-full items-center gap-3 px-4 py-3.5 text-left sm:px-5 ${
                          selected ? '' : 'hover:bg-row'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-body text-text-primary">{d.label}</p>
                          <p className="clamp-1 text-caption text-text-muted">{d.sub}</p>
                        </div>
                        <RadioMark checked={selected} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Grounds — the dominant input. */}
          <section aria-label="Why are you appealing" className="mt-8 px-4 sm:px-5">
            <label
              htmlFor="appeal-grounds"
              className="text-label text-text-muted"
            >
              Why are you appealing?
            </label>
            <textarea
              id="appeal-grounds"
              value={grounds}
              onChange={(e) => setGrounds(e.target.value)}
              rows={6}
              maxLength={2000}
              placeholder="Tell us what was decided and why you think it was wrong."
              className={`mt-1.5 min-h-30 resize-y py-3 ${FIELD_CLASS}`}
            />
            <p className="mt-1.5 text-right text-meta text-text-muted">
              <span className="tnum">{grounds.length}</span>/2000
            </p>
            {touched && grounds.trim().length < 10 ? (
              <p className="mt-1 text-caption text-danger-text">
                Give us a sentence or two — at least 10 characters.
              </p>
            ) : null}
          </section>

          {/* Optional reference — carried in the message body, never in
              orderRef (that field links to an order page). */}
          <section aria-label="Reference" className="mt-2 px-4 sm:px-5">
            <label
              htmlFor="appeal-reference"
              className="text-label text-text-muted"
            >
              Reference <span className="normal-case text-text-muted">(optional)</span>
            </label>
            <input
              id="appeal-reference"
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="From the decision email or notification, if you have one"
              className={`tnum mt-1.5 ${FIELD_CLASS}`}
            />
          </section>

          <div className="mt-6 px-4 sm:px-5">
            <Button
              variant="primary"
              size="lg"
              fullWidth
              disabled={!canSubmit}
              onClick={submit}
            >
              {sending ? 'Submitting…' : 'Submit appeal'}
            </Button>
            <p className="mt-3 flex items-start gap-1.5 text-caption text-text-muted">
              <Icon name="info" size={14} className="mt-px shrink-0" />
              Submitting opens a support request — you can add evidence and
              follow the review there.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
