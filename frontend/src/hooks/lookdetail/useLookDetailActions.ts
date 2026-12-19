import { useState, useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import { Share } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/types';
import {
  deleteLookOnApi,
  repostLookOnApi,
  updateLookOnApi,
  type LookApiItem } from '../../services/looksApi';
import { classifyNetworkError } from '../../lib/apiClient';
import { savePublishedFileToDevice } from '../../services/publishedMediaSave';
import { planPublishedVideoSave, type PublishedVideoSource } from './publishedVideoSave';
import { useHaptic } from '../useHaptic';
import { useToast } from '../../context/ToastContext';
import { useAnalyticsEvent } from '../useAnalyticsEvent';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Sentry } from '../../platform/monitoring';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface ConfirmSheetState {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  variant?: 'default' | 'danger';
  onConfirm: () => void;
}

/** The look fields the owner's edit sheet edits — exactly the set
 *  PATCH /looks/:lookId applies without the upload pipeline (media
 *  replacement is verified against a finalized receipt and belongs to the
 *  composer, not a field edit). */
export interface LookEditDraft {
  title: string;
  caption: string;
  visibility: 'public' | 'followers' | 'private';
  status: 'draft' | 'published';
}

/** The honest outcome of an edit save: the PATCH committed ('saved'), the
 *  server definitively refused ('rejected'), or the response was lost after
 *  send and the result is unverified ('unconfirmed' — §37.7; retry is safe
 *  because the PATCH sets fields to values). */
export type LookEditSaveOutcome = 'saved' | 'rejected' | 'unconfirmed';

export interface UseLookDetailActionsOptions {
  look: LookApiItem | null;
  isOwner: boolean;
  currentUserId: string | undefined;
  /** The media the person is looking at, where the hero presents one slide at
   *  a time. The offer and the save are both planned for it, so the video a
   *  person keeps is the one on screen rather than always the first one. Omit
   *  it (or pass null) for a composition Look, whose media on stage is the
   *  rendered artifact the Look itself carries. */
  activeMediaSource?: PublishedVideoSource | null;
  /** Propagation seam — called with exactly the fields a confirmed edit
   *  PATCH committed, so the screen's held look reflects the new truth. */
  onLookUpdated?: (fields: Partial<LookApiItem>) => void;
}

export interface UseLookDetailActionsResult {
  overflowVisible: boolean;
  /** Haptic + open the overflow bottom sheet (header "more" button). */
  openOverflow: () => void;
  closeOverflow: () => void;
  confirmSheet: ConfirmSheetState;
  setConfirmSheet: Dispatch<SetStateAction<ConfirmSheetState>>;
  repostBusy: boolean;
  /** Whether this Look's own video can be brought onto this device. Decided by
   *  the same plan the save runs, so the row is never a promise that cannot be
   *  kept. */
  canSaveVideo: boolean;
  /** A save is in flight. The row shows it rather than pretending otherwise. */
  saveVideoBusy: boolean;
  /** The owner's edit sheet (title / caption / visibility / status). */
  editSheetVisible: boolean;
  openEditSheet: () => void;
  closeEditSheet: () => void;
  /** Persist an edit draft through PATCH /looks/:lookId — only the fields
   *  the draft changed, with an honest outcome per §37.7. */
  saveLookEdit: (draft: LookEditDraft) => Promise<LookEditSaveOutcome>;
  handleShare: () => Promise<void>;
  handleSaveVideo: () => Promise<void>;
  handleEdit: () => void;
  handleRecreate: () => void;
  handleRepost: () => Promise<void>;
  handleReport: () => void;
  handleDelete: () => void;
  handleCreatorPress: () => void;
}

/**
 * Owns the look action domain: share, save-your-own-video-to-the-device, edit
 * (owner), recreate/remix, repost with attribution, report,
 * delete-with-confirmation, creator-profile navigation, and the overflow-menu +
 * confirmation-sheet state they drive.
 */
