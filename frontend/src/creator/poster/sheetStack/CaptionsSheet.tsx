/**
 * CaptionsSheet — manual caption cues for the active frame.
 *
 * A caption cue is an ordinary text layer flagged `payload.isCaption`
 * (legacy `caption_` ids count too) whose visibility window lives in
 * `layer.timeRange` — absolute timeline ms. This sheet is the authoring
 * surface for that record: it lists the active page's cues through
 * `listDocumentCaptionCues`, and every mutation goes through the pure
 * `composition/captionCues` module, committed once per user action via
 * `commitDocument` (add/remove/split — whole-document transforms) or
 * `updateLayerOnPage` (text/timing/highlight patches — one history entry
 * per save, never per keystroke).
 *
 * Truthfulness: two authoring paths live here. Manual cues are typed and
 * timed by the user. Auto captions run the server speech-to-text pipeline
 * (`useAutoCaptions` → POST /creator/documents/:id/transcriptions) and
 * apply the returned timed cues through the same cue ops — every phase
 * renders real server state, and every failure branch has honest copy.
 *
 * The sheet reads the editing session through `useCreatorSelector` (the
 * CreatorLayersSheet pattern) so it stays prop-light: the only inputs it
 * cannot derive are the sheet chrome padding and the live playhead that
 * seeds a new cue's default window.
 */
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { shallow } from 'zustand/shallow';
import {
  Control,
  FontFamily,
  HitSlop,
  Radius,
  Space,
  Stroke,
} from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { SheetScrollView as ScrollView } from '../../shared/SheetScrollView';
import { GlassSheet } from '../GlassSheet';
import {
  CAPTION_CUE_MAX_TEXT_LENGTH,
  addCaptionCueToDocument,
  captionCueTextUpdates,
  captionCueTimingUpdates,
  captionHighlightUpdates,
  defaultCaptionCueTimeRange,
  highlightModeFor,
  isCaptionTextLayer,
  listDocumentCaptionCues,
  normalizeCaptionCueRange,
  removeCaptionCueFromDocument,
  splitCaptionCueInDocument,
  splitCaptionText,
  type CaptionCue,
  type CaptionTimeRange,
  type HighlightMode,
  type TextLayer,
} from '../../core/projectStore/composition';
import { pageSpanMs, pageStartMsById } from '../../core/projectStore/composition/timelineDocOps';
import { formatTimecode } from '../../core/playback/timecode';
import { useCreatorSelector, type CreatorContextValue } from '../../core/session/CreatorContext';
import {
  useAutoCaptions,
  type AutoCaptionFailureReason,
} from './useAutoCaptions';

// ── Props ────────────────────────────────────────────────────────────

export interface CaptionsSheetProps {
  /** Bottom safe-area padding for the sheet body (insets.bottom + Space.sm). */
  sheetPaddingBottom: number;
  /** Closes the sheet — the same callback every sibling sheet receives. */
  onClose: () => void;
  /** Live playhead in absolute timeline ms — seeds a new cue's window. */
  playheadMs: number;
}

/** What the in-sheet editor is authoring: a brand-new cue at the playhead,
 *  or edits to an existing one. */
type EditTarget = { kind: 'add' } | { kind: 'edit'; cue: CaptionCue };

// ── Selector slices (module scope — stable identities for useCreatorSelector) ──

const selectCaptionsState = (v: CreatorContextValue) => ({
  document: v.document,
  activePageIndex: v.activePageIndex,
});
const selectCaptionsOps = (v: CreatorContextValue) => ({
  commitDocument: v.commitDocument,
  updateLayerOnPage: v.updateLayerOnPage,
  selectLayer: v.selectLayer,
  setDocument: v.setDocument,
});

/** Honest, per-reason copy for every way the auto-caption flow can end.
 *  Every key exists in the catalog — no branch renders a generic failure. */
