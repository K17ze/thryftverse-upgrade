/**
 * LookTopBar — the Look composer's wiring of the shared composer chrome
 * template (creator/shared/ComposerTopBar.tsx).
 *
 * The template owns the chrome grammar — bar geometry, ghost icon
 * controls, the undo/redo pair, the primary pill, the selection-mode
 * variants, the scrim gradient and the manipulation-fade contract — so
 * Look and Poster render the same chrome. This component only maps Look
 * state and handlers onto it:
 *
 *   - Multi-select (multiSelectMode): Done · "N selected" · Select all
 *   - Selection (selectedLayer):      Done · Undo · More
 *   - Default:                        Back · Save · autosave · Undo ·
 *                                     Redo | Instant cut? · Next
 *
 * The audio-mute toggle Poster carries in its contextActions slot is
 * deliberately absent here: Look media layers without a playback clock
 * render isMuted=true, so a mute control would be fake chrome.
 */
import React from 'react';
import type { useAnimatedStyle } from 'react-native-reanimated';
import { AppIcon } from '../../../components/common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorContextValue } from '../../core/session/CreatorContext';
import type { CreatorLayer, CreatorPage } from '../../core/projectStore/composition';
import {
  ComposerAutosaveAffordance,
  ComposerIconButton,
  ComposerTopBar,
} from '../../shared/ComposerTopBar';
import { useHaptic } from '../../../hooks/useHaptic';

// ── Top bar (presentational) ────────────────────────────────────────
// Extracted from LookComposerScreen — pure relocation, no changes.
export function LookTopBar({
  topInset,
  chromeFadeStyle,
  isManipulating,
  multiSelectMode,
  exitMultiSelect,
  selectedLayerIds,
  page,
  selectLayers,
  haptic,
  selectedLayer,
  selectLayer,
  setShowOverflow,
  handleBack,
  isDirty,
  handleUndo,
  canUndo,
  undoLabel,
  handleRedo,
  canRedo,
  redoLabel,
  hasMultipleMedia,
  setInstantCutVisible,
  setShowPublish,
  onQuickSaveDraft,
  isQuickSaving = false,
  autosaveStatus,
  colors }: {
  topInset: number;
  chromeFadeStyle: ReturnType<typeof useAnimatedStyle>;
  isManipulating: boolean;
  multiSelectMode: boolean;
  exitMultiSelect: () => void;
  selectedLayerIds: string[];
  page: CreatorPage;
  selectLayers: CreatorContextValue['selectLayers'];
  haptic: ReturnType<typeof useHaptic>;
  selectedLayer: CreatorLayer | null;
  selectLayer: CreatorContextValue['selectLayer'];
  setShowOverflow: (show: boolean) => void;
  handleBack: () => void;
  isDirty: boolean;
  handleUndo: () => void;
  canUndo: boolean;
  undoLabel: string | null;
  handleRedo: () => void;
  canRedo: boolean;
  redoLabel: string | null;
  hasMultipleMedia: boolean;
  setInstantCutVisible: React.Dispatch<React.SetStateAction<boolean>>;
  setShowPublish: (show: boolean) => void;
  /** Quick-save draft with haptic + toast feedback — the same ghost
   *  save affordance Poster carries. Optional so the chrome degrades
   *  cleanly where no save path is wired. */
  onQuickSaveDraft?: () => void;
  /** Whether a quick-save is in flight. */
  isQuickSaving?: boolean;
  /** Creator-context autosave status — drives the quiet spinner. */
  autosaveStatus?: CreatorContextValue['autosaveStatus'];
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  const { t } = useAppTranslation('creator');
  const mode = multiSelectMode ? 'multiSelect' : selectedLayer ? 'selection' : 'default';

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
          {/* Quick Save to drafts — ghost affordance, scrim glyph only,
              the same control Poster shows in the same slot. */}
          {onQuickSaveDraft ? (
            <ComposerIconButton
              onPress={onQuickSaveDraft}
              disabled={isQuickSaving}
              style={{ opacity: isQuickSaving ? 0.5 : 1 }}
              label={t('composer.saveDraft')}
              hint={t('composer.saveDraftHint')}
            >
              <AppIcon concept="bookmark" size="standard" color="scrimTextPrimary" decorative />
            </ComposerIconButton>
          ) : null}

          {/* Subtle autosave indicator — spinner while a save is in
              flight. Look's autosave status carries no timestamp, so the
              transient "saved" check is a Poster-only refinement. */}
          <ComposerAutosaveAffordance
            isSaving={autosaveStatus === 'saving'}
            colors={colors}
          />
        </>
      }
      onUndo={handleUndo}
      canUndo={canUndo}
      undoLabel={undoLabel}
      onRedo={handleRedo}
      canRedo={canRedo}
      redoLabel={redoLabel}
      onDone={
        multiSelectMode
          ? exitMultiSelect
          : () => { haptic.light(); selectLayer(null); }
      }
      doneHint={multiSelectMode ? t('composer.exitMultiSelectHint') : t('composer.deselectHint')}
      onOverflow={() => { haptic.light(); setShowOverflow(true); }}
      multiSelectCount={selectedLayerIds.length}
      onSelectAll={() => {
        haptic.light();
        // Select all visible layers
        const visible = (page?.layers ?? []).filter((l) => !l.hidden);
        selectLayers(visible.map((l) => l.id));
      }}
      trailingActions={
        hasMultipleMedia ? (
          <ComposerIconButton
            onPress={() => { haptic.light(); setInstantCutVisible(true); }}
            label={t('composer.instantCut')}
            hint={t('composer.instantCutHint')}
          >
            <AppIcon name="flash-outline" size="standard" color="scrimTextPrimary" decorative />
          </ComposerIconButton>
        ) : null
      }
      primaryLabel={t('composer.next')}
      primaryHint={t('composer.nextHint')}
      onPrimary={() => { haptic.medium(); setShowPublish(true); }}
    />
  );
}
