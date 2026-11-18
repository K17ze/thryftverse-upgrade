/**
 * TemplatePickerSheets — the template browser and asset picker sheet
 * branches of PosterSheetStack. Extracted verbatim from
 * PosterSheetStack.tsx.
 */
import React from 'react';
import { CreatorTemplateBrowser } from '../../surfaces/CreatorTemplateBrowser';
import type { CreatorTemplate } from '../../core/templates';
import { CreatorAssetPicker } from '../../surfaces/CreatorAssetPicker';
import type { AssetPickerMode } from '../../shared/assetPickerModes';
import type { CreatorLayer, CreatorDocument } from '../../core/projectStore/composition';
import type { DrawingScene } from '../../tools/drawing/DrawingCompositionStage';

interface TemplatePickerSheetsProps {
  showTemplates: boolean;
  document: CreatorDocument;
  setShowTemplates: (v: boolean) => void;
  setDocument: (doc: CreatorDocument) => void;
  pickerMode: AssetPickerMode | null;
  editingLayer: CreatorLayer | null;
  drawingScene?: DrawingScene;
  handlePickerClose: () => void;
  handlePickerAddLayer: (layer: CreatorLayer) => void;
}

export function TemplatePickerSheets({
  showTemplates,
  document,
  setShowTemplates,
  setDocument,
  pickerMode,
  editingLayer,
  drawingScene,
  handlePickerClose,
  handlePickerAddLayer }: TemplatePickerSheetsProps) {
  return (
    <>
      <CreatorTemplateBrowser
        visible={showTemplates}
        documentType="poster"
        hasExistingWork={document.pages.some((p) => p.layers.length > 0)}
        onClose={() => setShowTemplates(false)}
        onApply={(template: CreatorTemplate) => {
          const doc = template.build();
          setDocument(doc);
        }}
      />
      <CreatorAssetPicker
        visible={pickerMode !== null}
        mode={pickerMode ?? 'media'}
        editingLayer={editingLayer}
        drawingScene={drawingScene}
        onClose={handlePickerClose}
        onAddLayer={handlePickerAddLayer}
      />
    </>
  );
}
