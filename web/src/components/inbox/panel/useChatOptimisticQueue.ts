'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Conversation, Message } from '@/lib/contracts/domain';
import { DATA_MODE } from '@/lib/api/client';
import {
  messageClientMessageId,
  newClientMessageId,
  type MessageWithClientId,
} from '@/lib/api/services/chat';
import type { useSendChatMessage, SendChatMessageInput } from '@/lib/hooks/queries';
import type { useToast } from '@/components/ui/Toast';
import { readChatOutbox, removeChatOutbox, saveChatOutbox } from './chatOutbox';

interface UseChatOptimisticQueueOptions {
  conversationId: string;
  viewerId: string;
  conversation?: Conversation | null;
  replyTarget: Message | null;
  setReplyTarget: (m: Message | null) => void;
  sendMessage: ReturnType<typeof useSendChatMessage>;
  toast: ReturnType<typeof useToast>;
}

/**
 * Optimistic message queue:
 *  - Generates client-side optimistic message with unique id & clientMessageId
 *  - Records send mutations with retry buffers
 *  - Handles server echo deduction and gap reconciliations
 *  - Resets on thread transition
 */
export function useChatOptimisticQueue({
  conversationId,
  viewerId,
  conversation,
  replyTarget,
  setReplyTarget,
  sendMessage,
  toast,
}: UseChatOptimisticQueueOptions) {
  const [pending, setPending] = useState<Message[]>([]);
  const [failedIds, setFailedIds] = useState<ReadonlySet<string>>(new Set());
  const pendingInputs = useRef(new Map<string, SendChatMessageInput>());

  // Restore owner-scoped sends for each thread. A request still marked
  // sending after a reload is uncertain, so expose retry with the same
  // immutable clientMessageId rather than silently dropping it.
  useEffect(() => {
    setPending([]);
    setFailedIds(new Set());
    pendingInputs.current.clear();
    if (DATA_MODE !== 'live' || !viewerId) return;
    let active = true;
    void readChatOutbox(viewerId, conversationId).then((records) => {
      if (!active) return;
      const messages: Message[] = records.map(({ clientMessageId, createdAt, input }) => {
        const isDoc = input.mediaType === 'document'; const isVoice = input.mediaType === 'voice';
        const optimistic: Message & MessageWithClientId = {
          id: `opt-${clientMessageId}`, senderId: viewerId, sender: 'me', text: input.text,
          mediaUri: !isDoc && !isVoice ? input.mediaUri : undefined,
          mediaType: input.mediaType === 'image' || input.mediaType === 'video' ? input.mediaType : undefined,
          documentUri: isDoc ? input.mediaUri : undefined, documentName: input.documentName,
          documentMimeType: input.documentMimeType, voiceUri: isVoice ? input.mediaUri : undefined,
          voiceDurationMs: input.voiceDurationMs, voiceWaveform: input.voiceWaveform,
          replyToMessageId: input.replyToMessageId, type: isDoc ? 'document' : isVoice ? 'voice' : input.mediaUri ? 'media' : 'text',
          timestamp: createdAt, readStatus: 'sending', clientMessageId,
        };
        pendingInputs.current.set(optimistic.id, input);
        return optimistic;
      });
      setPending(messages);
      setFailedIds(new Set(messages.map((m) => m.id)));
    }).catch(() => { toast.show('Pending messages could not be restored from this browser.', 'error'); });
    return () => { active = false; };
  }, [conversationId, viewerId, toast]);

  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  const onServerEcho = useCallback((clientMessageId: string) => {
    for (const pm of pendingRef.current) {
      if (messageClientMessageId(pm) === clientMessageId) {
        pendingInputs.current.delete(pm.id);
        if (viewerId && clientMessageId) void removeChatOutbox(viewerId, conversationId, clientMessageId).catch(() => toast.show('The sent message is confirmed, but its local retry marker could not be cleared.', 'error'));
        setFailedIds((s) => {
          if (!s.has(pm.id)) return s;
          const n = new Set(s);
          n.delete(pm.id);
          return n;
        });
      }
    }
    setPending((p) =>
      p.filter((pm) => messageClientMessageId(pm) !== clientMessageId),
    );
  }, [conversationId, viewerId, toast]);

  // Reconcile optimistic sends against confirmed conversation messages
  useEffect(() => {
    if (!conversation) return;
    setPending((p) =>
      p.filter((pm) => {
        const sentAt = new Date(pm.timestamp).getTime();
        const pmCmid = messageClientMessageId(pm);
        const attachmentUri = (m: Message) =>
          m.mediaUri ?? m.documentUri ?? m.voiceUri ?? '';
        const keep = !conversation.messages.some((dm) => {
          if (dm.id.startsWith('opt-') || dm.sender !== 'me') return false;
          if (pmCmid) return messageClientMessageId(dm) === pmCmid;
          return (
            (dm.text ?? '') === (pm.text ?? '') &&
            (dm.type ?? 'text') === (pm.type ?? 'text') &&
            Boolean(attachmentUri(dm)) === Boolean(attachmentUri(pm)) &&
            (Number.isNaN(sentAt) ||
              Number.isNaN(new Date(dm.timestamp).getTime()) ||
              new Date(dm.timestamp).getTime() >= sentAt - 5_000)
          );
        });
        if (!keep) {
          pendingInputs.current.delete(pm.id);
          if (viewerId && pmCmid) void removeChatOutbox(viewerId, conversationId, pmCmid).catch(() => toast.show('The sent message is confirmed, but its local retry marker could not be cleared.', 'error'));
          setFailedIds((s) => {
            if (!s.has(pm.id)) return s;
            const n = new Set(s);
            n.delete(pm.id);
            return n;
          });
        }
        return keep;
      }),
    );
  }, [conversation, conversationId, viewerId, toast]);

  const send = (input: SendChatMessageInput) => {
    const replyToMessageId = replyTarget?.id ?? input.replyToMessageId;
    const clientMessageId =
      DATA_MODE === 'live'
        ? (input.clientMessageId ?? newClientMessageId())
        : undefined;
    const isDoc = input.mediaType === 'document';
    const isVoice = input.mediaType === 'voice';
    const optimistic: Message & MessageWithClientId = {
      id: `opt-${clientMessageId ?? Date.now()}`,
      senderId: viewerId,
      sender: 'me',
      text: input.text,
      mediaUri: !isDoc && !isVoice ? input.mediaUri : undefined,
      mediaType:
        input.mediaType === 'image' || input.mediaType === 'video'
          ? input.mediaType
          : undefined,
      documentUri: isDoc ? input.mediaUri : undefined,
      documentName: isDoc ? input.documentName : undefined,
      documentMimeType: isDoc ? input.documentMimeType : undefined,
      voiceUri: isVoice ? input.mediaUri : undefined,
      voiceDurationMs: isVoice ? input.voiceDurationMs : undefined,
      voiceWaveform: isVoice ? input.voiceWaveform : undefined,
      replyToMessageId,
      type: isDoc
        ? 'document'
        : isVoice
          ? 'voice'
          : input.mediaUri
            ? 'media'
            : 'text',
      timestamp: new Date().toISOString(),
      readStatus: 'sending',
      clientMessageId,
    };
    setPending((p) => [...p, optimistic]);
    setReplyTarget(null);
    pendingInputs.current.set(optimistic.id, {
      ...input,
      replyToMessageId,
      clientMessageId,
    });
    const command = { ...input, replyToMessageId, clientMessageId };
    const persistThenSend = async () => {
      if (DATA_MODE === 'live' && viewerId && clientMessageId) {
        await saveChatOutbox({ ownerId: viewerId, conversationId, clientMessageId, createdAt: optimistic.timestamp, input: command, state: 'sending' });
      }
      sendMessage.mutate(command, {
        onSuccess: (confirmedMessage) => {
          if (!clientMessageId) return;
          const echoedClientMessageId = confirmedMessage && messageClientMessageId(confirmedMessage);
          if (echoedClientMessageId === clientMessageId) {
            onServerEcho(clientMessageId);
            return;
          }
          setFailedIds((s) => new Set(s).add(optimistic.id));
          void saveChatOutbox({ ownerId: viewerId, conversationId, clientMessageId, createdAt: optimistic.timestamp, input: command, state: 'failed' }).catch(() => toast.show('The message response could not be confirmed or saved for retry.', 'error'));
          toast.show('The server did not confirm this message. Retry is safe with the same message key.', 'error');
        },
        onError: () => {
          setFailedIds((s) => new Set(s).add(optimistic.id));
          if (DATA_MODE === 'live' && viewerId && clientMessageId) void saveChatOutbox({ ownerId: viewerId, conversationId, clientMessageId, createdAt: optimistic.timestamp, input: command, state: 'failed' }).catch(() => toast.show('The failed message could not be saved for retry.', 'error'));
          toast.show("Message couldn't be sent", 'error');
        },
      });
    };
    void persistThenSend().catch(() => {
      setFailedIds((s) => new Set(s).add(optimistic.id));
      toast.show('Message could not be saved for retry', 'error');
    });
  };

  return {
    pending,
    setPending,
    failedIds,
    setFailedIds,
    pendingInputs,
    send,
    onServerEcho,
  };
}
