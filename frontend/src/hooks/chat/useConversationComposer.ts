/**
 * useConversationComposer — text input, attachments, voice, send/voice toggle,
 * reply quote.
 *
 * Owns:
 * - Text input state
 * - Reply-to quote context
 * - Attachment picker visibility + pending attachment
 * - Voice recording toggle
 * - Cross-device composer state hydration + persistence (draft text, reply)
 * - Reacting-to-message state (emoji reaction picker)
 * - Search state (query, active, match index)
 *
 * Per spec 16: Composer default: add · text · camera/media · send/voice.
 * A single suggestion area appears only when useful.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";

import {
  fetchComposerStateFromApi,
  upsertComposerStateOnApi,
  clearComposerStateOnApi,
  setTypingStatus,
} from "../../services/chatApi";

import * as ImagePicker from "expo-image-picker";

import { isVideoUri } from "../../utils/media";
import { getAuthStoreGeneration, useStore } from "../../store/useStore";
import { namespaceT } from "../../i18n/i18n";

import type { ChatAction } from "../../components/chat/ChatActionSheet";
import type { Message } from "./types";

/**
 * A picked photo or video, staged in the composer before it is sent.
 *
 * `mediaType` is decided once, here, from what the picker stated about the asset. Everything
 * downstream — the thumbnail strip, the optimistic bubble, the message payload the backend stores —
 * reads this value. A media type is not something each layer may re-guess, because a wrong guess is
 * written into a `chat_messages` row and then rendered wrong on every device that reads it.
 */
export interface PendingChatAttachment {
  uri: string;
  mediaType: "image" | "video";
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
}

/**
 * Each staged item is uploaded on its own and becomes its own message, so a batch is bounded the way
 * a send is: one action the user can still review in one screen of thumbnails. The picker is asked
 * for no more than this, so the limit is enforced before a single file is copied into the app.
 */
export const MAX_PENDING_MEDIA = 10;

/**
 * The type the platform's own asset states.
 *
 * `expo-image-picker` reports `asset.type` as `'image' | 'video' | 'livePhoto' | 'pairedVideo'`, and
 * its own documentation says it can be `null` "with some Android ContentProviders" — which is exactly
 * the case where a URI says nothing: `content://media/external/video/media/17` and an iOS asset URI
 * (`ph://…`) have no extension to read. A live photo is presented as its still image, which is what
 * a chat bubble can render. The URI-extension rule is the fallback for an asset that stated nothing,
 * never the first answer.
 */
function resolvePickedMediaType(asset: ImagePicker.ImagePickerAsset): "image" | "video" {
  if (asset.type === "video" || asset.type === "pairedVideo") return "video";
  if (asset.type === "image" || asset.type === "livePhoto") return "image";
  if (typeof asset.mimeType === "string" && asset.mimeType.startsWith("video/")) return "video";
  return isVideoUri(asset.uri) ? "video" : "image";
}

interface UseConversationComposerOptions {
  conversationId: string | undefined;
  currentUserId?: string;
  initialSearchQuery?: string;
  /** Open the search bar on mount with no query typed yet. A query and a
   *  search bar are two different requests: GroupChatInfo's Search action asks
   *  for the bar, not for a term. */
  initialSearch?: boolean;
  /** Ref to the current messages array — used for hydration lookup only. */
  messagesRef: React.MutableRefObject<Message[]>;
  show: (msg: string, type: "success" | "error" | "info") => void;
  haptic: { light: () => void; success: () => void };
  setConversationDraft: (conversationId: string, draft: string) => void;
}