const AUTO_FAILURE_KEY: Record<AutoCaptionFailureReason, string> = {
  unavailable: 'captions.autoFailedUnavailable',
  receiptMissing: 'captions.autoFailedReceiptMissing',
  receiptMismatch: 'captions.autoFailedReceiptMismatch',
  notReady: 'captions.autoFailedNotReady',
  mediaUnavailable: 'captions.autoFailedMediaUnavailable',
  forbidden: 'captions.autoFailedForbidden',
  notFound: 'captions.autoFailedNotFound',
  providerFailed: 'captions.autoFailedProvider',
  network: 'captions.autoFailedNetwork',
  noVideo: 'captions.autoFailedNoVideo',
  conflict: 'captions.autoFailedConflict',
  noPlaceableCues: 'captions.autoFailedNoPlaceable',
};

// ── Helpers ──────────────────────────────────────────────────────────

/** Absolute ms → the seconds field the timing inputs edit ("2.5"). */
function msToField(ms: number): string {
  return String(Math.round(ms) / 1000);
}

/** Seconds field → absolute ms, or null when empty/unparseable. */
function fieldToMs(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const seconds = Number(trimmed);
  if (!Number.isFinite(seconds)) return null;
  return Math.round(seconds * 1000);
}

// ── Component ────────────────────────────────────────────────────────

