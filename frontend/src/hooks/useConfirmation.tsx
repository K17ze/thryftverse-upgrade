import React, { useCallback, useRef, useState } from 'react';
import { ConfirmationSheet, type ConfirmationSheetVariant } from '../components/ConfirmationSheet';
import { parseApiError } from '../lib/apiClient';

/**
 * One confirmation state machine for the whole app.
 *
 * Every surface that asks "are you sure?" needs the same five states — idle,
 * open, submitting, failed-with-retry, closed — and until now each one owned
 * its own copy of them: `GroupInfoConfirmSheetState`, `InboxConfirmSheetState`,
 * `OrderDetailConfirmSheetState`, `ClosetConfirmSheetState`,
 * `InventoryConfirmSheetState`, `BuilderConfirmSheetState`,
 * `SellerFulfilmentConfirmSheetState` and three separate `ConfirmSheetState`s in
 * the creator engine are the same struct written nine times, and fourteen
 * surfaces skipped the app's confirmation material entirely and used the
 * platform `Alert.alert` dialog — including the money ones (a syndicate pool
 * withdrawal, signing a recourse agreement, removing a wallet beneficiary, an
 * order refund decision), where the OS dialog cannot show a submitting state,
 * cannot keep the retry next to the reason it failed, and does not follow the
 * app's radius, stroke or type grammar.
 *
 * `useConfirmation` owns those states once. A surface calls `ask()` and renders
 * `node`; the sheet, the busy gate, the undismissable-while-in-flight rule and
 * the inline failure with its live retry all come from the same place, so a
 * confirmation cannot be half-built on a screen that forgot one of the states.
 *
 * Unknown outcomes stay the caller's decision: an action whose request may have
 * reached the server should resolve to `pending: true` and a "check result"
 * treatment of the caller's own (`§37.7`), not to this sheet silently closing as
 * if it had succeeded.
 */
export interface ConfirmationRequest {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `'danger'` for irreversible or money-losing actions. Default `'default'`. */
  variant?: ConfirmationSheetVariant;
  /**
   * Copy shown inside the sheet when `onConfirm` rejects. The thrown error's
   * own server message wins when it carries one; this is the fallback that
   * keeps a failure stated in the surface's own language instead of a
   * transport string.
   */
  failureCopy?: string;
  /**
   * The confirmed action. Throw (or reject) to hand the failure back to the
   * sheet: it stays open, states the reason inline and keeps the confirm
   * action live as the retry. Swallow it here and the sheet closes as if the
   * action succeeded — so the action reports what actually happened.
   */
  onConfirm: () => unknown | Promise<unknown>;
}

export interface ConfirmationController {
  /** Opens the confirmation. Safe to call from a row action or a dock button. */
  ask: (request: ConfirmationRequest) => void;
  /** Closes it. Ignored while the confirmed request is in flight. */
  close: () => void;
  /**
   * True while the confirmed request is running. A surface uses this to keep
   * the control that opened the sheet from being acted on twice — the row's
   * own spinner, a disabled dock button.
   */
  pending: boolean;
  /** Render once, at the surface's top level. `null` when nothing is open. */
  node: React.ReactNode;
}

export function useConfirmation(): ConfirmationController {
  const [request, setRequest] = useState<ConfirmationRequest | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // The in-flight guard is read from a ref so `confirm` and `close` stay
  // stable across renders: a sheet mid-request must not gain a new handler.
  const pendingRef = useRef(false);

  const ask = useCallback((next: ConfirmationRequest) => {
    setRequest(next);
    setFailure(null);
  }, []);

  const close = useCallback(() => {
    if (pendingRef.current) return;
    setRequest(null);
    setFailure(null);
  }, []);

  const confirm = useCallback(async () => {
    const active = request;
    if (!active || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setFailure(null);
    try {
      await active.onConfirm();
      pendingRef.current = false;
      setPending(false);
      setRequest(null);
    } catch (error) {
      // A rejected request is not a closed sheet: the sheet stays open with
      // the reason and the same confirm action, so the recovery is where the
      // failure was.
      pendingRef.current = false;
      setPending(false);
      setFailure(parseApiError(error, active.failureCopy ?? 'Could not complete this. Try again.').message);
    }
  }, [request]);

  return {
    ask,
    close,
    pending,
    node: request ? (
      <ConfirmationSheet
        visible
        onDismiss={close}
        title={request.title}
        message={request.message}
        confirmLabel={request.confirmLabel}
        cancelLabel={request.cancelLabel}
        variant={request.variant}
        busy={pending}
        error={failure}
        onConfirm={() => { void confirm(); }}
      />
    ) : null,
  };
}