export function useLookDetailActions({
  look,
  isOwner,
  currentUserId,
  activeMediaSource,
  onLookUpdated,
}: UseLookDetailActionsOptions): UseLookDetailActionsResult {
  const navigation = useNavigation<NavT>();
  const haptic = useHaptic();
  const { show } = useToast();
  const { t } = useAppTranslation('looks');
  const analyticsEvent = useAnalyticsEvent();

  const [overflowVisible, setOverflowVisible] = useState(false);
  const [repostBusy, setRepostBusy] = useState(false);
  const repostRunning = useRef(false);
  const [confirmSheet, setConfirmSheet] = useState<ConfirmSheetState>({
    visible: false, title: '', message: '', onConfirm: () => {} });

  const openOverflow = useCallback(() => {
    haptic.light();
    setOverflowVisible(true);
  }, [haptic]);

  const closeOverflow = useCallback(() => setOverflowVisible(false), []);

  const handleShare = useCallback(async () => {
    haptic.light();
    if (look) {
      analyticsEvent.share('look', look.id, { surface: 'look_detail', ownerId: look.creatorId });
    }
    try {
      await Share.share({
        title: t('hooks.shareTitle'),
        message: look?.caption
          ? t('hooks.shareMessageCaption', { caption: look.caption, id: look?.id })
          : t('hooks.shareMessage', { id: look?.id }) });
    } catch {
      // Share failed or was dismissed — no feedback needed unless it's a real error
    }
  }, [haptic, look, t, analyticsEvent]);

  // Getting the creator's own video back onto their device. The row is offered
  // only when the plan right here accepts the Look, and the outcome is whatever
  // the pipeline reports — never what the button implied.
  //
  // The sheet stays open while the file is fetched, so the row's "Saving…" is
  // something the person can actually see; it closes when the work settles,
  // because the toast lives in the app tree (components/Toast.tsx) and a
  // native Modal presents above it — an outcome announced behind the sheet is
  // an outcome nobody reads.
  const [saveVideoBusy, setSaveVideoBusy] = useState(false);
  // A ref, not the busy state: two presses in the same batch read the same
  // stale state, and a state-only guard let a second download start. That was
  // measured here, not assumed. The state is for the row; the ref is the gate.
  const saveVideoRunning = useRef(false);
  // The media on screen when the hero shows one slide at a time; otherwise the
  // Look's own published media. The plan is read once to decide whether the row
  // exists and once again to do the work, from the same value, so a row can
  // only ever be pressed when the file it implies is the file the plan names.
  const saveSource: PublishedVideoSource | null = activeMediaSource ?? look;
  const canSaveVideo = planPublishedVideoSave(saveSource, isOwner).ok;

  const handleSaveVideo = useCallback(async () => {
    const plan = planPublishedVideoSave(saveSource, isOwner);
    if (!look || !plan.ok) return; // a guard, not a message: the row is not there
    if (saveVideoRunning.current) return; // one save at a time

    saveVideoRunning.current = true;
    haptic.light();
    setSaveVideoBusy(true);
    try {
      const extension = /\.(mp4|mov|m4v)(\?|#|$)/i.exec(plan.uri)?.[1]?.toLowerCase() ?? 'mp4';
      const result = await savePublishedFileToDevice({
        uri: plan.uri,
        fileName: `thryft-look-${look.id}.${extension}`,
      });
      if (result.ok) {
        haptic.medium();
        show(t('hooks.savedCameraRoll'), 'success');
        return;
      }
      if (result.cause === 'permission_denied') {
        show(t('hooks.allowPhotoAccess'), 'info');
        return;
      }
      if (result.cause === 'playlist_only') {
        // Reachable only if the row and the plan ever disagree; they read the
        // same rules, so this is a backstop and it still says what happened.
        show(t('hooks.saveUnavailable'), 'info');
        return;
      }
      Sentry.captureException?.(new Error(`look video save ${result.cause}: ${result.detail ?? 'no detail'}`));
      show(t('hooks.saveFailed'), 'error');
    } catch (error) {
      Sentry.captureException?.(error);
      show(t('hooks.saveFailed'), 'error');
    } finally {
      saveVideoRunning.current = false;
      setSaveVideoBusy(false);
      setOverflowVisible(false);
    }
  }, [look, saveSource, isOwner, haptic, show, t]);

  // ── Owner's edit sheet ──
  // The overflow's "Edit look" row opens this sheet. It used to navigate to
  // the creator studio, which cannot edit a published look: the publication
  // orchestrator inserts a fresh look row and re-saving the published
  // creator document is refused (immutable) — a control that could not
  // perform its represented action (§11). The sheet edits the fields the
  // PATCH genuinely supports and propagates the confirmed result.
  const [editSheetVisible, setEditSheetVisible] = useState(false);

  const openEditSheet = useCallback(() => {
    if (!look || !isOwner) return;
    setOverflowVisible(false);
    haptic.light();
    setEditSheetVisible(true);
  }, [look, isOwner, haptic]);

  const closeEditSheet = useCallback(() => setEditSheetVisible(false), []);

  const handleEdit = openEditSheet;

  // Save the edit draft through PATCH /looks/:lookId. Only the fields the
  // draft changed are sent — an unchanged field is not re-asserted, so a
  // concurrent edit to another field cannot be clobbered by this save.
  // Outcome honesty (§37.7): a definitive 4xx is a refusal; a lost response
  // after send is unconfirmed, never a success — the draft stays on screen
  // and the retry is safe because the PATCH sets fields to values.
  const saveLookEdit = useCallback(
    async (draft: LookEditDraft): Promise<LookEditSaveOutcome> => {
      if (!look || !isOwner) return 'rejected';
      // Only the fields the PATCH genuinely edits without the upload
      // pipeline — typed as that exact subset so the diff can never widen
      // into a media field by accident.
      const payload: Partial<Pick<LookApiItem, 'title' | 'caption' | 'visibility' | 'status'>> = {};
      if (draft.title !== look.title) payload.title = draft.title;
      if (draft.caption !== look.caption) payload.caption = draft.caption;
      if (draft.visibility !== look.visibility) payload.visibility = draft.visibility;
      // The sheet's status pair is draft↔published; an archived look seeds
      // as published and is only moved by an explicit choice.
      const seedStatus = look.status === 'draft' ? 'draft' : 'published';
      if (draft.status !== seedStatus) payload.status = draft.status;
      if (Object.keys(payload).length === 0) return 'saved';

      try {
        const res = await updateLookOnApi(look.id, payload);
        if (!res.ok) return 'rejected';
        onLookUpdated?.(payload);
        return 'saved';
      } catch (error) {
        // 'client_error' is a definitive refusal (403 not-owner, 422
        // validation). Everything else after a send — 5xx, timeout, network
        // drop — is an ambiguous outcome: the write may have committed.
        const kind = classifyNetworkError(error);
        if (kind === 'client_error') return 'rejected';
        Sentry.captureException?.(error);
        return 'unconfirmed';
      }
    },
    [look, isOwner, onLookUpdated],
  );

  // Recreate — open the creator studio seeded from this look so the user can
  // build their own version from this composition. Fashion-native term for
  // the fork/derivative action — "recreate this look" is what stylists and
  // creators say, not "remix" (which reads as video/audio).
  // Available to everyone (not just owner), but requires authentication.
  const handleRecreate = useCallback(() => {
    if (!look) return;
    if (!currentUserId) {
      show(t('hooks.signInRecreate'), 'info');
      navigation.navigate('Login');
      return;
    }
    haptic.light();
    setOverflowVisible(false);
    navigation.navigate('CreatorStudio', {
      type: 'look',
      sourceDocumentId: look.id,
      sourceMode: 'remix' });
  }, [look, currentUserId, navigation, haptic, show, t]);

  // Repost — lightweight re-publish with attribution to the original creator.
  // Creates a new look owned by the reposter that references the source via
  // source_look_id. The media and tags are copied; attribution is preserved.
  const handleRepost = useCallback(async () => {
    if (!look) return;
    if (!currentUserId) {
      show(t('hooks.signInRepost'), 'info');
      navigation.navigate('Login');
      return;
    }
    if (repostRunning.current) return; // the ref is the gate; the state is the row
    if (isOwner) {
      show(t('hooks.cantRepostOwn'), 'info');
      return;
    }
    repostRunning.current = true;
    haptic.medium();
    setRepostBusy(true);
    try {
      const res = await repostLookOnApi(look.id);
      // A resolved !ok is a refused repost, not a success — say so; a silent
      // close would leave the person believing the repost landed.
      show(res.ok ? t('hooks.reposted') : t('hooks.repostFailed'), res.ok ? 'success' : 'error');
    } catch {
      show(t('hooks.repostFailed'), 'error');
    } finally {
      // The sheet carries the in-flight row, so it stays open until the result
      // is known and closes when the toast is what the person needs to read.
      repostRunning.current = false;
      setRepostBusy(false);
      setOverflowVisible(false);
    }
  }, [look, currentUserId, isOwner, haptic, show, t, navigation]);

  const handleReport = useCallback(() => {
    if (!look?.id) return;
    haptic.light();
    setOverflowVisible(false);
    // Report the content itself, not the creator — creator reporting lives
    // on their profile. The look id is the reportable UGC subject.
    navigation.navigate('Report', { type: 'ugc', ugcSubjectType: 'look', targetId: look.id });
  }, [look, navigation, haptic]);

  const handleDelete = useCallback(() => {
    if (!look || !isOwner) return;
    setOverflowVisible(false);
    setConfirmSheet({
      visible: true,
      title: t('hooks.deleteTitle'),
      message: t('hooks.deleteMessage'),
      confirmLabel: t('common:buttons.delete'),
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteLookOnApi(look.id);
          show(t('hooks.deleted'), 'success');
          navigation.goBack();
        } catch {
          show(t('hooks.deleteFailed'), 'error');
        }
      } });
  }, [look, isOwner, show, t, navigation]);

  const handleCreatorPress = useCallback(() => {
    if (!look?.creator?.id) return;
    haptic.light();
    analyticsEvent.profileVisit('look', look.id, { surface: 'look_detail', ownerId: look.creatorId });
    navigation.navigate('UserProfile', { userId: look.creator.id });
  }, [look, navigation, haptic, analyticsEvent]);

  return {
    overflowVisible,
    openOverflow,
    closeOverflow,
    confirmSheet,
    setConfirmSheet,
    repostBusy,
    canSaveVideo,
    saveVideoBusy,
    editSheetVisible,
    openEditSheet,
    closeEditSheet,
    saveLookEdit,
    handleShare,
    handleSaveVideo,
    handleEdit,
    handleRecreate,
    handleRepost,
    handleReport,
    handleDelete,
    handleCreatorPress,
  };
}
