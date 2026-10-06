'use client';

/**
 * OrderVerificationReport — the dual-visible QC report (O3 VerificationRecord).
 *
 * Both parties load the same payload from GET /orders/:id/verification and
 * see the same artefact; only the action affordances differ (the buyer gets
 * the decision buttons, the seller sees the window honestly).
 *
 * Honesty contract (spec §4):
 *  - Three verdict treatments — matches / differs_acceptable /
 *    differs_drastically are visually distinct through tone + copy alone
 *    (hairlines and typography, no badge chrome).
 *  - The itemised checklist renders real rows — 'unchecked' is a visible
 *    state ("Not yet checked"), never hidden, never a fake progress bar.
 *  - A 'requested' record has no seeded check rows yet, so the published
 *    standard catalogue renders in its place — explicitly unchecked.
 *  - Method disclosure is mandatory: remote checks never imply the item
 *    was physically inspected (there is no hub).
 *  - SLA breach is stated plainly; silence inside the buyer window is
 *    auto-refund, never auto-accept.
 */

import { useEffect, useState } from 'react';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import { Button } from '@/components/ui/Button';
import { AppImage } from '@/components/ui/AppImage';
import { formatDate } from '@/lib/utils/format';
import { getApiBaseUrl } from '@/lib/api/http';
import {
  VERIFICATION_CHECK_CATALOGUE,
  type OrderVerificationCheck,
  type OrderVerificationRecord,
  type VerificationCheckState,
} from '@/lib/contracts/verification';

type Tone = 'muted' | 'info' | 'success' | 'warning' | 'danger';

const TONE_TEXT: Record<Tone, string> = {
  muted: 'text-text-muted',
  info: 'text-commerce-trust',
  success: 'text-success-text',
  warning: 'text-warning-text',
  danger: 'text-danger-text',
};

const CHECK_STATE_META: Record<
  VerificationCheckState,
  { icon: AppIconName; tone: Tone; caption: string }
> = {
  pass: { icon: 'check', tone: 'success', caption: 'Passed' },
  fail: { icon: 'close', tone: 'danger', caption: 'Failed' },
  not_applicable: { icon: 'remove', tone: 'muted', caption: 'Not applicable' },
  unchecked: { icon: 'clock', tone: 'muted', caption: 'Not yet checked' },
};

/** What was actually examined — disclosed wherever a verdict is shown.
 *  The honest sentence comes from `method`; the server's short label is a
 *  fallback for methods this client doesn't know yet. Remote paths always
 *  say the item itself was not physically inspected — there is no hub. */
function methodDisclosure(record: OrderVerificationRecord): string | null {
  switch (record.method) {
    case 'ai_photo_triage':
      return 'Automated photo triage — a preliminary screen of the listing photos and details, not a physical inspection.';
    case 'remote_expert':
      return 'Remote expert review — a reviewer examined the listing photos and details; the item itself was not physically inspected.';
    case 'lab':
      return 'Laboratory analysis.';
    default:
      return (
        record.methodLabel ??
        (record.path === 'remote_check'
          ? 'Checked from the listing photos and details — the item was not physically inspected.'
          : null)
      );
  }
}

interface Headline {
  label: string;
  detail: string | null;
  tone: Tone;
  icon: AppIconName;
}

