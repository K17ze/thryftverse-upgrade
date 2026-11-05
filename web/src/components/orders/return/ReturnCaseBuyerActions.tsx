'use client';

import { useState } from 'react';
import type { ReturnCase } from '@/lib/contracts/domain';
import type { ReturnCaseTransition } from '@/lib/data/fixtures-commerce';
import { formatPrice } from '@/lib/utils/format';
import { EvidencePhotoField, type EvidencePhoto } from '@/components/orders/EvidencePhotoField';
import { buyerMayChangeReturnEvidence, buyerMayWithdrawReturn } from './returnCaseEligibility';
import {
  ActionRow,
  FormShell,
  inputCls,
  remedyLabel,
  type FormKind,
} from './ReturnCasePrimitives';

interface Props {
  returnCase: ReturnCase;
  isSubmitting?: boolean;
  onAction: (action: ReturnCaseTransition) => void;
}

export function ReturnCaseBuyerActions({
  returnCase,
  isSubmitting = false,
  onAction,
}: Props) {
  const [form, setForm] = useState<FormKind | null>(null);
  const [reason, setReason] = useState('');
  const [evidencePhotos, setEvidencePhotos] = useState<EvidencePhoto[]>([]);
  const [withdrawReason, setWithdrawReason] = useState<'keeping_item' | 'arranged_with_seller' | 'mistake' | 'other'>('keeping_item');
  const [removeEvidenceId, setRemoveEvidenceId] = useState<string | null>(null);

  const status = returnCase.status;
  const canChangeEvidence = buyerMayChangeReturnEvidence(status);

  const openForm = (kind: FormKind, preset = '') => {
    setReason(preset);
    setForm(kind);
  };

  const submit = (action: ReturnCaseTransition) => {
    onAction(action);
    setForm(null);
  };

  return (
    <>
      {/* Additional evidence — POST /return-cases/:id/evidence is buyer-only */}
      {(status === 'requested' || status === 'evidence_review') && (
        <ActionRow
          label="Add evidence photos"
          icon="camera"
          disabled={isSubmitting}
          onPress={() => {
            setEvidencePhotos([]);
            setForm('evidence');
          }}
        />
      )}
      {buyerMayWithdrawReturn(status) ? (
        <ActionRow label="Withdraw return request" icon="closeCircle" disabled={isSubmitting} onPress={() => openForm('withdraw')} />
      ) : null}
      {(returnCase.evidence ?? []).map((evidence) => (
        <div key={evidence.id} className="flex items-center gap-3 py-2">
          <a href={evidence.mediaUrl} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-caption text-commerce-trust underline">View attachment</a>
          {canChangeEvidence ? (removeEvidenceId === evidence.id ? <span className="flex items-center gap-2 text-meta"><span>Remove this file?</span><button type="button" disabled={isSubmitting} onClick={() => { submit({ type: 'evidence_remove', evidenceId: evidence.id }); setRemoveEvidenceId(null); }}>Confirm</button><button type="button" onClick={() => setRemoveEvidenceId(null)}>Cancel</button></span> : <button type="button" className="text-caption text-danger-text underline" disabled={isSubmitting} onClick={() => setRemoveEvidenceId(evidence.id)}>Remove</button>) : null}
        </div>
      ))}
      {form === 'evidence' ? (
        <FormShell
          submitLabel="Add to case"
          submitDisabled={
            evidencePhotos.length === 0 ||
            evidencePhotos.some((p) => p.state === 'uploading' || p.state === 'failed')
          }
          isSubmitting={isSubmitting}
          onCancel={() => setForm(null)}
          onSubmit={() =>
            submit({
              type: 'evidence',
              urls: evidencePhotos
                .filter((p) => p.state === 'attached')
                .map((p) => p.uri),
            })
          }
        >
          <EvidencePhotoField
            label="Evidence"
            hint="Add photos that support your case — damage, packaging, anything the seller should see."
            items={evidencePhotos}
            onChange={setEvidencePhotos}
          />
          {evidencePhotos.some((p) => p.state === 'failed') ? (
            <p className="text-caption text-danger-text">
              A photo failed to upload — remove it before submitting.
            </p>
          ) : null}
        </FormShell>
      ) : null}

      {status === 'remedy_proposed' ? (
        <>
          <p className="tnum text-body font-medium text-text-primary">
            {remedyLabel(returnCase.proposedRemedy)}
            {returnCase.remedyAmountGbp != null ? ` · ${formatPrice(returnCase.remedyAmountGbp)}` : ''}
          </p>
          <ActionRow
            label="Accept remedy"
            icon="check"
            disabled={isSubmitting}
            onPress={() => submit({ type: 'remedy_accept' })}
          />
          <ActionRow
            label="Decline — ask Thryft to review"
            icon="shield"
            disabled={isSubmitting}
            onPress={() => openForm('remedy_reject')}
          />
        </>
      ) : null}

      {status === 'rejected' ? (
        <ActionRow
          label="Appeal this decision"
          icon="shield"
          disabled={isSubmitting}
          onPress={() => openForm('appeal')}
        />
      ) : null}

      {form === 'appeal' || form === 'remedy_reject' ? (
        <FormShell
          submitLabel={form === 'appeal' ? 'Submit appeal' : 'Decline remedy'}
          submitDisabled={!reason.trim()}
          isSubmitting={isSubmitting}
          onCancel={() => setForm(null)}
          onSubmit={() =>
            submit(
              form === 'appeal'
                ? { type: 'appeal', reason: reason.trim() }
                : { type: 'remedy_reject', reason: reason.trim() },
            )
          }
        >
          <textarea
            className={inputCls}
            rows={3}
            aria-label={form === 'appeal' ? 'Appeal reason' : 'Reason this remedy is not acceptable'}
            placeholder={form === 'appeal' ? 'Why are you appealing?' : 'Why is this remedy not acceptable?'}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={1000}
          />
        </FormShell>
      ) : null}

      {form === 'withdraw' ? (
        <FormShell submitLabel="Withdraw return" submitDisabled={withdrawReason === 'other' && !reason.trim()} isSubmitting={isSubmitting} onCancel={() => setForm(null)} onSubmit={() => submit({ type: 'withdraw', reason: withdrawReason, note: reason.trim() || undefined })}>
          <label className="block text-caption text-text-secondary" htmlFor="return-withdraw-reason">Reason</label>
          <select id="return-withdraw-reason" className={inputCls} value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value as typeof withdrawReason)}><option value="keeping_item">I decided to keep the item</option><option value="arranged_with_seller">I arranged this with the seller</option><option value="mistake">This request was a mistake</option><option value="other">Something else</option></select>
          {withdrawReason === 'other' ? <textarea className={inputCls} rows={3} aria-label="Withdrawal note" placeholder="Tell us why you are withdrawing" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} /> : null}
          <p className="text-caption text-text-muted">You can open a new request later if your return window is still active.</p>
        </FormShell>
      ) : null}
    </>
  );
}
