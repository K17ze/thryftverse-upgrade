import React from 'react';
import type { CreatorContextValue } from '../../core/session/CreatorContext';
import type { CreatorDocument, CreatorLayer, CreatorPage, CreatorBackground } from '../../core/projectStore/composition';
import { layerTypeLabel } from '../../shared/layerUtils';
import { CreatorPreviewOverlay } from '../../surfaces/CreatorPreviewOverlay';
import { CreatorLayersSheet } from '../../surfaces/CreatorLayersSheet';
import { CreatorPublishSheet } from '../../publish/CreatorPublishSheet';
import { InstantCutSheet } from '../../surfaces/InstantCutSheet';
import { CreatorSettingsSheet } from '../../surfaces/CreatorSettingsSheet';
import { HelpShortcutsSheet } from '../../surfaces/HelpShortcutsSheet';
import { BackgroundSheet } from '../BackgroundSheet';
import { AIEffectBrowserSheet } from '../../tools/effects/AIEffectBrowserSheet';
import { AccessibilityMoveSheet } from '../../surfaces/AccessibilityMoveSheet';
import { AccessibilityZOrderSheet, type ZOrderLayer } from '../../surfaces/AccessibilityZOrderSheet';
import { AccessibilityTransformSheet } from '../../surfaces/AccessibilityTransformSheet';
import { CreatorTemplateBrowser } from '../../surfaces/CreatorTemplateBrowser';
import { CreatorCropSheet } from '../../surfaces/CreatorCropSheet';
import { buildCropCommit, cropSourceHasAlpha } from '../../surfaces/cropSheet/cropSheetShared';
import { CreatorCutoutSheet } from '../CreatorCutoutSheet';
import { CutoutPreviewSheet } from '../../surfaces/CutoutPreviewSheet';
import type { CutoutResult } from '../../core/cutout/CutoutService';
import {
  buildCutoutStickerLayer,
  cutoutContentAspect,
} from '../../core/cutout/cutoutSticker';
import {
  CreatorColorPicker,
  toHexString,
  type CreatorColor,
} from '../../color';
import { textFillFor } from '../../core/projectStore/composition';
import { CreatorAssetPicker } from '../../surfaces/CreatorAssetPicker';
import type { AssetPickerMode } from '../../shared/assetPickerModes';
import { ConfirmationSheet } from '../../../components/ConfirmationSheet';
import type { CreatorTemplate } from '../../core/templates';
import type { LayoutId } from '../../canvas/layout/layoutTypes';
import type { LookEditorState } from '../lookEditorState';
import { useHaptic } from '../../../hooks/useHaptic';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { SheetContainer } from '../../shared/CreatorAnimations';

// ── Sheets host (presentational) ────────────────────────────────────
// Extracted from LookComposerScreen — pure relocation, no changes.
// Renders every sheet / overlay / picker driven by the editor state
// machine and the screen's local target state. Only the state values and
// callbacks already in scope are passed in; no hooks, no new behavior.

type ConfirmSheetState = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  variant?: 'default' | 'danger';
  onConfirm: () => void;
};

