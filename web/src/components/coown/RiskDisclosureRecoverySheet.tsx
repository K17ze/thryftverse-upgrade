'use client';

/**
 * RiskDisclosureRecoverySheet — the RISK_DISCLOSURE_REQUIRED recovery
 * (web port of the native TradeScreen's risk-disclosure accept sheet,
 * commit eec2ad7df).
 *
 * A denial that routes somewhere that cannot fix it is worse than no
 * action at all. The consent mutation records the server-side
 * user_consents row that satisfies the eligibility gate, so accepting
 * here clears the denial on the probe re-read; the local accepted flag
 * elsewhere is only a UX cache. The document is shown before the accept
 * (title, version, full text when the document carries one) — accepting
 * a risk disclosure is a deliberate act, not a toast dismissal.
 *
 * Shared by the trade surface and the pools contribution surface: both
 * dead-ends offered by the code-keyed mapping
 * (lib/utils/coownComplianceDenials) route here.
 */

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/lib/session/SessionProvider';
import { useRiskDisclosure } from '@/lib/hooks/coown-queries';
import * as coownService from '@/lib/api/services/coown';

interface RiskDisclosureRecoverySheetProps {
  open: boolean;
  onClose: () => void;
  /** The asset the denial was raised against — recorded as consent
   *  evidence. Optional: the consent stands on its own. */
  assetId?: string;
  /** Which surface raised the recovery — the consent's evidence field. */
  surface: string;
  /** Fired after the consent row is recorded — hosts re-read whatever
   *  the denial gated (the eligibility probe, the review checkbox). */
  onAccepted?: () => void;
}

export function RiskDisclosureRecoverySheet({
  open,
  onClose,
  assetId,
  surface,
  onAccepted,
}: RiskDisclosureRecoverySheetProps) {
  const { user } = useSession();
  const { data: riskDisclosure, isLoading } = useRiskDisclosure();
  const queryClient = useQueryClient();
  const { show } = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const doc = riskDisclosure?.document ?? null;

  const accept = async () => {
    if (!user || !doc || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await coownService.acceptRiskDisclosure(user.id, doc.id, {
        ...(assetId ? { assetId } : {}),
        surface,
      });
      // The consent row is recorded — re-read everything the denial
      // gated so the recovery clears against the new decision, not the
      // denial that preceded it.
      void queryClient.invalidateQueries({
        queryKey: ['compliance', 'risk-disclosure'],
      });
      void queryClient.invalidateQueries({ queryKey: ['coown', 'eligibility'] });
      onAccepted?.();
      onClose();
      show('Risk disclosure accepted', 'success');
    } catch {
      // The consent was NOT recorded — the honest state is "not yet
      // accepted": the sheet stays open and the button retryable.
      setError("Couldn't record your acceptance — try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Co-Own risk disclosure" maxWidth={480}>
      <div className="px-5 py-4">
        {isLoading ? (
          <p className="text-body text-text-muted" role="status">
            Loading the disclosure…
          </p>
        ) : !doc ? (
          // Fail-closed: a denial naming the disclosure with no active
          // document cannot be accepted — say so rather than offering a
          // button that records nothing.
          <p className="text-body text-text-secondary">
            No active risk disclosure document is available right now.
          </p>
        ) : (
          <>
            <p className="text-body font-medium text-text-primary">
              {doc.title} <span className="tnum text-text-muted">v{doc.version}</span>
            </p>
            {doc.contentUrl ? (
              <a
                href={doc.contentUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-block text-body text-brand underline-offset-4 hover:underline"
              >
                Read the full disclosure
              </a>
            ) : (
              <p className="mt-2 text-body text-text-secondary">
                Capital at risk. Fractional ownership is not a regulated
                investment.
              </p>
            )}
            {error ? (
              <p className="mt-3 text-meta text-danger-text" role="alert">
                {error}
              </p>
            ) : null}
            <Button
              className="mt-4"
              fullWidth
              disabled={submitting}
              onClick={() => void accept()}
            >
              {submitting ? 'Accepting…' : 'I understand — accept'}
            </Button>
          </>
        )}
      </div>
    </Sheet>
  );
}