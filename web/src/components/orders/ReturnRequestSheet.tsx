'use client';

/**
 * ReturnRequestSheet — structured return-request form. Reason categories
 * mirror the mobile refund-request surface; amount validates against the
 * paid total through the shared refundAmount helpers (the server enforces
 * the same bound). Reason-specific evidence guidance + photo attach match
 * the mobile OrderSupportScreen evidence model. Submit creates a
 * ReturnCase with the attached evidence URLs.
 */

import { useMemo, useRef, useState } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { Icon } from '@/components/ui/Icon';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { RETURN_REASONS } from '@/lib/data/fixtures-commerce';
import { formatPrice } from '@/lib/utils/format';
import { parseApiError } from '@/lib/api/http';
import {
  EvidencePhotoField,
  type EvidencePhoto,
} from './EvidencePhotoField';
import {
  refundAmountErrorMessage,
  validateRequestedRefundAmount,
} from './refundAmount';

/**
 * Reason → evidence guidance. Photos matter for every fault-based return;
 * 'Other reason' keeps the field optional rather than demanding evidence
 * for a change-of-mind-adjacent request.
 */
const RETURN_EVIDENCE: Record<string, { needsPhotos: boolean; hint: string }> = {
  not_as_described: { needsPhotos: true, hint: 'Attach photos showing how the item differs from the listing.' },
  damaged: { needsPhotos: true, hint: 'Attach photos of the damage and the original packaging.' },
  wrong_item: { needsPhotos: true, hint: 'Attach a photo of the item you received.' },
  authenticity: { needsPhotos: true, hint: 'Attach photos of labels, stitching or serial marks.' },
  missing_contents: { needsPhotos: true, hint: 'Attach photos of the parcel and what arrived.' },
  changed_mind: { needsPhotos: false, hint: 'Photos are optional for this reason.' },
};

interface Props {
  open: boolean;
  orderTotalGbp: number;
  itemTitle?: string;
  onSubmit: (input: {
    reasonId: string;
    reasonLabel: string;
    note: string;
    amountGbp: number | null;
    evidenceMediaUrls: string[];
  }) => Promise<void>;
  hasPending: () => boolean;
  onResume: () => Promise<void>;
  onClose: () => void;
}

