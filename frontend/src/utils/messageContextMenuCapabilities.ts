export type MessageAction = 'copy' | 'reply' | 'react' | 'forward' | 'pin' | 'save' | 'askAgent' | 'edit' | 'delete' | 'retry' | 'report';

import type { Ionicons } from '@expo/vector-icons';

/**
 * Which label a row shows is a catalogue lookup, never a string written here.
 *
 * The reference behaves this way too: Instagram's message long-press menu is one
 * renderer (`com.instagram.direct.messagethread.messageactions.dialog.ContextMenuComponent`)
 * over a list of `LongPressActionData` whose members are a label *resource id*
 * (`A06`), an icon resource id (`A05`), a row kind (`A04`) and a danger marker —
 * the model names the action, the surface resolves the words. Verified by reading
 * the decompiled classes (`C:\tmp\re-src\instagram\classes17\sources\X\C0bo3.java`,
 * the `LongPressActionData` parcel in `classes18\sources\X\C0mKr.java:1022-1030`).
 *
 * `MessageContextMenu` is the only renderer here and it holds
 * `useAppTranslation('messaging')`, so every key below resolves in
 * `src/i18n/locales/en.json` under `messaging`. `common.retry` and `common.report`
 * point at copy those actions already share in this namespace; the rest are the
 * menu's own vocabulary. The coupling is measured in
 * `src/__tests__/surfaceVocabularyContract.test.ts` — a key here with no catalogue
 * entry is a test failure, not a runtime fallback to the key name.
 */
export type MessageActionLabelKey =
  | 'common.retry'
  | 'common.report'
  | 'messageActions.reply'
  | 'messageActions.react'
  | 'messageActions.forward'
  | 'messageActions.pin'
  | 'messageActions.unpin'
  | 'messageActions.save'
  | 'messageActions.unsave'
  | 'messageActions.edit'
  | 'messageActions.copyText'
  | 'messageActions.askAgent'
  | 'messageActions.deleteMessage';

export interface ActionDef {
  id: MessageAction;
  /** Catalogue key in the namespace the renderer loads. State flips are separate
   *  keys so the screen-reader label is state-aware (§18). */
  labelKey: MessageActionLabelKey;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color?: string;
  destructive?: boolean;
}

export interface MessageContextCapabilities {
  isOwnMessage: boolean;
  isFailed: boolean;
  messageText?: string;
  /** P2-03: Whether the message is still within the edit window. */
  canEdit?: boolean;
  /** Save in chat — the caller gates this so in-flight, failed, deleted,
   *  and system messages never offer the action. */
  canSave?: boolean;
  /** Whether the message is currently saved in chat (shared state —
   *  drives the "Save in chat" / "Unsave" label). */
  isSaved?: boolean;
  /** Deleted-for-everyone tombstone — no content actions apply; the only
   *  meaningful gesture is retracting a prior save (unsave). */
  isDeletedMessage?: boolean;
  /** Whether the message's content can be faithfully re-sent into another
   *  conversation (text, image/video, voice, listing share). Callers gate
   *  offers, polls, documents, commerce and system cards out — forwarding
   *  them would silently drop the payload. Defaults to true so existing
   *  callers keep their current affordance. */
  canForward?: boolean;
  /** Pin gating — backed by real pin/unpin endpoints; the backend only
   *  permits group admins/owners, so callers must gate on group + role.
   *  Defaults to false (hidden) so DM menus never surface a dead action. */
  canPin?: boolean;
  /** Whether the message is currently pinned — flips the label/icon to
   *  "Unpin message". */
  isPinned?: boolean;
}

export function deriveMessageActions(caps: MessageContextCapabilities): ActionDef[] {
  const list: ActionDef[] = [];

  // Deleted-for-everyone tombstone — reply/react/forward/copy/etc. have no
  // payload to act on. The backend still permits unsave on tombstones, so
  // the only action offered is retracting a prior save.
  if (caps.isDeletedMessage) {
    if (caps.canSave && caps.isSaved) {
      list.push({ id: 'save', labelKey: 'messageActions.unsave', icon: 'bookmark' });
    }
    return list;
  }

  if (caps.isOwnMessage && caps.isFailed) {
    list.push({ id: 'retry', labelKey: 'common.retry', icon: 'refresh-outline' });
  }

  list.push({ id: 'reply', labelKey: 'messageActions.reply', icon: 'arrow-undo-outline' });
  list.push({ id: 'react', labelKey: 'messageActions.react', icon: 'happy-outline' });
  // Forward only when the payload survives the trip — a message kind we
  // can't faithfully re-send must not promise a forward that silently
  // drops content.
  if (caps.canForward !== false) {
    list.push({ id: 'forward', labelKey: 'messageActions.forward', icon: 'arrow-forward-outline' });
  }

  // Pin — only offered when the caller confirms the viewer may pin in
  // this conversation (group admin/owner, per the backend). Label flips
  // to "Unpin" when the selected message is the current pin.
  if (caps.canPin) {
    list.push({
      id: 'pin',
      labelKey: caps.isPinned ? 'messageActions.unpin' : 'messageActions.pin',
      icon: caps.isPinned ? 'pin' : 'pin-outline',
    });
  }

  // Save in chat — Snapchat-style negotiated persistence. Either party
  // may save; the marker is shared state both sides see. Label flips to
  // "Unsave" once the current state is saved.
  if (caps.canSave) {
    list.push({
      id: 'save',
      labelKey: caps.isSaved ? 'messageActions.unsave' : 'messageActions.save',
      icon: caps.isSaved ? 'bookmark' : 'bookmark-outline',
    });
  }

  // P2-03: Edit — only for the sender's own text messages within the edit
  // window. Placed before copy so the primary authoring action leads.
  if (caps.isOwnMessage && caps.canEdit && caps.messageText && caps.messageText.trim().length > 0) {
    list.push({ id: 'edit', labelKey: 'messageActions.edit', icon: 'create-outline' });
  }

  if (caps.messageText && caps.messageText.trim().length > 0) {
    list.push({ id: 'copy', labelKey: 'messageActions.copyText', icon: 'copy-outline' });
    // Ask agent about this message — spec 16 agent invocation path
    list.push({
      id: 'askAgent',
      labelKey: 'messageActions.askAgent',
      icon: 'bulb-outline',
    });
  }

  if (!caps.isOwnMessage) {
    list.push({ id: 'report', labelKey: 'common.report', icon: 'flag-outline', color: 'danger' });
  }

  if (caps.isOwnMessage) {
    list.push({
      id: 'delete',
      labelKey: 'messageActions.deleteMessage',
      icon: 'trash-outline',
      color: 'danger',
      destructive: true,
    });
  }

  return list;
}

export function hasAction(actions: ActionDef[], actionId: MessageAction): boolean {
  return actions.some((a) => a.id === actionId);
}
