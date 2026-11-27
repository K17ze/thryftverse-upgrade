/**
 * PosterTopBar — the Poster composer's wiring of the shared composer
 * chrome template (creator/shared/ComposerTopBar.tsx).
 *
 * The template owns the chrome grammar — bar geometry, ghost icon
 * controls, the undo/redo pair, the primary pill, the selection-mode
 * variants, the scrim gradient and the manipulation-fade contract. This
 * component only maps Poster state and handlers onto it:
 *
 *   - Multi-select (multiSelectCount != null): Done · "N selected" · Select all
 *   - Selection (hasSelection):                Done · Undo · More
 *   - Default:                                 Back · Audio? · Save ·
 *                                              autosave · Undo · Redo | Next
 *
 * Poster's default-mode context actions — the audio mute toggle, the
 * quick-save draft ghost and the autosave affordance — are Poster
 * affordances injected through the template's contextActions slot.
 */
import React from 'react';
import type { useAnimatedStyle } from 'react-native-reanimated';
import { AppIcon } from '../../components/common/AppIcon';
import type { ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { useHaptic } from '../../hooks/useHaptic';
import type { ActiveSheet } from './useActiveSheet';
import {
  ComposerAutosaveAffordance,
  ComposerIconButton,
  ComposerTopBar,
} from '../shared/ComposerTopBar';

// ── Types ────────────────────────────────────────────────────────────

/**
 * The haptic engine returned by useHaptic.
 */
type Haptic = ReturnType<typeof useHaptic>;

export interface PosterTopBarProps {
  /** Theme colors. */
  colors: ThemeColors;
  /** Top safe-area inset (padding above the bar). */
  topInset: number;
  /** Reanimated animated opacity style — fades the chrome during manipulation. */
  chromeFadeStyle: ReturnType<typeof useAnimatedStyle>;
  /** Whether the chrome should ignore touches (layer being dragged). */
  isManipulating: boolean;
  /** Whether a layer is currently selected (switches to selection chrome). */
  hasSelection: boolean;
  isEditingText?: boolean;
  /** Haptic engine (for press feedback on Done / More / Next). */
  haptic: Haptic;
  /** Deselects the current layer (Done button). */
  selectLayer: (id: string | null) => void;
  /** Opens a mutually-exclusive sheet by name. */
  openSheet: (sheet: Exclude<ActiveSheet, null>) => void;
  /** Truthful back — offers to save draft if dirty. */
  handleBack: () => void;
  /** Whether the document has unsaved changes (drives the unsaved dot). */
  isDirty: boolean;
  /** Whether the document carries audio (music layer or video). */
  hasAudioContent: boolean;
  /** Whether the document carries any video media. */
  hasVideoContent: boolean;
  /** Toggles live audio mute on the video player. */
  handleToggleAudioMute: () => void;
  /** Whether audio is currently muted. */
  isAudioMuted: boolean;
  /** Quick-save draft with haptic + toast feedback. */
  handleQuickSaveDraft: () => void;
  /** Whether a quick-save is in flight. */
  isQuickSaving: boolean;
  /** Whether an idle-debounce autosave is in flight. */
  isAutosaving: boolean;
  /** Epoch ms of the last successful autosave, or null if never saved. */
  lastAutosaveAt: number | null;
  /** Undo with haptic feedback. */
  handleUndo: () => void;
  /** Whether undo is available. */
  canUndo: boolean;
  /** Label describing the next undo step (null if none). */
  undoLabel: string | null;
  /** Redo with haptic feedback. */
  handleRedo: () => void;
  /** Whether redo is available. */
  canRedo: boolean;
  /** Label describing the next redo step (null if none). */
  redoLabel: string | null;
  /** Number of layers in multi-select — non-null switches to multi-select chrome. */
  multiSelectCount?: number;
  /** Exits multi-select mode (Done button in multi-select chrome). */
  onExitMultiSelect?: () => void;
  /** Selects all visible layers (Select all in multi-select chrome). */
  onSelectAll?: () => void;
}

// ── Component ────────────────────────────────────────────────────────

export function PosterTopBar({
  colors,
  topInset,
  chromeFadeStyle,
  isManipulating,
  hasSelection,
  isEditingText,
  haptic,
  selectLayer,
  openSheet,
  handleBack,
  isDirty,
  hasAudioContent,
  hasVideoContent,
  handleToggleAudioMute,
  isAudioMuted,
  handleQuickSaveDraft,
  isQuickSaving,
  isAutosaving,
  lastAutosaveAt,
  handleUndo,
  canUndo,
  undoLabel,
  handleRedo,
  canRedo,
  redoLabel,
  multiSelectCount,
  onExitMultiSelect,
  onSelectAll,
}: PosterTopBarProps) {
  const { t } = useAppTranslation('creator');
  const mode = multiSelectCount != null ? 'multiSelect' : hasSelection ? 'selection' : 'default';
  const showSavedCheck = lastAutosaveAt !== null && Date.now() - lastAutosaveAt < 5000;

  return (
    <ComposerTopBar
      colors={colors}
      topInset={topInset}
      chromeFadeStyle={chromeFadeStyle}
      isManipulating={isManipulating}
      mode={mode}
      onBack={handleBack}
      isDirty={isDirty}
      contextActions={
        <>
          {/* Video/audio live mute toggle */}
          {(hasAudioContent || hasVideoContent) && (
            <ComposerIconButton
              onPress={handleToggleAudioMute}
              label={isAudioMuted ? t('composer.unmuteAudio') : t('composer.muteAudio')}
              hint={t('composer.audioMuteHint')}
            >
              <AppIcon
                name={isAudioMuted ? 'volume-mute' : 'volume-high'}
                size="standard"
                color="scrimTextPrimary"
                glyphStyle={{ opacity: isAudioMuted ? 0.7 : 1 }}
                decorative
              />
            </ComposerIconButton>
          )}

          {/* Quick Save to drafts — ghost affordance, scrim glyph only */}
          <ComposerIconButton
            onPress={handleQuickSaveDraft}
            disabled={isQuickSaving}
            busy={isAutosaving || isQuickSaving}
            style={{ opacity: isQuickSaving ? 0.5 : 1 }}
            label={t('composer.saveDraft')}
            hint={showSavedCheck ? t('composer.autosaved') : t('composer.saveDraftHint')}
          >
            <AppIcon concept="bookmark" size="standard" color="scrimTextPrimary" decorative />
            <ComposerAutosaveAffordance
              isSaving={isAutosaving}
              showSavedCheck={showSavedCheck}
              colors={colors}
            />
          </ComposerIconButton>
        </>
      }
      onUndo={handleUndo}
      canUndo={canUndo}
      undoLabel={undoLabel}
      onRedo={handleRedo}
      canRedo={canRedo}
      redoLabel={redoLabel}
      onDone={
        mode === 'multiSelect'
          ? onExitMultiSelect
          : () => { haptic.light(); selectLayer(null); }
      }
      doneHint={mode === 'multiSelect' ? t('composer.exitMultiSelectHint') : t('composer.deselectHint')}
      onOverflow={() => { haptic.light(); openSheet('overflow'); }}
      multiSelectCount={multiSelectCount}
      onSelectAll={onSelectAll ? () => { haptic.light(); onSelectAll(); } : undefined}
      primaryLabel={t('composer.next')}
      primaryHint={t('composer.nextHint')}
      primaryDisabled={isEditingText}
      onPrimary={() => { haptic.medium(); openSheet('publish'); }}
    />
  );
}
