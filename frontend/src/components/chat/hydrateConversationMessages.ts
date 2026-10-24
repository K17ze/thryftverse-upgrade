import { namespaceT } from "../../i18n/i18n";

import { type Message } from "../../hooks/chat";
import type { Conversation } from "../../domain";
import { describeChatSenderName } from "../../utils/chatSenderName";

/**
 * Map raw store conversation messages into the chat `Message` shape used by
 * the message list (sender resolution, sender labels, offer/system/media
 * typing, lifecycle passthrough).
 *
 * Pure function — call inside useMemo keyed on the input references.
 */
export function hydrateConversationMessages(
  entries: Conversation["messages"] | undefined,
  botLookup: Map<string, string>,
  userLookup: Map<string, string>,
  currentUserId: string | undefined,
): Message[] {
  if (!entries?.length) {
    return [];
  }

  // One name lookup for the whole hydration pass, in the same precedence the surfaces had:
  // a bot's own display name beats a profile name for the same id.
  const resolvedNames = new Map<string, string>(userLookup);
  for (const [id, name] of botLookup) {
    resolvedNames.set(id, name);
  }

  // Bounded by the call, not the module: a translator taken at module scope would answer in
  // whatever language was current when this file was first imported.
  const messaging = namespaceT("messaging");

  return entries.map((entry) => {
    const resolvedSenderId = entry.senderId;

    const isCurrentUserSender =
      resolvedSenderId === "me" || resolvedSenderId === currentUserId;

    const sender: "me" | "other" = isCurrentUserSender ? "me" : "other";

    const isSystemEntry = Boolean(entry.isSystem || entry.type === "system");

    const senderLabel = describeChatSenderName(messaging, {
      senderId: resolvedSenderId,
      currentUserId,
      names: resolvedNames,
      isSystem: isSystemEntry,
    });

    if (entry.offerPrice !== undefined && entry.originalPrice !== undefined) {
      return {
        id: entry.id,

        type: "offer",

        sender,

        senderId: resolvedSenderId,

        senderLabel,

        timestamp: entry.timestamp ?? entry.date ?? new Date().toISOString(),

        offer: {
          price: entry.offerPrice,

          originalPrice: entry.originalPrice,

          status: entry.offerStatus as "pending" | "declined" | "countered" | "accepted" | "expired" | "cancelled" | undefined },

        text: entry.text,

        // Lifecycle passthrough — offer bubbles keep their send/read state
        // across store-driven hydration resets.
        status: entry.status,

        readStatus: entry.readStatus,

        readBy: entry.readBy,

        clientMessageId: entry.clientMessageId,

        // Save-in-chat passthrough — the "Saved" marker survives
        // store-driven hydration resets.
        isSavedInChat: entry.isSavedInChat,

        savedBy: entry.savedBy,

        savedAt: entry.savedAt,

        // Delete/edit lifecycle passthrough — without these a store-driven
        // hydration reset resurrects deleted bubbles and drops Edited labels.
        isDeleted: entry.isDeleted,

        deletedForEveryoneAt: entry.deletedForEveryoneAt,

        isEdited: entry.isEdited,

        editedAt: entry.editedAt,

        editVersion: entry.editVersion };
    }

    return {
      id: entry.id,

      type:
        entry.type === "commerce_state" && entry.commerceState
          ? "commerce_state"
          : entry.type === "listing_share" && entry.listing
            ? "listing_share"
            : isSystemEntry
              ? "system"
              : entry.type === "voice"
                ? "voice"
                : entry.mediaUri
                  ? "media"
                  : "text",

      sender,

      senderId: resolvedSenderId,

      senderLabel,

      timestamp: entry.timestamp ?? entry.date ?? new Date().toISOString(),

      text: entry.text ?? entry.systemTitle ?? "",

      isSystem: entry.isSystem,

      systemTitle: entry.systemTitle,

      date: entry.timestamp,

      reactions: entry.reactions?.map((r) => ({
        emoji: r.emoji,

        userIds: r.userIds,

        count: r.userIds.length,

        reactedByMe: r.userIds.includes(currentUserId ?? "me") })),

      mediaUri: entry.mediaUri,

      posterUri: entry.posterUri,

      mediaType: entry.mediaType,

      uploadStatus: entry.uploadStatus,

      // Lifecycle passthrough — bubbles keep pending/sent/read state and
      // receipt data across store-driven hydration resets.
      status: entry.status,

      readStatus: entry.readStatus,

      readBy: entry.readBy,

      isReadByMe: entry.isReadByMe,

      clientMessageId: entry.clientMessageId,

      // Save-in-chat passthrough — the "Saved" marker survives
      // store-driven hydration resets.
      isSavedInChat: entry.isSavedInChat,

      savedBy: entry.savedBy,

      savedAt: entry.savedAt,

      // Delete/edit lifecycle passthrough — a deleted-for-everyone bubble
      // must rehydrate as a tombstone, not resurrect its cleared content;
      // the Edited marker must survive hydration resets too.
      isDeleted: entry.isDeleted,

      deletedForEveryoneAt: entry.deletedForEveryoneAt,

      isEdited: entry.isEdited,

      editedAt: entry.editedAt,

      editVersion: entry.editVersion,

      // Listing-share card snapshot — survives hydration resets so the card
      // doesn't degrade into a bare "Shared a listing:" text row.
      listing: entry.listing,

      voiceUri: entry.voiceUri,

      voiceDurationMs: entry.voiceDurationMs,

      // Order lifecycle card snapshot — survives hydration resets so an
      // order status card doesn't degrade into a plain system row.
      commerceState: entry.commerceState,

      replyToMessageId: entry.replyToMessageId };
  });
}
