import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupportTicket, type SupportTicket } from '../../services/supportApi';
import { useStore } from '../../store/useStore';

export function useSupportTicketDetail(ticketId: string) {
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const requestSequence = useRef(0);
  const statusMutationLock = useRef(false);
  const updateCachedTicketStatus = useStore((state) => state.updateSupportTicketStatus);

  const load = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setTicket(null);
    setLoading(true);
    setLoadError(false);
    try {
      const result = await getSupportTicket(ticketId);
      if (sequence === requestSequence.current) setTicket(result);
    } catch {
      if (sequence === requestSequence.current) setLoadError(true);
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    void load();
    return () => { requestSequence.current += 1; };
  }, [load]);

  const changeStatus = useCallback(async (status: SupportTicket['status']) => {
    if (!ticket || statusMutationLock.current) return false;
    const sequence = requestSequence.current;
    statusMutationLock.current = true;
    setUpdatingStatus(true);
    try {
      const updated = await updateCachedTicketStatus(ticket.id, status);
      if (sequence === requestSequence.current) {
        setTicket({
          ...updated,
          createdAt: new Date(updated.createdAt).toISOString(),
          updatedAt: new Date(updated.updatedAt).toISOString(),
        });
      }
      return sequence === requestSequence.current;
    } finally {
      statusMutationLock.current = false;
      setUpdatingStatus(false);
    }
  }, [ticket, updateCachedTicketStatus]);

  return { ticket, loading, loadError, updatingStatus, retry: load, changeStatus };
}