export function CaptionsSheet({ sheetPaddingBottom, onClose, playheadMs }: CaptionsSheetProps) {
  const { document, activePageIndex } = useCreatorSelector(selectCaptionsState, shallow);
  const { commitDocument, updateLayerOnPage, selectLayer, setDocument } = useCreatorSelector(selectCaptionsOps, shallow);
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');

  const page = document.pages[activePageIndex];

  // Cues on the ACTIVE page only — a cue's timing bounds are its own
  // page's window, so mixing pages in one editor would lie about ranges.
  const cues = useMemo(
    () => listDocumentCaptionCues(document).filter((cue) => cue.pageIndex === activePageIndex),
    [document, activePageIndex],
  );

  // The active page's absolute timeline window — the bounds every cue
  // range is clamped into, and the fallback window an untimed cue resolves to.
  const pageStartMs = useMemo(() => {
    if (!page) return 0;
    return pageStartMsById(document).get(page.id) ?? 0;
  }, [document, page]);
  const pageEndMs = page ? pageStartMs + pageSpanMs(page) : pageStartMs;
  const pageBounds = useMemo(
    () => ({ minMs: pageStartMs, maxMs: pageEndMs }),
    [pageStartMs, pageEndMs],
  );

  // The window a new cue would occupy at the current playhead — seeds the
  // add editor's timing fields. Null on a degenerate page (no span): the
  // add affordance is hidden rather than authoring an unplayable cue.
  const addRange = useMemo(
    () => defaultCaptionCueTimeRange(pageStartMs, pageEndMs, playheadMs),
    [pageStartMs, pageEndMs, playheadMs],
  );

  // ── Edit state ─────────────────────────────────────────────────────
  // One in-sheet editor serves both flows: 'add' commits through
  // addCaptionCueToDocument, 'edit' patches the existing cue. Draft text
  // and timing stay local until Save so a history entry is earned once
  // per user action — never per keystroke.
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [draftText, setDraftText] = useState('');
  const [draftStart, setDraftStart] = useState('');
  const [draftEnd, setDraftEnd] = useState('');

  /** Resolve the cue's CURRENT layer by id — the document may have moved
   *  since the editor opened (undo, autosave merge), so patches are built
   *  against fresh state, never the open-time snapshot. */
  const freshCueLayer = useCallback(
    (layerId: string): TextLayer | null => {
      const layer = page?.layers.find((l) => l.id === layerId);
      return layer && isCaptionTextLayer(layer) ? layer : null;
    },
    [page],
  );

  const openAddEditor = useCallback(() => {
    if (!addRange) return;
    haptic.light();
    setDraftText('');
    setDraftStart(msToField(addRange.startMs));
    setDraftEnd(msToField(addRange.endMs));
    setEditing({ kind: 'add' });
  }, [addRange, haptic]);

  const openEditEditor = useCallback((cue: CaptionCue) => {
    if (cue.layer.locked) return;
    haptic.light();
    setDraftText(cue.layer.payload.text);
    // Seed inside the page bounds: a stored range that drifted outside its
    // page's window opens pre-clamped, so the first save heals it.
    const seed = normalizeCaptionCueRange(cue.startMs, cue.endMs, pageBounds)
      ?? { startMs: cue.startMs, endMs: cue.endMs };
    setDraftStart(msToField(seed.startMs));
    setDraftEnd(msToField(seed.endMs));
    setEditing({ kind: 'edit', cue });
  }, [haptic, pageBounds]);

  const closeEditor = useCallback(() => {
    Keyboard.dismiss();
    setEditing(null);
  }, []);

  // ── Save ───────────────────────────────────────────────────────────
  const parsedStartMs = fieldToMs(draftStart);
  const parsedEndMs = fieldToMs(draftEnd);
  const parsedRange: CaptionTimeRange | null =
    parsedStartMs != null && parsedEndMs != null
      ? normalizeCaptionCueRange(parsedStartMs, parsedEndMs, pageBounds)
      : null;
  const trimmedDraft = draftText.trim();
  const canSave = editing != null
    && trimmedDraft.length > 0
    && parsedRange != null;
  const showTimingError = editing != null && parsedRange == null;

  const handleSave = useCallback(() => {
    if (!editing || !canSave || !parsedRange) return;
    const text = trimmedDraft.slice(0, CAPTION_CUE_MAX_TEXT_LENGTH);
    if (editing.kind === 'add') {
      const result = addCaptionCueToDocument(document, activePageIndex, {
        text,
        timeRange: parsedRange,
      });
      if (!result) {
        haptic.warning();
        return;
      }
      commitDocument(result.document, t('history.addCaption'));
      // Same convention as addLayer: the new layer is selected so the
      // rail offers its tools once the sheet closes.
      selectLayer(result.layerId);
      haptic.medium();
    } else {
      const cue = editing.cue;
      const layer = freshCueLayer(cue.layer.id);
      if (!layer) {
        setEditing(null);
        return;
      }
      const textPatch = captionCueTextUpdates(layer, text);
      const timingPatch = captionCueTimingUpdates(layer, parsedRange, pageBounds);
      // The two patches touch disjoint keys (payload vs timeRange), so a
      // single merged patch commits text + timing as ONE history entry.
      const patch: Partial<TextLayer> = { ...(textPatch ?? {}), ...(timingPatch ?? {}) };
      if (textPatch == null && timingPatch == null) {
        haptic.light(); // nothing changed — no history earned
      } else {
        updateLayerOnPage(cue.pageIndex, cue.layer.id, patch, t('history.editCaption'));
        haptic.medium();
      }
    }
    Keyboard.dismiss();
    setEditing(null);
  }, [editing, canSave, parsedRange, trimmedDraft, document, activePageIndex, pageBounds, freshCueLayer, commitDocument, updateLayerOnPage, selectLayer, haptic, t]);

  // ── Cue actions ────────────────────────────────────────────────────
  const handleDeleteCue = useCallback((cue: CaptionCue) => {
    if (cue.layer.locked) return;
    const next = removeCaptionCueFromDocument(document, cue.pageIndex, cue.layer.id);
    if (!next) {
      haptic.warning();
      return;
    }
    commitDocument(next, t('history.deleteCaption'));
    haptic.heavy();
    if (editing?.kind === 'edit' && editing.cue.layer.id === cue.layer.id) {
      setEditing(null);
    }
  }, [document, editing, commitDocument, haptic, t]);

  const handleSplitCue = useCallback(() => {
    if (editing?.kind !== 'edit') return;
    const cue = editing.cue;
    const next = splitCaptionCueInDocument(document, cue.pageIndex, cue.layer.id);
    if (!next) {
      haptic.warning();
      return;
    }
    commitDocument(next, t('history.splitCaption'));
    haptic.medium();
    Keyboard.dismiss();
    setEditing(null);
  }, [editing, document, commitDocument, haptic]);

  // ── Edit-view derived state ────────────────────────────────────────
  const editCue = editing?.kind === 'edit' ? editing.cue : null;
  const editLayer = editCue ? freshCueLayer(editCue.layer.id) : null;
  const currentHighlight: HighlightMode = editLayer
    ? highlightModeFor(editLayer.payload)
    : 'semi';
  const canSplit = editCue != null
    && editLayer != null
    && !editLayer.locked
    && splitCaptionText(editLayer.payload.text).length >= 2;

  const highlightOptions: { mode: HighlightMode; label: string; a11y: string }[] = [
    { mode: 'none', label: t('captions.highlightNone'), a11y: t('captions.highlightNoneA11y') },
    { mode: 'semi', label: t('captions.highlightSemi'), a11y: t('captions.highlightSemiA11y') },
    { mode: 'solid', label: t('captions.highlightSolid'), a11y: t('captions.highlightSolidA11y') },
  ];

  const handleHighlight = useCallback((mode: HighlightMode) => {
    if (!editCue) return;
    haptic.selection();
    const layer = freshCueLayer(editCue.layer.id);
    if (!layer) return;
    const patch = captionHighlightUpdates(layer, mode);
    if (!patch) return; // already active — the module earns no history
    updateLayerOnPage(editCue.pageIndex, editCue.layer.id, patch, t('history.editCaption'));
  }, [editCue, freshCueLayer, updateLayerOnPage, haptic, t]);

  const handleDeleteFromEditor = useCallback(() => {
    if (editCue) handleDeleteCue(editCue);
  }, [editCue, handleDeleteCue]);

  // ── Auto captions (server speech-to-text) ──────────────────────────
  const autoCaptionsContext = useMemo(
    () => ({ document, activePageIndex, commitDocument, setDocument }),
    [document, activePageIndex, commitDocument, setDocument],
  );
  const historyAddAutoLabel = t('history.addAutoCaptions');
  const autoCaptions = useAutoCaptions(autoCaptionsContext, historyAddAutoLabel);

  // ── Render ─────────────────────────────────────────────────────────
  const renderCueRow = (cue: CaptionCue) => {
    const locked = cue.layer.locked;
    const hidden = cue.layer.hidden;
    return (
      <View
        key={cue.layer.id}
        style={[styles.cueRow, { borderTopColor: colors.borderSubtle, opacity: hidden ? 0.55 : 1 }]}
      >
        <View style={styles.cueContent}>
          <Text
            style={[styles.cueText, { color: colors.textPrimary }]}
            numberOfLines={2}
          >
            {cue.layer.payload.text}
          </Text>
          <Text style={[styles.cueMeta, { color: colors.textMuted }]}>
            {formatTimecode(cue.startMs)} – {formatTimecode(cue.endMs)}
            {cue.timed ? '' : ` · ${t('captions.wholeFrame')}`}
            {hidden ? ` · ${t('captions.hiddenTag')}` : ''}
          </Text>
        </View>
        {locked ? (
          <View
            style={styles.cueAction}
            accessibilityLabel={t('captions.lockedA11y')}
            accessibilityHint={t('captions.lockedHint')}
          >
            <AppIcon concept="lock" size="standard" color="textMuted" decorative />
          </View>
        ) : (
          <>
            <AnimatedPressable
              onPress={() => openEditEditor(cue)}
              style={styles.cueAction}
              hitSlop={HitSlop.around(Control.hit)}
              accessibilityLabel={t('captions.editA11y', { text: cue.layer.payload.text })}
              accessibilityHint={t('captions.editHint')}
              accessibilityRole="button"
            >
              <AppIcon concept="edit" size="standard" color="textSecondary" decorative />
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => handleDeleteCue(cue)}
              style={styles.cueAction}
              hitSlop={HitSlop.around(Control.hit)}
              accessibilityLabel={t('captions.deleteA11y', { text: cue.layer.payload.text })}
              accessibilityHint={t('captions.deleteHint')}
              accessibilityRole="button"
            >
              <AppIcon concept="delete" size="standard" color="dangerText" decorative />
            </AnimatedPressable>
          </>
        )}
      </View>
    );
  };

  // ── Auto-caption section ────────────────────────────────────────────
  // Flat utility row above the manual cue list: one hairline-separated
  // block, no card chrome. Every non-idle phase renders its honest server
  // state — busy shows the live phase, ready previews the transcript, and
  // every failure branch has dedicated copy (AUTO_FAILURE_KEY).
  const renderAutoCaptions = () => {
    const p = autoCaptions.phase;
    if (p.tag === 'idle') {
      return (
        <AnimatedPressable
          onPress={() => { haptic.light(); void autoCaptions.generate(); }}
          style={[styles.autoRow, { borderTopColor: colors.borderSubtle }]}
          accessibilityLabel={t('captions.autoA11y')}
          accessibilityHint={t('captions.autoHint')}
          accessibilityRole="button"
        >
          <AppIcon concept="sparkle" size="standard" color="brand" decorative />
          <View style={styles.autoRowText}>
            <Text style={[styles.autoTitle, { color: colors.textPrimary }]}>
              {t('captions.autoTitle')}
            </Text>
            <Text style={[styles.autoMeta, { color: colors.textMuted }]}>
              {t('captions.autoHint')}
            </Text>
          </View>
        </AnimatedPressable>
      );
    }
    if (p.tag === 'preparing' || p.tag === 'saving' || p.tag === 'transcribing') {
      const label = p.tag === 'preparing'
        ? t('captions.autoUploading')
        : p.tag === 'saving'
          ? t('captions.autoSaving')
          : `${t('captions.autoTranscribing')} · ${formatTimecode(autoCaptions.elapsedSeconds * 1000)}`;
      return (
        <View
          style={[styles.autoRow, { borderTopColor: colors.borderSubtle }]}
          accessibilityLiveRegion="polite"
        >
          <ActivityIndicator size="small" color={colors.brand} />
          <Text style={[styles.autoMeta, { color: colors.textSecondary }]}>
            {label}
          </Text>
        </View>
      );
    }
    if (p.tag === 'ready') {
      const draft = autoCaptions.draftCues ?? [];
      return (
        <View style={[styles.autoRow, { borderTopColor: colors.borderSubtle }]}>
          <Text style={[styles.autoTitle, { color: colors.textPrimary }]}>
            {t('captions.autoReady', { count: String(draft.length) })}
          </Text>
          <Text style={[styles.autoMeta, { color: colors.textMuted }]}>
            {t('captions.autoEditNote')}
          </Text>
          {draft.map((cue, index) => (
            <View key={cue.id} style={styles.autoEditRow}>
              <Text style={[styles.autoPreviewTime, { color: colors.textMuted }]}>
                {formatTimecode(cue.startMs)}
              </Text>
              <TextInput
                style={[styles.autoEditInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
                value={cue.text}
                onChangeText={(text) => autoCaptions.editDraftCue(index, text)}
                maxLength={CAPTION_CUE_MAX_TEXT_LENGTH}
                placeholder={t('captions.autoSegmentPlaceholder')}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={t('captions.autoSegmentTextA11y', { index: String(index + 1), count: String(draft.length) })}
                accessibilityHint={t('captions.autoSegmentTextHint')}
              />
            </View>
          ))}
          {autoCaptions.edited && (
            <AnimatedPressable
              onPress={autoCaptions.discardDraftEdits}
              style={styles.autoTextBtn}
              accessibilityLabel={t('captions.autoResetEditsA11y')}
              accessibilityRole="button"
            >
              <Text style={[styles.autoMeta, { color: colors.textSecondary }]}>
                {t('captions.autoResetEdits')}
              </Text>
            </AnimatedPressable>
          )}
          <AnimatedPressable
            onPress={() => { if (!autoCaptions.canApply) return; haptic.medium(); autoCaptions.apply(); }}
            disabled={!autoCaptions.canApply}
            style={[styles.autoAddBtn, { backgroundColor: colors.brand }, !autoCaptions.canApply && { opacity: 0.45 }]}
            accessibilityLabel={t('captions.autoAddA11y', { count: String(draft.length) })}
            accessibilityRole="button"
            accessibilityState={{ disabled: !autoCaptions.canApply }}
          >
            <Text style={[styles.saveBtnText, { color: colors.textInverse }]}>
              {t('captions.autoAdd', { count: String(draft.length) })}
            </Text>
          </AnimatedPressable>
          <AnimatedPressable
            onPress={autoCaptions.reset}
            style={styles.autoTextBtn}
            accessibilityLabel={t('captions.autoDiscardA11y')}
            accessibilityRole="button"
          >
            <Text style={[styles.autoMeta, { color: colors.textSecondary }]}>
              {t('captions.autoDiscard')}
            </Text>
          </AnimatedPressable>
        </View>
      );
    }
    if (p.tag === 'applied') {
      return (
        <View
          style={[styles.autoRow, { borderTopColor: colors.borderSubtle }]}
          accessibilityLiveRegion="polite"
        >
          <AppIcon concept="check" size="standard" color="textSecondary" decorative />
          <Text style={[styles.autoMeta, { color: colors.textSecondary }]}>
            {t('captions.autoApplied', { count: String(p.count) })}
          </Text>
          <AnimatedPressable
            onPress={autoCaptions.reset}
            style={styles.autoTextBtn}
            accessibilityRole="button"
            accessibilityLabel={t('captions.doneA11y')}
          >
            <Text style={[styles.autoMeta, { color: colors.textMuted }]}>
              {t('captions.autoDone')}
            </Text>
          </AnimatedPressable>
        </View>
      );
    }
    if (p.tag === 'unavailable') {
      return (
        <View style={[styles.autoRow, { borderTopColor: colors.borderSubtle }]}>
          <Text style={[styles.autoMeta, { color: colors.textMuted }]}>
            {t('captions.autoFailedUnavailable')}
          </Text>
        </View>
      );
    }
    // failed
    return (
      <View style={[styles.autoRow, { borderTopColor: colors.borderSubtle }]}>
        <Text style={[styles.autoMeta, { color: colors.dangerText }]}>
          {t(AUTO_FAILURE_KEY[p.reason])}
        </Text>
        <View style={styles.autoFailActions}>
          {p.canRetry && (
            <AnimatedPressable
              onPress={() => { haptic.light(); void autoCaptions.generate(); }}
              style={styles.autoTextBtn}
              accessibilityLabel={t('captions.autoRetryA11y')}
              accessibilityRole="button"
            >
              <AppIcon concept="refresh" size={IconSize.sm} color="textSecondary" decorative />
              <Text style={[styles.autoMeta, { color: colors.textSecondary }]}>
                {t('captions.autoRetry')}
              </Text>
            </AnimatedPressable>
          )}
          <AnimatedPressable
            onPress={autoCaptions.reset}
            style={styles.autoTextBtn}
            accessibilityRole="button"
            accessibilityLabel={t('captions.autoDismissA11y')}
          >
            <Text style={[styles.autoMeta, { color: colors.textMuted }]}>
              {t('captions.autoDismiss')}
            </Text>
          </AnimatedPressable>
        </View>
      </View>
    );
  };

  const renderList = () => (
    <View style={styles.listBody}>
      {renderAutoCaptions()}
      {addRange != null && (
        <AnimatedPressable
          onPress={openAddEditor}
          style={[styles.addRow, { backgroundColor: colors.surfaceAlt }]}
          accessibilityLabel={t('captions.addA11y')}
          accessibilityHint={t('captions.addHint')}
          accessibilityRole="button"
        >
          <AppIcon concept="add" size="standard" color="brand" decorative />
          <Text style={[styles.addLabel, { color: colors.textPrimary }]}>
            {t('captions.add')}
          </Text>
          <Text style={[styles.addTime, { color: colors.textMuted }]}>
            {formatTimecode(playheadMs)}
          </Text>
        </AnimatedPressable>
      )}
      {cues.length === 0 ? (
        <View style={styles.emptyState}>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            {t('captions.empty')}
          </Text>
          <Text style={[styles.emptySubtext, { color: colors.textMuted }]}>
            {t('captions.emptyHint')}
          </Text>
        </View>
      ) : (
        cues.map(renderCueRow)
      )}
      <View style={{ height: Space.sm }} />
    </View>
  );

  const renderEditor = () => (
    <View style={styles.editorBody}>
      <AnimatedPressable
        onPress={closeEditor}
        style={styles.backRow}
        hitSlop={HitSlop.around(Control.hit)}
        accessibilityLabel={t('captions.backA11y')}
        accessibilityHint={t('captions.backHint')}
        accessibilityRole="button"
      >
        <AppIcon name="chevron-back" size={IconSize.lg} color="textSecondary" decorative />
        <Text style={[styles.backLabel, { color: colors.textSecondary }]}>
          {t('captions.title')}
        </Text>
      </AnimatedPressable>

      <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
        {t('captions.textLabel')}
      </Text>
      <TextInput
        style={[styles.textInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        value={draftText}
        onChangeText={setDraftText}
        multiline
        maxLength={CAPTION_CUE_MAX_TEXT_LENGTH}
        placeholder={t('captions.textPlaceholder')}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={t('captions.textA11y')}
        accessibilityHint={t('captions.textHint')}
      />

      <View style={styles.timingRow}>
        <View style={styles.timingCell}>
          <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
            {t('captions.startLabel')}
          </Text>
          <TextInput
            style={[styles.timeInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
            value={draftStart}
            onChangeText={setDraftStart}
            keyboardType="decimal-pad"
            returnKeyType="done"
            onSubmitEditing={() => Keyboard.dismiss()}
            accessibilityLabel={t('captions.startA11y')}
            accessibilityHint={t('captions.timingHint')}
          />
        </View>
        <View style={styles.timingCell}>
          <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
            {t('captions.endLabel')}
          </Text>
          <TextInput
            style={[styles.timeInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
            value={draftEnd}
            onChangeText={setDraftEnd}
            keyboardType="decimal-pad"
            returnKeyType="done"
            onSubmitEditing={() => Keyboard.dismiss()}
            accessibilityLabel={t('captions.endA11y')}
            accessibilityHint={t('captions.timingHint')}
          />
        </View>
      </View>
      <Text style={[styles.timingHint, { color: showTimingError ? colors.dangerText : colors.textMuted }]}>
        {showTimingError
          ? t('captions.timingInvalid')
          : `${t('captions.timingHint')} · ${t('captions.allowedRange', {
              start: formatTimecode(pageStartMs),
              end: formatTimecode(pageEndMs),
            })}`}
      </Text>

      {editCue && editLayer && (
        <>
          <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
            {t('captions.highlightLabel')}
          </Text>
          <View style={styles.highlightRow}>
            {highlightOptions.map((option) => {
              const active = currentHighlight === option.mode;
              return (
                <AnimatedPressable
                  key={option.mode}
                  onPress={() => handleHighlight(option.mode)}
                  style={[styles.highlightBtn, { backgroundColor: colors.surfaceAlt }, active && { backgroundColor: colors.brand }]}
                  accessibilityLabel={option.a11y}
                  accessibilityHint={t('captions.highlightHint')}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.highlightText, { color: active ? colors.textInverse : colors.textPrimary }]}>
                    {option.label}
                  </Text>
                </AnimatedPressable>
              );
            })}
          </View>

          {canSplit && (
            <AnimatedPressable
              onPress={handleSplitCue}
              style={styles.secondaryBtn}
              accessibilityLabel={t('captions.splitA11y')}
              accessibilityHint={t('captions.splitHint')}
              accessibilityRole="button"
            >
              <AppIcon name="cut-outline" size={IconSize.md} color="textPrimary" decorative />
              <Text style={[styles.secondaryBtnText, { color: colors.textPrimary }]}>
                {t('captions.splitCues')}
              </Text>
            </AnimatedPressable>
          )}

          <AnimatedPressable
            onPress={handleDeleteFromEditor}
            style={styles.secondaryBtn}
            accessibilityLabel={t('captions.deleteCueA11y')}
            accessibilityHint={t('captions.deleteCueHint')}
            accessibilityRole="button"
          >
            <AppIcon concept="delete" size={IconSize.md} color="dangerText" decorative />
            <Text style={[styles.secondaryBtnText, { color: colors.dangerText }]}>
              {t('captions.deleteCue')}
            </Text>
          </AnimatedPressable>
        </>
      )}

      <AnimatedPressable
        onPress={handleSave}
        disabled={!canSave}
        style={[styles.saveBtn, { backgroundColor: colors.brand }, !canSave && { opacity: 0.45 }]}
        accessibilityLabel={editing?.kind === 'add' ? t('captions.addA11y') : t('captions.saveA11y')}
        accessibilityHint={editing?.kind === 'add' ? t('captions.addHint') : t('captions.saveHint')}
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSave }}
      >
        <Text style={[styles.saveBtnText, { color: colors.textInverse }]}>
          {editing?.kind === 'add' ? t('captions.add') : t('captions.save')}
        </Text>
      </AnimatedPressable>
      <View style={{ height: Space.sm }} />
    </View>
  );

  return (
    <GlassSheet
      title={t('captions.title')}
      onClose={onClose}
      doneHint={t('captions.doneHint')}
      paddingBottom={sheetPaddingBottom}
      maxHeight={0.7}
    >
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {editing ? renderEditor() : renderList()}
      </ScrollView>
    </GlassSheet>
  );
}

// ── Styles ───────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  listBody: {
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smMd,
    minHeight: Control.row,
    paddingHorizontal: Space.md,
    borderRadius: Radius.lg,
    marginBottom: Space.sm,
  },
  addLabel: {
    flex: 1,
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.body.size,
  },
  addTime: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
    fontVariant: ['tabular-nums'],
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: Space.xl,
    gap: Space.sm,
    paddingHorizontal: Space.lg,
  },
  emptyText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    textAlign: 'center',
  },
  emptySubtext: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.meta.size,
    textAlign: 'center',
  },
  autoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Space.smMd,
    paddingVertical: Space.smMd,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  autoRowText: {
    flex: 1,
    gap: Space.xxs,
  },
  autoTitle: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.body.size,
  },
  autoMeta: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.meta.size,
  },
  autoEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    width: '100%',
  },
  autoPreviewTime: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
    fontVariant: ['tabular-nums'],
    width: 64,
  },
  autoEditInput: {
    flex: 1,
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.body.size,
    borderWidth: Stroke.standard,
    borderRadius: Radius.md,
    paddingHorizontal: Space.smMd,
    minHeight: Control.hit,
  },
  autoAddBtn: {
    width: '100%',
    height: Control.row,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.lg,
    marginTop: Space.xs,
  },
  autoTextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    // A real tappable action (Discard/Retry/Dismiss) declares the row box —
    // it never borrows the 44pt floor for a control it draws.
    minHeight: Control.row,
    justifyContent: 'center',
  },
  autoFailActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    width: '100%',
  },
  cueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smMd,
    borderTopWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row,
  },
  cueContent: {
    flex: 1,
    gap: Space.xxs,
  },
  cueText: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
  },
  cueMeta: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
    fontVariant: ['tabular-nums'],
  },
  cueAction: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center',
  },
  editorBody: {
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    minHeight: Control.row,
    alignSelf: 'flex-start',
  },
  backLabel: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.body.size,
  },
  fieldLabel: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.label.size,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
    marginTop: Space.smMd,
    marginBottom: Space.xs,
  },
  textInput: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.body.size,
    borderWidth: Stroke.standard,
    borderRadius: Radius.lg,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smMd,
    minHeight: Control.hit * 2,
    textAlignVertical: 'top',
  },
  timingRow: {
    flexDirection: 'row',
    gap: Space.md,
  },
  timingCell: {
    flex: 1,
  },
  timeInput: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.bodyStrong.size,
    borderWidth: Stroke.standard,
    borderRadius: Radius.lg,
    paddingHorizontal: Space.md,
    height: Control.hit,
    fontVariant: ['tabular-nums'],
  },
  timingHint: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.meta.size,
    marginTop: Space.xs,
  },
  highlightRow: {
    flexDirection: 'row',
    gap: Space.xs,
  },
  highlightBtn: {
    flex: 1,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.md,
  },
  highlightText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.meta.size,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    minHeight: Control.row,
    marginTop: Space.sm,
    borderRadius: Radius.lg,
  },
  secondaryBtnText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.body.size,
  },
  saveBtn: {
    height: Control.row,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.lg,
    marginTop: Space.md,
  },
  saveBtnText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
  },
});

export default CaptionsSheet;
