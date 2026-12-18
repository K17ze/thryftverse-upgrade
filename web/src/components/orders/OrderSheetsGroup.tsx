'use client';

/**
 * OrderSheetsGroup — renders the interactive sheets and modals for order actions:
 * overflow actions, issue reporting, return requests, dispatch tracking,
 * buyer protection claims, and irreversible confirmation dialogues.
 */

import type { CommerceOrder } from '@/lib/contracts/domain';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/Toast';
import { useSupportActions } from '@/components/support/useSupportTickets';
import type { OrderActionItem } from './OrderActionsSheet';
import { OrderActionsSheet } from './OrderActionsSheet';
import { IssueReportSheet, type IssueCategory } from './IssueReportSheet';
import { ReturnRequestSheet } from './ReturnRequestSheet';
import { DispatchSheet } from './DispatchSheet';
import { BuyerProtectionSheet, type ProtectionCoverage } from './BuyerProtectionSheet';
import { ConfirmSheet, type ConfirmSheetState } from './ConfirmSheet';
import type { OrderRole } from './orderCapabilities';
import type { useOrderActions } from '@/lib/hooks/queries';
import type { OrderMutationOutcomeContract } from './useOrderDetailActions';
import { DATA_MODE } from '@/lib/api/client';
import { existingOrderWriteId } from '@/lib/api/orderWriteAttempt';
import * as commerceService from '@/lib/api/services/commerce';

interface OrderSheetsGroupProps {
  order: CommerceOrder;
  role: OrderRole;
  actionsOpen: boolean;
  setActionsOpen: (open: boolean) => void;
  sheetActions: OrderActionItem[];
  issueOpen: boolean;
  setIssueOpen: (open: boolean) => void;
  contextualIssues: IssueCategory[];
  onSelectIssue: (category: IssueCategory, note: string, evidenceUris: string[]) => Promise<string>;
  returnOpen: boolean;
  setReturnOpen: (open: boolean) => void;
  itemTitle?: string;
  dispatchOpen: boolean;
  setDispatchOpen: (open: boolean) => void;
  serviceName?: string | null;
  protectionOpen: boolean;
  setProtectionOpen: (open: boolean) => void;
  protectionCoverage: ProtectionCoverage | null;
  isProtectionLoading: boolean;
  isProtectionError: boolean;
  isBuyer: boolean;
  claimBusy: boolean;
  onFileClaim: (input: { reason: string; description: string }) => void;
  confirmSheet: ConfirmSheetState | null;
  setConfirmSheet: (sheet: ConfirmSheetState | null) => void;
  busy: boolean;
  actions: ReturnType<typeof useOrderActions>;
  run: (fn: () => Promise<unknown>, toast?: string, outcome?: OrderMutationOutcomeContract) => void;
}

export function OrderSheetsGroup({
  order,
  role,
  actionsOpen,
  setActionsOpen,
  sheetActions,
  issueOpen,
  setIssueOpen,
  contextualIssues,
  onSelectIssue,
  returnOpen,
  setReturnOpen,
  itemTitle,
  dispatchOpen,
  setDispatchOpen,
  serviceName,
  protectionOpen,
  setProtectionOpen,
  protectionCoverage,
  isProtectionLoading,
  isProtectionError,
  isBuyer,
  claimBusy,
  onFileClaim,
  confirmSheet,
  setConfirmSheet,
  busy,
  actions,
  run,
}: OrderSheetsGroupProps) {
  const router = useRouter();
  const { show } = useToast();
  const { hasPendingTicket, resumeTicket } = useSupportActions();
  const openReturn = async (submit: () => Promise<{ returnCaseId: string } | null>) => {
    let returnCaseId: string | null;
    try {
      returnCaseId = (await submit())?.returnCaseId ?? null;
    } catch (error) {
      returnCaseId = existingOrderWriteId('return', error);
      if (!returnCaseId) throw error;
      show('An open return already exists for this order.', 'info');
    }
    setReturnOpen(false);
    if (returnCaseId) router.push(`/returns/${encodeURIComponent(returnCaseId)}`);
    else show('Return requested', 'success');
  };
  const openIssue = async (submit: () => Promise<string>) => {
    let ticketId: string | null;
    try {
      ticketId = await submit();
    } catch (error) {
      ticketId = existingOrderWriteId('ticket', error);
      if (!ticketId) throw error;
      show('An open request already exists for this order.', 'info');
    }
    setIssueOpen(false);
    router.push(`/support/${encodeURIComponent(ticketId)}`);
  };
  return (
    <>
      <OrderActionsSheet
        open={actionsOpen}
        orderStatus={order.status}
        role={role}
        orderId={order.id}
        actions={sheetActions}
        onClose={() => setActionsOpen(false)}
      />

      <IssueReportSheet
        open={issueOpen}
        contextualIssues={contextualIssues}
        onSelect={(category, note, evidence) => openIssue(() => onSelectIssue(category, note, evidence))}
        hasPending={() => hasPendingTicket(order.id)}
        onResume={() => openIssue(async () => (await resumeTicket(order.id)).id)}
        onClose={() => setIssueOpen(false)}
      />

      <ReturnRequestSheet
        open={returnOpen}
        orderTotalGbp={order.totalPrice}
        itemTitle={itemTitle}
        onSubmit={(input) => openReturn(() => actions.requestReturn(input))}
        hasPending={actions.hasPendingReturn}
        onResume={() => openReturn(actions.resumeReturn)}
        onClose={() => setReturnOpen(false)}
      />

      <DispatchSheet
        open={dispatchOpen}
        defaultCarrier={serviceName}
        busy={busy}
        onSubmit={({ trackingNumber, carrier }) => {
          setDispatchOpen(false);
          run(
            () =>
              DATA_MODE === 'live'
                ? commerceService.shipOrder(order.id, {
                    trackingNumber,
                    shippingProvider: carrier,
                  })
                : actions.markDispatched(trackingNumber),
            'Marked as dispatched — the buyer has been notified.',
          );
        }}
        onAssertHandoff={(input) => {
          setDispatchOpen(false);
          run(
            () =>
              actions.assertHandoff({
                trackingNumber: input.trackingNumber,
                shippingProvider: input.carrier,
              }),
            'Handoff recorded — tracking updates when the carrier scans.',
          );
        }}
        onClose={() => setDispatchOpen(false)}
      />

      <BuyerProtectionSheet
        open={protectionOpen}
        coverage={protectionCoverage}
        loading={isProtectionLoading}
        error={isProtectionError}
        canClaim={isBuyer}
        claimBusy={claimBusy}
        onSubmitClaim={onFileClaim}
        onClose={() => setProtectionOpen(false)}
      />

      <ConfirmSheet
        sheet={confirmSheet}
        busy={busy}
        onDismiss={() => setConfirmSheet(null)}
      />
    </>
  );
}