export function ReturnRequestSheet({ open, orderTotalGbp, itemTitle, onSubmit, hasPending, onResume, onClose }: Props) {
  const [reasonId, setReasonId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [amountText, setAmountText] = useState('');
  const [partial, setPartial] = useState(false);
  const [evidence, setEvidence] = useState<EvidencePhoto[]>([]);
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const pending = open && hasPending();

  const amountResult = useMemo(
    () => validateRequestedRefundAmount(amountText, orderTotalGbp),
    [amountText, orderTotalGbp],
  );
  const amountError =
    partial && (touched || amountText.trim())
      ? amountResult.error
          ? refundAmountErrorMessage(amountResult.error, orderTotalGbp, formatPrice)
          : null
      : null;

  const uploading = evidence.some((e) => e.state === 'uploading');
  const canSubmit =
    reasonId != null &&
    !uploading &&
    (!partial || amountResult.error == null);

  const evidenceConfig = reasonId ? RETURN_EVIDENCE[reasonId] : null;
  const showEvidence = !!reasonId;

  const reset = () => {
    for (const item of evidence) {
      if (item.uri.startsWith('blob:')) URL.revokeObjectURL(item.uri);
    }
    setReasonId(null);
    setNote('');
    setAmountText('');
    setPartial(false);
    setEvidence([]);
    setTouched(false);
  };

  const handleClose = () => {
    if (submittingRef.current) return;
    reset();
    setError(null);
    onClose();
  };

  const send = async (submit: () => Promise<void>) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await submit();
      reset();
    } catch (failure) {
      setError(parseApiError(failure, 'The return request could not be confirmed.').message);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSubmit = () => {
    if (reasonId == null || !canSubmit) return;
    const reason = RETURN_REASONS.find((r) => r.id === reasonId);
    void send(() => onSubmit({
      reasonId,
      reasonLabel: reason?.label ?? 'Return requested',
      note: note.trim(),
      amountGbp: partial ? amountResult.amountGbp : null,
      evidenceMediaUrls: evidence
        .filter((e) => e.state === 'attached')
        .map((e) => e.uri),
    }));
  };

  return (
    <Sheet open={open} onClose={handleClose} title="Request a return" maxWidth={480}>
      {pending ? (
        <div className="px-5 pb-6" aria-busy={submitting}>
          <h3 className="flex items-center gap-2 text-body font-semibold text-text-primary">
            <Icon name="clock" size={16} className="shrink-0 text-warning-text" aria-hidden />
            Return awaiting confirmation
          </h3>
          <p role={error ? 'alert' : 'status'} className="mt-1.5 text-body text-text-secondary">
            {error ?? 'Retry the original request to recover its result. It can only open one return.'}
          </p>
          <Button variant="primary" size="md" fullWidth className="mt-4" disabled={submitting} onClick={() => void send(onResume)}>
            {submitting ? 'Confirming…' : 'Retry original request'}
          </Button>
        </div>
      ) : (
      <fieldset disabled={submitting} aria-busy={submitting} className="min-w-0 px-5 pb-6">
        {itemTitle ? (
          <p className="mb-3 text-body text-text-secondary">
            {itemTitle} — tell the seller what happened.
          </p>
        ) : null}

        <ul className="flex flex-col">
          {RETURN_REASONS.map((reason) => {
            const selected = reasonId === reason.id;
            return (
              <li key={reason.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setReasonId(reason.id)}
                  className="pressable flex min-h-11 w-full items-center gap-3 border-b border-border-subtle py-3 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-medium text-text-primary">
                      {reason.label}
                    </span>
                    <span className="mt-0.5 block text-caption text-text-muted">
                      {reason.description}
                    </span>
                  </span>
                  <Icon
                    name={selected ? 'check' : 'forward'}
                    size={16}
                    className={selected ? 'text-text-primary' : 'text-text-muted'}
                  />
                </button>
              </li>
            );
          })}
        </ul>

        {/* Refund scope — full by default, partial with a validated amount.
            Switching to partial prefills the paid total once (the mobile
            return topic does the same) without clobbering typed edits. */}
        <div className="mt-4 flex gap-2">
          {[
            { key: 'full', label: 'Full refund' },
            { key: 'partial', label: 'Partial refund' },
          ].map((opt) => {
            const selected = (opt.key === 'partial') === partial;
            return (
              <Chip
                key={opt.key}
                selected={selected}
                onClick={() => {
                  const next = opt.key === 'partial';
                  setPartial(next);
                  if (next && !amountText.trim()) {
                    setAmountText(orderTotalGbp.toFixed(2));
                  }
                }}
              >
                {opt.label}
              </Chip>
            );
          })}
        </div>

        {partial ? (
          <>
            <input
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              onBlur={() => setTouched(true)}
              inputMode="decimal"
              aria-label={`Refund amount in pounds, maximum ${formatPrice(orderTotalGbp)}`}
              aria-invalid={amountError != null}
              placeholder={`Refund amount (max ${formatPrice(orderTotalGbp)})`}
              className="tnum mt-3 w-full rounded-md border border-border bg-input px-3 py-2 text-body text-input-text placeholder:text-text-muted focus:border-text-muted"
            />
            {amountError ? (
              <p role="alert" className="tnum mt-1 text-caption text-danger-text">{amountError}</p>
            ) : null}
          </>
        ) : null}

        {/* Reason-specific evidence — only rendered once a reason is
            picked, per the report's no-photo-theatre rule. */}
        {showEvidence && evidenceConfig ? (
          <EvidencePhotoField
            label={evidenceConfig.needsPhotos ? 'Evidence' : 'Evidence (optional)'}
            hint={evidenceConfig.hint}
            items={evidence}
            onChange={setEvidence}
          />
        ) : null}

        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={1000}
          aria-label="Return details for the seller"
          placeholder="Tell the seller what happened (optional)"
          className="mt-3 w-full rounded-md border border-border bg-input px-3 py-2 text-body text-input-text placeholder:text-text-muted focus:border-text-muted"
        />

        <Button
          variant="primary"
          size="md"
          fullWidth
          className="mt-4"
          disabled={!canSubmit}
          onClick={handleSubmit}
        >
          {submitting ? 'Submitting…' : uploading ? 'Uploading…' : 'Submit return request'}
        </Button>
        {error ? <p role="alert" className="mt-3 text-caption text-danger-text">{error}</p> : null}
        <p className="mt-3 text-caption text-text-muted">
          The seller responds first. If they don&apos;t, you can ask Thryft to step in.
        </p>
      </fieldset>
      )}
    </Sheet>
  );
}