function headlineFor(record: OrderVerificationRecord): Headline {
  switch (record.status) {
    case 'requested':
      return {
        label: 'Verification requested',
        detail: 'The check is being set up — each item below gets checked before the seller can dispatch.',
        tone: 'muted',
        icon: 'shield',
      };
    case 'in_triage':
      return {
        label: 'Verification in progress',
        detail: 'Checking the item photos and details.',
        tone: 'info',
        icon: 'shield',
      };
    case 'in_review':
      return {
        label: 'Verification in progress',
        detail: 'A reviewer is checking this item.',
        tone: 'info',
        icon: 'shield',
      };
    case 'verdict_recorded':
      switch (record.verdict) {
        case 'matches':
          return {
            label: 'Checked — matches the listing',
            detail: record.verdictNotes,
            tone: 'success',
            icon: 'shieldCheck',
          };
        case 'differs_acceptable':
          return {
            label: 'Checked — differs from the listing in a way we consider acceptable',
            detail: record.verdictNotes ?? 'Details below.',
            tone: 'warning',
            icon: 'warning',
          };
        case 'differs_drastically':
          return {
            label: 'Checked — differs drastically from the listing',
            detail: record.verdictNotes ?? 'Details below.',
            tone: 'danger',
            icon: 'alert',
          };
        default:
          return {
            label: 'Verdict recorded',
            detail: record.verdictNotes,
            tone: 'info',
            icon: 'shieldCheck',
          };
      }
    case 'verified':
      return {
        label: 'Verified',
        detail:
          record.buyerDecision === 'accepted' && record.verdict !== 'matches'
            ? 'Accepted with the noted differences — that stays on this order record.'
            : (record.verdictNotes ?? null),
        tone: 'success',
        icon: 'shieldCheck',
      };
    case 'rejected':
      return {
        label: 'Verification failed',
        detail:
          record.buyerDecision === 'auto_refund'
            ? 'The decision window closed without a response — a full refund was issued automatically.'
            : 'This order moves to a full refund — the item is not dispatched.',
        tone: 'danger',
        icon: 'alert',
      };
    case 'cancelled':
      return {
        label: 'Verification cancelled',
        detail: 'The order was cancelled or refunded before the check completed.',
        tone: 'muted',
        icon: 'closeCircle',
      };
  }
}

const IN_FLIGHT_STATUSES = new Set(['requested', 'in_triage', 'in_review']);

/** Ticking readout of the buyer decision window — server deadline only. */
function DecisionCountdown({ dueAt }: { dueAt: string }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const ms = new Date(dueAt).getTime() - nowMs;
  if (!Number.isFinite(ms)) return null;
  if (ms <= 0) {
    return (
      <p className="text-caption text-text-muted">
        The decision window has closed — a full refund is issued automatically.
      </p>
    );
  }
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const label = hours >= 1 ? `${hours}h ${minutes}m` : `${minutes}m`;
  return (
    <p className="text-caption text-text-secondary">
      <span className="tnum font-semibold text-text-primary">{label}</span> left to
      respond — silence means a full refund, not acceptance.
    </p>
  );
}

function CheckRow({ check }: { check: OrderVerificationCheck }) {
  const meta = CHECK_STATE_META[check.state] ?? CHECK_STATE_META.unchecked;
  return (
    <li className="flex items-start gap-3 py-2.5">
      <Icon
        name={meta.icon}
        size={16}
        className={`mt-0.5 shrink-0 ${TONE_TEXT[meta.tone]}`}
      />
      <div className="min-w-0 flex-1">
        <p className="text-body text-text-primary">{check.label}</p>
        <p className={`mt-0.5 text-caption ${TONE_TEXT[meta.tone]}`}>
          {meta.caption}
        </p>
        {check.note ? (
          <p className="mt-1 text-caption text-text-secondary">{check.note}</p>
        ) : null}
        {check.evidenceMedia.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {check.evidenceMedia.map((m) => (
              <a
                key={m.id}
                href={m.url}
                target="_blank"
                rel="noreferrer"
                aria-label="Open the check evidence photo"
                className="block h-11 w-11 overflow-hidden rounded-md border border-border-subtle"
              >
                <AppImage
                  src={m.url}
                  alt=""
                  className="h-full w-full"
                  fallbackIcon="image"
                />
              </a>
            ))}
          </div>
        ) : null}
      </div>
    </li>
  );
}

interface Props {
  verification: OrderVerificationRecord;
  /** Same component for both parties — the flag only swaps the decision
   *  affordance (buyer acts) for a waiting line (seller watches). */
  isBuyer: boolean;
  busy?: boolean;
  onAccept?: () => void;
  onRequestRefund?: () => void;
}