export function useConversationComposer({
  conversationId,
  currentUserId,
  initialSearchQuery,
  initialSearch,
  messagesRef,
  show,
  haptic,
  setConversationDraft,
}: UseConversationComposerOptions) {
  // Local file URIs and in-progress picker results belong to one account and
  // one conversation. Deriving the visible values from this key makes them
  // disappear in the same render as a route/account change, before effects run.
  const composerScope = JSON.stringify([
    currentUserId ?? null,
    conversationId ?? null,
    getAuthStoreGeneration(),
  ]);
  const pickerScopeRef = useRef({ key: composerScope, generation: 0 });
  if (pickerScopeRef.current.key !== composerScope) {
    pickerScopeRef.current = {
      key: composerScope,
      generation: pickerScopeRef.current.generation + 1,
    };
  }
  const isPickerScopeCurrent = useCallback((scope: string, generation: number, authGeneration: number) =>
    pickerScopeRef.current.key === scope
      && pickerScopeRef.current.generation === generation
      && getAuthStoreGeneration() === authGeneration
      && (useStore.getState().currentUser?.id ?? undefined) === currentUserId,
  [currentUserId]);
  // Keep values tagged with their owner. A route param can change before
  // React runs effects, so untagged state briefly belongs to the wrong chat.
  const [composer, setComposer] = useState<{
    conversationId: string | undefined;
    input: string;
    replyTo: Message | null;
  }>({ conversationId, input: "", replyTo: null });
  const composerRef = useRef(composer);
  composerRef.current = composer;
  const localDraft = conversationId
    ? useStore.getState().conversations.find((conversation) => conversation.id === conversationId)?.draftText ?? ""
    : "";
  const input = composer.conversationId === conversationId ? composer.input : localDraft;
  const replyTo = composer.conversationId === conversationId ? composer.replyTo : null;
  const writeComposer = useCallback((id: string | undefined, update: (current: typeof composer) => typeof composer) => {
    if (!id) return;
    const current = composerRef.current;
    const owned = current.conversationId === id ? current : { conversationId: id, input: "", replyTo: null };
    const next = update(owned);
    // Update the snapshot synchronously: unmount/route cleanup must see input
    // typed in the latest event even if React has not committed its render yet.
    composerRef.current = next;
    setComposer(next);
  }, []);
  const revisionRef = useRef<{ id: string | undefined; revision: number }>({ id: conversationId, revision: 0 });
  const suppressPersistForRef = useRef<string | null>(null);
  const touch = useCallback((id: string | undefined) => {
    if (revisionRef.current.id !== id) revisionRef.current = { id, revision: 0 };
    revisionRef.current.revision += 1;
  }, []);
  const setInput = useCallback((value: string) => {
    suppressPersistForRef.current = null;
    writeComposer(conversationId, (current) => ({ ...current, input: value }));
    touch(conversationId);
  }, [conversationId, writeComposer, touch]);
  const setReplyTo = useCallback((value: Message | null) => {
    suppressPersistForRef.current = null;
    writeComposer(conversationId, (current) => ({ ...current, replyTo: value }));
    touch(conversationId);
  }, [conversationId, writeComposer, touch]);
  // P2-03: message being edited — when set, the composer commits via the
  // edit API instead of a new send.
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [attachmentPickerVisible, setAttachmentPickerVisible] = useState(false);
  const [voiceRecordingState, setVoiceRecordingState] = useState({ scope: composerScope, value: false });
  const isVoiceRecording = voiceRecordingState.scope === composerScope && voiceRecordingState.value;
  const setIsVoiceRecording = useCallback((value: boolean) => {
    setVoiceRecordingState({ scope: composerScope, value });
  }, [composerScope]);
  const [pendingAttachmentState, setPendingAttachmentState] = useState<{
    scope: string;
    items: PendingChatAttachment[];
  }>({ scope: composerScope, items: [] });
  const pendingAttachments = pendingAttachmentState.scope === composerScope
    ? pendingAttachmentState.items
    : [];
  // The picker's own limit has to be chosen from the staged count at the moment the user taps, from
  // inside a callback that may run before React commits the render that added the last item. Same
  // reason this hook keeps `composerRef`: a picker dialog cannot be re-asked.
  const pendingAttachmentsRef = useRef(pendingAttachmentState);
  pendingAttachmentsRef.current = pendingAttachmentState;
  const [pendingDocumentState, setPendingDocumentState] = useState<{
    scope: string;
    item: {
    uri: string;
    name: string;
    mimeType?: string;
    } | null;
  }>({ scope: composerScope, item: null });
  const pendingDocument = pendingDocumentState.scope === composerScope ? pendingDocumentState.item : null;
  const setPendingDocument = useCallback((item: typeof pendingDocument) => {
    setPendingDocumentState({ scope: composerScope, item });
  }, [composerScope]);
  const [reactingToMessage, setReactingToMessage] = useState<Message | null>(null);

  // Typing indicator publisher (P0 #1 / P2 #56).
  // Local `isTyping` mirrors the realtime signal we publish to other
  // participants. The composer debounces "started typing" (1s) and clears
  // "stopped typing" after 3s of inactivity; on send the caller invokes
  // `notifyStoppedTyping` to clear immediately. The publish itself is
  // fired by the effect below whenever `isTyping` transitions, so the
  // debounce timers are the single source of truth for state changes.
  const [isTyping, setIsTyping] = useState(false);
  const typingStartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);
  isTypingRef.current = isTyping;

  const setTypingInput = useCallback((value: string) => {
    setInput(value);
    // Clear any pending stop timer — the user is actively typing
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    if (value.length > 0) {
      // Start the show timer if not already typing and no pending start
      if (!typingStartTimerRef.current && !isTypingRef.current) {
        typingStartTimerRef.current = setTimeout(() => {
          setIsTyping(true);
          typingStartTimerRef.current = null;
        }, 1000);
      }
      // Schedule the stop timer for 3s of inactivity
      typingStopTimerRef.current = setTimeout(() => {
        setIsTyping(false);
        typingStopTimerRef.current = null;
      }, 3000);
    } else {
      // Input cleared — cancel start timer and stop typing immediately
      if (typingStartTimerRef.current) {
        clearTimeout(typingStartTimerRef.current);
        typingStartTimerRef.current = null;
      }
      setIsTyping(false);
    }
  }, [setInput]);

  // Publish typing state to the backend whenever it transitions. The
  // backend fans the event out to other participants via the conversation's
  // realtime topic; `useTypingIndicator` on the receiving side lights up.
  useEffect(() => {
    if (!conversationId) return;
    setTypingStatus(conversationId, isTyping).catch(() => undefined);
  }, [conversationId, isTyping]);

  // Immediate stop — used by the send path so the recipient's typing
  // indicator clears the moment a message is sent, not 3s later.
  const notifyStoppedTyping = useCallback(() => {
    if (typingStartTimerRef.current) {
      clearTimeout(typingStartTimerRef.current);
      typingStartTimerRef.current = null;
    }
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    setIsTyping(false);
  }, []);

  // Search state
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery ?? "");
  const [searchMatchIndex, setSearchMatchIndex] = useState(0);
  const [isSearchActive, setIsSearchActive] = useState(!!initialSearchQuery || !!initialSearch);

  // Persist draft to store
  useEffect(() => {
    if (conversationId) setConversationDraft(conversationId, input);
  }, [input, conversationId, setConversationDraft]);

  // Cross-device composer state hydration
  const hydratedComposerRef = useRef<string | null>(null);
  const deferredReplyRef = useRef<{ id: string; messageId: string; revision: number } | null>(null);
  useEffect(() => {
    if (!conversationId) return;
    const id = conversationId;
    // Flush the previous chat's latest snapshot before starting a new one.
    const previous = composerRef.current;
    if (previous.conversationId && previous.conversationId !== id
      && hydratedComposerRef.current === previous.conversationId
      && suppressPersistForRef.current !== previous.conversationId) {
      void enqueueComposerWrite(previous.conversationId, () => upsertComposerStateOnApi(previous.conversationId!, {
        draftText: previous.input, replyToMessageId: previous.replyTo?.id ?? null,
      }));
    }
    hydratedComposerRef.current = null;
    deferredReplyRef.current = null;
    revisionRef.current = { id, revision: 0 };
    const local = useStore.getState().conversations.find((conversation) => conversation.id === id)?.draftText ?? "";
    setComposer({ conversationId: id, input: local, replyTo: null });
    composerRef.current = { conversationId: id, input: local, replyTo: null };
    // Reset typing state when switching conversations
    setIsTyping(false);
    if (typingStartTimerRef.current) {
      clearTimeout(typingStartTimerRef.current);
      typingStartTimerRef.current = null;
    }
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    let cancelled = false;
    (async () => {
      try {
        const revisionAtRead = revisionRef.current.revision;
        // Earlier writes from this device must settle before the read, or a
        // stale server snapshot could replace a locally saved offline draft.
        const state = await enqueueComposerWrite(id, () => fetchComposerStateFromApi(id));
        if (cancelled) return;
        hydratedComposerRef.current = id;
        const untouched = revisionRef.current.id === id && revisionRef.current.revision === revisionAtRead;
        if (untouched && !local) {
          const current = composerRef.current.conversationId === id ? composerRef.current : { conversationId: id, input: local, replyTo: null };
          const restored = state.draftText || "";
          setComposer({ ...current, input: restored });
          composerRef.current = { ...current, input: restored };
          setConversationDraft(id, restored);
        }
        if (untouched && state.replyToMessageId) {
          const replied = messagesRef.current.find(
            (m) => m.id === state.replyToMessageId,
          );
          if (replied) setReplyTo(replied);
          else deferredReplyRef.current = { id, messageId: state.replyToMessageId, revision: revisionAtRead };
        }
      } catch {
        // Hydration is best-effort; allow local changes to persist after failure.
        if (!cancelled) hydratedComposerRef.current = id;
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, messagesRef, setConversationDraft, setReplyTo]);

  // The messages array can hydrate after composer state. Resolve the saved
  // reply as soon as its canonical message becomes available. ChatScreen
  // assigns messagesRef.current after this hook runs in its render, so read it
  // after commit and only rescan when the array identity changes.
  const lastSearchedMessagesRef = useRef<Message[] | null>(null);
  useEffect(() => {
    const currentMessages = messagesRef.current;
    if (lastSearchedMessagesRef.current === currentMessages) return;
    lastSearchedMessagesRef.current = currentMessages;
    const deferred = deferredReplyRef.current;
    if (!deferred || deferred.id !== conversationId || revisionRef.current.id !== deferred.id || revisionRef.current.revision !== deferred.revision) return;
    const target = currentMessages.find((message) => message.id === deferred.messageId);
    if (!target) return;
    deferredReplyRef.current = null;
    setReplyTo(target);
  });

  // Debounced cross-device composer state persistence
  const composerPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!conversationId) return;
    if (composerPersistTimerRef.current) {
      clearTimeout(composerPersistTimerRef.current);
    }
    composerPersistTimerRef.current = setTimeout(() => {
      const id = conversationId;
      const snapshot = composerRef.current;
      if (snapshot.conversationId !== id || hydratedComposerRef.current !== id || suppressPersistForRef.current === id) return;
      void enqueueComposerWrite(id, () => upsertComposerStateOnApi(id, {
        draftText: snapshot.input, replyToMessageId: snapshot.replyTo?.id ?? null,
      }));
    }, 1500);
    return () => {
      if (composerPersistTimerRef.current) {
        clearTimeout(composerPersistTimerRef.current);
      }
    };
  }, [input, replyTo, conversationId]);

  // On unmount, flush the latest composer state
  useEffect(() => {
    return () => {
      if (composerPersistTimerRef.current) {
        clearTimeout(composerPersistTimerRef.current);
      }
      if (typingStartTimerRef.current) {
        clearTimeout(typingStartTimerRef.current);
      }
      if (typingStopTimerRef.current) {
        clearTimeout(typingStopTimerRef.current);
      }
      const snapshot = composerRef.current;
      if (snapshot.conversationId && hydratedComposerRef.current === snapshot.conversationId && suppressPersistForRef.current !== snapshot.conversationId) {
        const id = snapshot.conversationId;
        void enqueueComposerWrite(id, () => upsertComposerStateOnApi(id, {
          draftText: snapshot.input, replyToMessageId: snapshot.replyTo?.id ?? null,
        }));
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearComposerState = useCallback(
    (id: string) => {
      if (composerRef.current.conversationId === id) {
        // The send path clears text synchronously before calling this. If a
        // newer edit has already arrived, this clear belongs to an older send.
        if (composerRef.current.input || composerRef.current.replyTo) return Promise.resolve();
        suppressPersistForRef.current = id;
        setComposer({ conversationId: id, input: "", replyTo: null });
        composerRef.current = { conversationId: id, input: "", replyTo: null };
        setConversationDraft(id, "");
      }
      hydratedComposerRef.current = id;
      deferredReplyRef.current = null;
      return enqueueComposerWrite(id, () => clearComposerStateOnApi(id));
    },
    [setConversationDraft],
  );

  /**
   * Stage what the user picked, without ever silently dropping part of it.
   *
   * Picking is additive: a seller who photographs the label, then opens the gallery for the sole and
   * the lining, is building one set of photos of one item, not replacing their work with the last
   * thing they touched. Anything that would not fit is refused before the picker opens
   * (`selectionLimit`), and what arrived is truncated only in the impossible case where the picker
   * ignored its own limit — and the message says so rather than quietly losing a file.
   */
  const appendPickedAttachments = useCallback(
    (assets: ImagePicker.ImagePickerAsset[], scope = composerScope, generation = pickerScopeRef.current.generation, authGeneration = getAuthStoreGeneration()) => {
      if (!isPickerScopeCurrent(scope, generation, authGeneration)) return;
      const picked: PendingChatAttachment[] = [];
      for (const asset of assets) {
        if (!asset?.uri) continue;
        picked.push({
          uri: asset.uri,
          mediaType: resolvePickedMediaType(asset),
          fileName: asset.fileName ?? undefined,
          mimeType: asset.mimeType ?? undefined,
          sizeBytes: typeof asset.fileSize === "number" ? asset.fileSize : undefined,
        });
      }
      if (!picked.length) return;
      const current = pendingAttachmentsRef.current.scope === scope ? pendingAttachmentsRef.current.items : [];
      const room = MAX_PENDING_MEDIA - current.length;
      const kept = picked.slice(0, Math.max(0, room));
      if (kept.length) {
        const next = { scope, items: [...current, ...kept].slice(0, MAX_PENDING_MEDIA) };
        pendingAttachmentsRef.current = next;
        setPendingAttachmentState(next);
        haptic.light();
      }
      if (kept.length < picked.length) {
        show(namespaceT("messaging")("compose.attachmentLimit", { limit: MAX_PENDING_MEDIA }), "error");
      }
    },
    [composerScope, haptic, isPickerScopeCurrent, show],
  );

  const removePendingAttachment = useCallback((index: number) => {
    const current = pendingAttachmentsRef.current.scope === composerScope ? pendingAttachmentsRef.current.items : [];
    const next = { scope: composerScope, items: current.filter((_, i) => i !== index) };
    pendingAttachmentsRef.current = next;
    setPendingAttachmentState(next);
  }, [composerScope]);

  const clearPendingAttachments = useCallback(() => {
    const next = { scope: composerScope, items: [] };
    pendingAttachmentsRef.current = next;
    setPendingAttachmentState(next);
  }, [composerScope]);

  const handleAttachmentSelect = useCallback(
    async (type: ChatAction) => {
      const t = namespaceT("messaging");
      const scope = composerScope;
      const generation = pickerScopeRef.current.generation;
      const authGeneration = getAuthStoreGeneration();
      const isCurrent = () => isPickerScopeCurrent(scope, generation, authGeneration);
      if (type === "gallery") {
        try {
          const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!isCurrent()) return;
          if (!permission.granted) {
            show(t("compose.galleryPermission"), "error");
            return;
          }
          const staged = pendingAttachmentsRef.current.scope === scope ? pendingAttachmentsRef.current.items : [];
          const room = Math.max(0, MAX_PENDING_MEDIA - staged.length);
          if (!room) {
            show(t("compose.attachmentLimit", { limit: MAX_PENDING_MEDIA }), "error");
            return;
          }
          const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.All,
            allowsMultipleSelection: true,
            selectionLimit: room,
            quality: 0.9,
          });
          if (!isCurrent()) return;
          if (!result.canceled) appendPickedAttachments(result.assets ?? [], scope, generation, authGeneration);
        } catch {
          if (isCurrent()) show(t("compose.galleryFailed"), "error");
        }
      } else if (type === "camera") {
        try {
          const permission = await ImagePicker.requestCameraPermissionsAsync();
          if (!isCurrent()) return;
          if (!permission.granted) {
            show(t("compose.cameraPermission"), "error");
            return;
          }
          const staged = pendingAttachmentsRef.current.scope === scope ? pendingAttachmentsRef.current.items : [];
          if (staged.length >= MAX_PENDING_MEDIA) {
            show(t("compose.attachmentLimit", { limit: MAX_PENDING_MEDIA }), "error");
            return;
          }
          // A camera capture is one shot, so the camera stays single-pick while the gallery is
          // multi-pick. What it captures joins the same staged set.
          const result = await ImagePicker.launchCameraAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.All,
            quality: 0.9,
          });
          if (!isCurrent()) return;
          if (!result.canceled) appendPickedAttachments(result.assets ?? [], scope, generation, authGeneration);
        } catch {
          if (isCurrent()) show(t("compose.cameraFailed"), "error");
        }
      } else if (type === "document") {
        try {
          const DocumentPicker = await import("expo-document-picker");
          if (!isCurrent()) return;
          const result = await DocumentPicker.getDocumentAsync({
            multiple: false,
            copyToCacheDirectory: true,
          });
          if (!isCurrent()) return;
          if (!result.canceled && result.assets?.[0]?.uri) {
            const asset = result.assets[0];
            setPendingDocument({
              uri: asset.uri,
              name: asset.name,
              mimeType: asset.mimeType,
            });
            haptic.light();
          }
        } catch {
          if (isCurrent()) show(t("compose.documentUnavailable"), "error");
        }
      }
      // No "location" branch: the ChatAction union no longer carries it —
      // expo-location is not a dependency and no location message type
      // exists in the chat API, so the action could only ever dead-end.
    },
    [appendPickedAttachments, composerScope, haptic, isPickerScopeCurrent, setPendingDocument, show],
  );

  return {
    input,
    setInput,
    setTypingInput,
    isTyping,
    notifyStoppedTyping,
    replyTo,
    setReplyTo,
    editingMessage,
    setEditingMessage,
    attachmentPickerVisible,
    setAttachmentPickerVisible,
    isVoiceRecording,
    setIsVoiceRecording,
    pendingAttachments,
    appendPickedAttachments,
    removePendingAttachment,
    clearPendingAttachments,
    pendingDocument,
    setPendingDocument,
    reactingToMessage,
    setReactingToMessage,
    searchQuery,
    setSearchQuery,
    searchMatchIndex,
    setSearchMatchIndex,
    isSearchActive,
    setIsSearchActive,
    clearComposerState,
    handleAttachmentSelect,
  };
}

// PUT and DELETE replace/delete the entire server snapshot. Serialize them per
// conversation so an older debounce or unmount flush can never land after send.
const composerWriteTails = new Map<string, Promise<unknown>>();
function enqueueComposerWrite<T>(id: string, write: () => Promise<T>): Promise<T> {
  const previous = composerWriteTails.get(id) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(write);
  composerWriteTails.set(id, next);
  void next.finally(() => {
    if (composerWriteTails.get(id) === next) composerWriteTails.delete(id);
  }).catch(() => undefined);
  return next;
}