export function LookSheetHost({
  state,
  setShowPreview,
  setShowPublish,
  setShowLayers,
  setShowSettings,
  setShowHelp,
  setShowTemplates,
  setShowBackground,
  setShowAIEffects,
  setShowA11yMove,
  setShowA11yZOrder,
  setShowA11yTransform,
  editingLookId,
  instantCutVisible,
  setInstantCutVisible,
  mediaAssetUris,
  handleLayoutSelect,
  document,
  mediaLayers,
  updateCanvas,
  applyTemplateDocument,
  activeAIEffectId,
  effectsSourceUri,
  handleAIEffectApply,
  handleAIEffectRemove,
  selectedLayerId,
  selectedLayer,
  updateLayer,
  updateLayerLive,
  page,
  reorderLayer,
  cropTarget,
  setCropTarget,
  cutoutTarget,
  setCutoutTarget,
  cutoutPreviewTarget,
  setCutoutPreviewTarget,
  showTextColorPicker,
  setShowTextColorPicker,
  colorRecents,
  commitRecentColor,
  haptic,
  pickerMode,
  editingLayer,
  setPickerMode,
  setEditingLayer,
  swapLookAsset,
  addLayer,
  addLookMedia,
  confirmSheet,
  setConfirmSheet }: {
  state: LookEditorState;
  setShowPreview: (show: boolean) => void;
  setShowPublish: (show: boolean) => void;
  setShowLayers: (show: boolean) => void;
  setShowSettings: (show: boolean) => void;
  setShowHelp: (show: boolean) => void;
  setShowTemplates: (show: boolean) => void;
  setShowBackground: (show: boolean) => void;
  setShowAIEffects: (show: boolean) => void;
  setShowA11yMove: (show: boolean) => void;
  setShowA11yZOrder: (show: boolean) => void;
  setShowA11yTransform: (show: boolean) => void;
  editingLookId: string | null;
  instantCutVisible: boolean;
  setInstantCutVisible: React.Dispatch<React.SetStateAction<boolean>>;
  mediaAssetUris: string[];
  handleLayoutSelect: (id: LayoutId) => void;
  document: CreatorDocument;
  mediaLayers: CreatorLayer[];
  updateCanvas: CreatorContextValue['updateCanvas'];
  applyTemplateDocument: CreatorContextValue['applyTemplateDocument'];
  activeAIEffectId: React.ComponentProps<typeof AIEffectBrowserSheet>['initialEffectId'];
  effectsSourceUri: React.ComponentProps<typeof AIEffectBrowserSheet>['sourceImageUri'];
  handleAIEffectApply: React.ComponentProps<typeof AIEffectBrowserSheet>['onApply'];
  handleAIEffectRemove: React.ComponentProps<typeof AIEffectBrowserSheet>['onRemove'];
  selectedLayerId: string | null;
  selectedLayer: CreatorLayer | null;
  updateLayer: CreatorContextValue['updateLayer'];
  /** Live (non-history) layer mutation — drag previews must not fill the
   *  undo stack; the picker's onCommit pushes the single undoable edit. */
  updateLayerLive: CreatorContextValue['updateLayerLive'];
  page: CreatorPage;
  reorderLayer: CreatorContextValue['reorderLayer'];
  cropTarget: CreatorLayer | null;
  setCropTarget: React.Dispatch<React.SetStateAction<CreatorLayer | null>>;
  cutoutTarget: CreatorLayer | null;
  setCutoutTarget: React.Dispatch<React.SetStateAction<CreatorLayer | null>>;
  cutoutPreviewTarget: CreatorLayer | null;
  setCutoutPreviewTarget: React.Dispatch<React.SetStateAction<CreatorLayer | null>>;
  showTextColorPicker: boolean;
  /** Required: the hosted colour surface has a Done control, and a hosted
   *  surface without its owner's setter has a close control that does nothing. */
  setShowTextColorPicker: (show: boolean) => void;
  colorRecents: React.ComponentProps<typeof CreatorColorPicker>['recents'];
  commitRecentColor: NonNullable<React.ComponentProps<typeof CreatorColorPicker>['onCommitRecent']>;
  haptic: ReturnType<typeof useHaptic>;
  pickerMode: AssetPickerMode | null;
  editingLayer: CreatorLayer | null;
  setPickerMode: React.Dispatch<React.SetStateAction<AssetPickerMode | null>>;
  setEditingLayer: React.Dispatch<React.SetStateAction<CreatorLayer | null>>;
  swapLookAsset: CreatorContextValue['swapLookAsset'];
  addLayer: CreatorContextValue['addLayer'];
  addLookMedia: CreatorContextValue['addLookMedia'];
  confirmSheet: ConfirmSheetState;
  setConfirmSheet: React.Dispatch<React.SetStateAction<ConfirmSheetState>>;
}) {
  const { t } = useAppTranslation('creator');
  return (
    <>
      {/* ── Sheets ─────────────────────────────────────────────────── */}
      {state.mode.type === 'previewing' && (
        <CreatorPreviewOverlay
          visible={true}
          onClose={() => setShowPreview(false)}
          onPublish={() => {
            setShowPreview(false);
            setShowPublish(true);
          }}
        />
      )}
      <CreatorLayersSheet visible={state.mode.type === 'arrangingLayers'} onClose={() => setShowLayers(false)} />
      <CreatorPublishSheet visible={state.mode.type === 'publishing'} onClose={() => setShowPublish(false)} editingLookId={editingLookId ?? undefined} />

      {/* ── Instant Cut sheet (Snapchat Quick Cut equivalent) ── */}
      {/* One-tap auto-compose + publish path. Opens from the source tray
          when the user has 2+ media assets selected. */}
      <InstantCutSheet
        visible={instantCutVisible}
        assetUris={mediaAssetUris}
        onClose={() => setInstantCutVisible(false)}
        onPublish={(layoutId) => {
          // Commit the user's selected layout to the document before
          // entering the publish flow — otherwise the choice is silently
          // discarded (the sheet only previews, it never applies).
          handleLayoutSelect(layoutId as LayoutId);
          setInstantCutVisible(false);
          setShowPublish(true);
        }}
        onOpenEditor={(layoutId) => {
          // Commit the selected layout so the full composer opens with the
          // user's Instant Cut choice already applied to the canvas.
          handleLayoutSelect(layoutId as LayoutId);
          setInstantCutVisible(false);
        }}
      />
      <CreatorSettingsSheet visible={state.mode.type === 'settings'} onClose={() => setShowSettings(false)} />
      <HelpShortcutsSheet visible={state.mode.type === 'help'} onClose={() => setShowHelp(false)} />
      {/* ── Background picker sheet ────────────────────────────────── */}
      {/* Bottom sheet for picking the canvas background (solid, gradient,
          blurred photo, or image). On confirm, commits the selected
          background to document.canvas.background via updateCanvas. */}
      <BackgroundSheet
        visible={state.mode.type === 'background'}
        currentBackground={document.canvas.background}
        mediaLayers={mediaLayers}
        onConfirm={(bg: CreatorBackground) => {
          updateCanvas({ background: bg });
          setShowBackground(false);
        }}
        onClose={() => setShowBackground(false)}
      />
      {/* ── AI Effects browser sheet ───────────────────────────────── */}
      {/* Bottom sheet for browsing and applying photo effects from
          the AIEffectRegistry. Each effect is a composed stack of real
          Skia render nodes. When applied, the effect is stored as a
          filter node in the selected media layer's effect stack. */}
      <AIEffectBrowserSheet
        visible={state.mode.type === 'aiEffects'}
        initialEffectId={activeAIEffectId}
        sourceImageUri={effectsSourceUri}
        onApply={handleAIEffectApply}
        onRemove={handleAIEffectRemove}
        onClose={() => setShowAIEffects(false)}
      />
      {/* ── Accessibility sheets (drag alternatives) ────────────────── */}
      {/* Per spec 09: keyboard/button-based alternatives for users who
          cannot perform drag gestures. onMove wires to updateLayer;
          onReorder wires to reorderLayer. */}
      <AccessibilityMoveSheet
        visible={state.mode.type === 'a11yMove'}
        layerId={selectedLayerId}
        position={selectedLayer ? { x: selectedLayer.x, y: selectedLayer.y } : null}
        onClose={() => setShowA11yMove(false)}
        onMove={(x, y) => {
          if (selectedLayerId) updateLayer(selectedLayerId, { x, y }, t('composer.history.moveObject'));
        }}
      />
      <AccessibilityZOrderSheet
        visible={state.mode.type === 'a11yZOrder'}
        layers={(page?.layers ?? []).map((l) => ({
          id: l.id,
          label: layerTypeLabel(l.type, 'look'),
          locked: l.locked,
          zIndex: l.zIndex })) as ZOrderLayer[]}
        selectedLayerId={selectedLayerId}
        onClose={() => setShowA11yZOrder(false)}
        onReorder={(layerId, direction) => reorderLayer(layerId, direction)}
      />
      {/* Pinch/rotate alternative: button-driven scale + rotation. */}
      <AccessibilityTransformSheet
        visible={state.mode.type === 'a11yTransform'}
        layerId={selectedLayerId}
        transform={
          selectedLayer
            ? { scale: selectedLayer.scale, rotation: selectedLayer.rotation }
            : null
        }
        onClose={() => setShowA11yTransform(false)}
        onTransform={(scale, rotation) => {
          if (selectedLayerId) {
            updateLayer(selectedLayerId, { scale, rotation }, t('composer.history.resizeRotateObject'));
          }
        }}
      />
      <CreatorTemplateBrowser
        visible={state.mode.type === 'choosingTemplate'}
        documentType="look"
        hasExistingWork={document.pages.some((p) => p.layers.length > 0)}
        onClose={() => setShowTemplates(false)}
        onApply={(template: CreatorTemplate) => {
          // Undoable + persisted: a template is an edit, not a draft load.
          applyTemplateDocument(template.build(), t('composer.history.applyTemplate'));
        }}
      />
      {/* In-canvas crop overlay — non-destructive crop handles rendered
          directly over the canvas (spec 07 §6, spec 04 §1). The
          composition remains visible while the user adjusts the crop. */}
      {/* Crop sheet — legacy fallback for aspect-ratio crop (kept as
          fallback per spec — not removed). */}
      {cropTarget && cropTarget.type === 'media' && cropTarget.payload.mediaType !== 'video' && (
        <CreatorCropSheet
          visible={!!cropTarget}
          imageUri={cropTarget.payload.mediaUri}
          focalPoint={cropTarget.payload.focalPoint}
          preserveAlpha={cropSourceHasAlpha(cropTarget)}
          onClose={() => setCropTarget(null)}
          onCropComplete={(result) => {
            // cropTarget is the snapshot taken when the sheet opened; commit
            // against the live layer so concurrent edits are not clobbered.
            const live = document.pages.flatMap((p) => p.layers).find((l) => l.id === cropTarget.id);
            const target = live?.type === 'media' ? live : cropTarget;
            updateLayer(target.id, buildCropCommit(target, result, document.canvas.aspectRatio), t('composer.history.cropMedia'));
            setCropTarget(null);
          }}
        />
      )}
      {/* Crop sheet — manual rectangular cropping as a real visual operation.
          Per spec 10: if high-quality removal is unavailable, keep the
          original media rectangle. NEVER pretend a cutout succeeded.
          The CreatorCutoutSheet handles this truthfully — it only calls
          onCutoutComplete with a real result URI. */}
      {cutoutTarget && cutoutTarget.type === 'media' && (
        <CreatorCutoutSheet
          visible={!!cutoutTarget}
          imageUri={cutoutTarget.payload.mediaUri}
          onClose={() => setCutoutTarget(null)}
          onCutoutComplete={(newUri) => {
            if (cutoutTarget && cutoutTarget.type === 'media') {
              // Replace the media layer's URI with the crop result.
              // The crop sheet only calls this with a real processed URI.
              updateLayer(cutoutTarget.id, {
                type: 'media',
                payload: {
                  ...cutoutTarget.payload,
                  mediaUri: newUri,
                  contentFit: 'contain' } });
            }
            setCutoutTarget(null);
          }}
        />
      )}
      {/* True cutout preview sheet — brush mask editor plus the server
          auto-candidate rail when the backend advertises it.
          On confirm, the cutout pastes as its own sticker entity — a
          new media layer carrying the original URI + maskRef, sized to
          the kept region (Snap scissor-tool parity, doc 121 §A.7). The
          source layer is left untouched, so the sticker is fully
          non-destructive. Poster documents can't host a second media
          layer, so they keep apply-in-place (CropCutoutSheets). */}
      {cutoutPreviewTarget && cutoutPreviewTarget.type === 'media' && (
        <CutoutPreviewSheet
          visible={!!cutoutPreviewTarget}
          imageUri={cutoutPreviewTarget.payload.mediaUri}
          onClose={() => setCutoutPreviewTarget(null)}
          onConfirm={(result: CutoutResult) => {
            if (cutoutPreviewTarget && cutoutPreviewTarget.type === 'media') {
              const maskRef = result.maskRef;
              addLayer(buildCutoutStickerLayer(result, {
                contentAspect:
                  cutoutContentAspect(result.bounds ?? null) ?? undefined,
                fallbackAspect:
                  maskRef?.maskWidth && maskRef.maskHeight
                    ? maskRef.maskWidth / maskRef.maskHeight
                    : undefined,
              }));
            }
            setCutoutPreviewTarget(null);
          }}
        />
      )}
      {/* ── Text color picker sheet ────────────────────────────────── */}
      {selectedLayer && selectedLayer.type === 'text' && (
        <SheetContainer
          visible={showTextColorPicker}
          onClose={() => setShowTextColorPicker?.(false)}
          maxHeight={0.85}
          title={t('composer.textColorPicker.title')}
          doneHint={t('composer.textColorPicker.doneHint')}
        >
          <CreatorColorPicker
            color={textFillFor(selectedLayer.payload)}
            onChange={(c: CreatorColor) => {
              // Live preview only — SV/hue/alpha drags fire onChange per
              // tick; routing them through updateLayer pushed one undo
              // entry per frame. onCommit below owns the single history
              // entry for the finished pick.
              updateLayerLive(selectedLayer.id, {
                type: 'text',
                payload: {
                  ...selectedLayer.payload,
                  fill: c,
                  textColor: toHexString(c),
                },
              });
            }}
            onCommit={(c: CreatorColor) => {
              updateLayer(selectedLayer.id, {
                type: 'text',
                payload: {
                  ...selectedLayer.payload,
                  fill: c,
                  textColor: toHexString(c),
                },
              }, t('composer.history.changeTextColor'));
              commitRecentColor(c);
              haptic.light();
            }}
            mode="expanded"
            expanded={true}
            recents={colorRecents}
            onCommitRecent={commitRecentColor}
            accessibilityLabel={t('composer.textColorPicker.label')}
            accessibilityHint={t('composer.textColorPicker.hint')}
            style={{ flexShrink: 1 }}
          />
        </SheetContainer>
      )}
      <CreatorAssetPicker
        visible={pickerMode !== null}
        mode={pickerMode ?? 'media'}
        editingLayer={editingLayer}
        drawingScene={page ? { document, page } : undefined}
        onClose={() => { setPickerMode(null); setEditingLayer(null); }}
        onAddLayer={(layer) => {
          if (editingLayer) {
            // Editing existing layer — for media, use swapLookAsset to
            // preserve position (stable position when replacing media
            // per spec 10). For other types, update in place.
            if (editingLayer.type === 'media' && layer.type === 'media') {
              swapLookAsset(editingLayer.id, {
                mediaUri: layer.payload.mediaUri,
                mediaType: layer.payload.mediaType,
                contentFit: layer.payload.contentFit,
                // A picker layer may carry `null` for "no duration"; the swap
                // contract's optional field is `undefined`, so normalise here
                // rather than widening the store's media contract.
                videoDurationMs: layer.payload.videoDurationMs ?? undefined });
            } else if (editingLayer.type === 'product' && layer.type === 'product') {
              // Link/change item — update the product layer in place
              updateLayer(editingLayer.id, layer, t('history.changeItem'));
            } else {
              updateLayer(editingLayer.id, layer, t('history.editObject'));
            }
          } else if (layer.type === 'media') {
            // Picker URIs are transient grants (content://, ph://) —
            // localize before the layer enters the document or it
            // reopens as a blank cell (same grammar as entry seeding).
            addLookMedia(layer);
          } else {
            addLayer(layer);
          }
        }}
      />
      {confirmSheet.visible && (
        <ConfirmationSheet
          visible={true}
          onDismiss={() => setConfirmSheet((s) => ({ ...s, visible: false }))}
          title={confirmSheet.title}
          message={confirmSheet.message}
          confirmLabel={confirmSheet.confirmLabel ?? t('controls.confirmLabel')}
          variant={confirmSheet.variant ?? 'default'}
          onConfirm={() => { confirmSheet.onConfirm(); setConfirmSheet((s) => ({ ...s, visible: false })); }}
        />
      )}
    </>
  );
}