export function OrderVerificationReport({
  verification,
  isBuyer,
  busy = false,
  onAccept,
  onRequestRefund,
}: Props) {
  const record = verification;
  const headline = headlineFor(record);
  const method = methodDisclosure(record);
  const inFlight = IN_FLIGHT_STATUSES.has(record.status);
  const differs =
    record.verdict === 'differs_acceptable' ||
    record.verdict === 'differs_drastically';
  const decisionOpen =
    record.status === 'verdict_recorded' &&
    differs &&
    record.buyerDecision == null;
  const decisionResolved = record.buyerDecision != null;

  // Real seeded rows always win; a 'requested' record renders the published
  // standard catalogue as explicit "not yet checked" rows — the check set is
  // real and public, the progress is honestly zero.
  const checks: OrderVerificationCheck[] =
    record.checks.length > 0
      ? record.checks
      : inFlight && record.path === 'remote_check'
        ? VERIFICATION_CHECK_CATALOGUE.map((c) => ({
            checkCode: c.checkCode,
            label: c.label,
            required: c.required,
            state: 'unchecked' as const,
            note: null,
            evidenceMedia: [],
          }))
        : [];
  const hasChecks = checks.length > 0;

  return (
    <div>
      <h2 className="text-body-emphasis font-semibold text-text-primary">
        Verification
      </h2>

      {/* Verdict / status line — three honest verdict treatments. */}
      <div className="mt-2 flex items-start gap-3">
        <Icon
          name={headline.icon}
          size={22}
          className={`mt-0.5 shrink-0 ${TONE_TEXT[headline.tone]}`}
        />
        <div className="min-w-0 flex-1">
          <p className="text-body-emphasis font-medium text-text-primary">
            {headline.label}
          </p>
          {headline.detail ? (
            <p className="mt-0.5 text-caption text-text-secondary">
              {headline.detail}
            </p>
          ) : null}
          {method ? (
            <p className="mt-1 text-caption text-text-muted">{method}</p>
          ) : null}
          {record.path === 'pre_verified' ? (
            <p className="mt-1 text-caption text-text-muted">
              Verified before this sale — no new inspection was run for this order.
            </p>
          ) : null}
        </div>
      </div>

      {/* Itemised checklist — partial progress stays visible. */}
      {hasChecks ? (
        <ul className="mt-3 divide-y divide-border-subtle border-t border-border-subtle">
          {checks.map((check) => (
            <CheckRow key={check.checkCode} check={check} />
          ))}
        </ul>
      ) : null}

      {/* SLA line — honest breach copy, no fake precision. */}
      {inFlight && record.slaBreachedAt ? (
        <p className="mt-3 flex items-start gap-1.5 text-caption text-warning-text">
          <Icon name="alert" size={14} className="mt-px shrink-0" />
          This check is taking longer than promised — we’re on it.
        </p>
      ) : inFlight && record.slaDueAt ? (
        <p className="mt-3 flex items-center gap-1.5 text-caption text-text-muted">
          <Icon name="clock" size={14} className="shrink-0" />
          Check due by {formatDate(record.slaDueAt)}.
        </p>
      ) : null}

      {/* Buyer decision window — differs_* verdicts only. */}
      {decisionOpen ? (
        <div className="mt-3 border-t border-border-subtle pt-3">
          {record.buyerDecisionDueAt ? (
            <DecisionCountdown dueAt={record.buyerDecisionDueAt} />
          ) : null}
          {isBuyer ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={onAccept}
              >
                Accept this item
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={onRequestRefund}
              >
                Full refund
              </Button>
            </div>
          ) : (
            <p className="mt-1 text-caption text-text-secondary">
              Waiting on the buyer’s decision
              {record.buyerDecisionDueAt
                ? ` — they have until ${formatDate(record.buyerDecisionDueAt)}`
                : ''}
              .
            </p>
          )}
        </div>
      ) : null}

      {/* Resolved decision + terminal facts. */}
      {decisionResolved ? (
        <p className="mt-3 text-caption text-text-secondary">
          {record.buyerDecision === 'accepted'
            ? isBuyer
              ? 'You accepted this item — the seller can dispatch.'
              : 'The buyer accepted the noted differences — you can dispatch.'
            : record.buyerDecision === 'auto_refund'
              ? 'The decision window closed without a response — a full refund was issued.'
              : 'A full refund was requested — buyer protection is processing it.'}
        </p>
      ) : null}

      {record.status === 'verified' && record.certificateId ? (
        <p className="mt-3 text-caption text-text-secondary">
          Certificate{' '}
          <a
            href={`${getApiBaseUrl()}/authentication/certificates/${encodeURIComponent(record.certificateId)}`}
            target="_blank"
            rel="noreferrer"
            className="tnum font-medium text-commerce-trust underline underline-offset-2"
          >
            {record.certificateId}
          </a>
        </p>
      ) : null}

      {record.authenticityResult ? (
        <p className="mt-2 text-caption text-text-muted">
          Authenticity:{' '}
          {record.authenticityResult === 'authentic'
            ? 'confirmed'
            : record.authenticityResult === 'counterfeit'
              ? 'not confirmed'
              : 'inconclusive'}
          .
        </p>
      ) : null}
    </div>
  );
}
