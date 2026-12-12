import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { Control } from '../theme/designTokens';

const testFile = fileURLToPath(import.meta.url);
const SRC = path.dirname(path.dirname(testFile));
const CREATOR = path.join(SRC, 'creator');

type Decl = {
  file: string;
  line: number;
  styleKey: string;
  expr: string;
  value: number;
};

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, acc);
      continue;
    }
    if (/\.tsx?$/.test(full)) acc.push(full);
  }
  return acc;
};

const resolveValue = (expression: string): number | null => {
  const control = /^Control\.(\w+)$/.exec(expression.trim());
  if (control) {
    const value = Control[control[1] as keyof typeof Control];
    return typeof value === 'number' ? value : null;
  }
  const literal = Number(expression.trim());
  return Number.isFinite(literal) ? literal : null;
};

const readCreatorMinHeights = (): Decl[] => {
  const out: Decl[] = [];
  for (const file of walk(CREATOR)) {
    const text = readFileSync(file, 'utf8');
    const rel = path.relative(SRC, file).replace(/\\/g, '/');
    // Keep this reader aligned with controlBoxContract: one style-object level,
    // and only literal/Control-token box declarations are judged.
    for (const block of text.matchAll(/(\w+):\s*\{([^{}]*)\}/g)) {
      for (const decl of block[2].matchAll(/\bminHeight:\s*([^,}]+)/g)) {
        const value = resolveValue(decl[1]);
        if (value === null) continue;
        out.push({
          file: rel,
          line: text.slice(0, block.index + decl.index).split(/\r?\n/).length,
          styleKey: block[1],
          expr: decl[1].trim(),
          value,
        });
      }
    }
  }
  return out;
};

const FLOOR_REGISTER = [
  // Existing compact chips/controls: each has a 44pt box from Control.hit;
  // this is the compact reference behaviour named by Pinterest's
  // `closeup_action_button_size` = 44dp and `anket_inline_survey_btn_height` = 44dp.
  { file: 'creator/capture/camera/CaptureToolsSheet.tsx', styleKey: 'chip', reason: 'compact timer chip; minHeight: Control.hit is the complete 44pt box' },
  { file: 'creator/capture/camera/GreenScreenSheet.tsx', styleKey: 'chip', reason: 'compact chroma-key chip; minHeight: Control.hit is the complete 44pt box' },
  { file: 'creator/capture/CreatorCameraStyles.ts', styleKey: 'reviewSaveBtn', reason: 'compact camera review action; its 44pt Control.hit box is the reference compact-control floor' },
  { file: 'creator/studio/folderOrganize/folderOrganizeStyles.ts', styleKey: 'quickChip', reason: 'compact folder chip; minHeight: Control.hit is the complete 44pt box' },
  { file: 'creator/tools/effects/AutoAdjustButton.tsx', styleKey: 'touch', reason: 'glyph/chip touch wrapper; minWidth and minHeight are both 44pt, with 4pt hitSlop' },
  { file: 'creator/tools/effects/EffectPreviewThumb.tsx', styleKey: 'touch', reason: 'glyph/chip touch wrapper; minWidth and minHeight are both 44pt' },
  { file: 'creator/tools/effects/ToneCurveEditor.tsx', styleKey: 'channelBtn', reason: 'compact channel-tab chip in the curves editor toolbar; 44pt box matches Pinterest closeup_action_button_size = 44dp' },
  { file: 'creator/tools/effects/ToneCurveEditor.tsx', styleKey: 'actionBtn', reason: 'compact editor action chip (remove point / reset); same 44pt chip family as channelBtn' },
  // These creator controls are deliberately compact. Each reaches 44pt through
  // its declared box; the advanced toggle also has hitSlop {8,8,4,4}.
  { file: 'creator/color/NumericColorFields.tsx', styleKey: 'advancedToggle', reason: 'compact toggle beside compact color chrome; 44pt box plus hitSlop top/bottom 8 and left/right 4 exceeds the 44pt floor' },
  { file: 'creator/surfaces/cropSheet/cropSheetStyles.ts', styleKey: 'ratioChip', reason: 'compact aspect-ratio chip; the declared 44pt box matches Pinterest closeup_action_button_size = 44dp and anket_inline_survey_btn_height = 44dp' },
  { file: 'creator/tools/text/InlineTextColorControls.tsx', styleKey: 'targetPill', reason: 'compact color-target pill; the declared 44pt box matches Pinterest closeup_action_button_size = 44dp and anket_inline_survey_btn_height = 44dp' },
  { file: 'creator/tools/text/InlineTextEditor.tsx', styleKey: 'fontPresetTarget', reason: 'compact font-preset target; minWidth and minHeight are both 44pt, matching Pinterest closeup_action_button_size = 44dp' },
  // Raised to the floor from below it, not kept compact: 36pt pills in the capture
  // and publish paths were the smallest commit actions in the department.
  { file: 'creator/capture/CreatorCameraStyles.ts', styleKey: 'stagingDoneBtn', reason: 'commit action of the capture staging tray; was 36pt, now the 44pt inline-control floor, growable with dynamic type' },
  { file: 'creator/surfaces/CreatorPreviewOverlay.tsx', styleKey: 'publishBtnWrap', reason: 'publish pill; was 36pt, now the 44pt inline-control floor via minHeight so the label can grow' },
  // Publish-sheet inline actions (2026-11-03, sell-flow work): each declares the
  // 44pt Control.hit box — the compact reference floor — inside a sheet whose
  // rows own the line height.
  { file: 'creator/publish/CreatorPublishStyles.ts', styleKey: 'cancelUploadBtn', reason: 'upload-cancel pill in the publish sheet; minHeight: Control.hit is the complete 44pt box' },
  { file: 'creator/publish/CreatorPublishStyles.ts', styleKey: 'saveDraftLink', reason: 'draft-save inline text action; 44pt box, the sheet rows own the line height' },
  { file: 'creator/publish/CreatorPublishStyles.ts', styleKey: 'viewLink', reason: 'link-view inline text action; same 44pt inline family as saveDraftLink' },
  { file: 'creator/shared/EntryMediaLocalizationBanner.tsx', styleKey: 'action', reason: 'inline retry text action in the import-failure banner; 44pt Control.hit box, the banner row owns the line height' },
  { file: 'creator/poster/sheetStack/CaptionsSheet.tsx', styleKey: 'autoEditInput', reason: 'single-line transcript-segment text input in the auto-caption review; 44pt Control.hit is the inline-control floor, the sheet rows own the line height' },
  // Not a control, and the only entry here that is not one. `minHeight: 0` on a
  // flex child is the overflow guard that lets that child shrink below its own
  // content instead of pushing the sheet open; it claims no touch target and
  // never claimed one. It is named here rather than excluded from the scan so a
  // second one cannot appear in a creator style file without being read first.
  // The same site is named in controlGeometryContract.test.ts's LAYOUT_FLOOR_REGISTER.
  { file: 'creator/tools/text/textEditorStyles.ts', styleKey: 'sheetContent', reason: 'flex content child of the text editor sheet; minHeight: 0 is the overflow guard, not a control box — the sheet controls name their own boxes elsewhere in this file' },
];

const registeredEntry = (decl: Decl) =>
  FLOOR_REGISTER.find((entry) => entry.file === decl.file && entry.styleKey === decl.styleKey);

describe('creator control boxes stay at the row floor', () => {
  it('has no unregistered creator minHeight below 48pt', () => {
    const open = readCreatorMinHeights().filter((decl) => decl.value < Control.row);
    const unregistered = open.filter((decl) => !registeredEntry(decl));
    console.log(
      '[creator control box] sub-48 minHeight declarations:',
      open.length,
      '\n  ' + open.map((decl) => {
        const entry = registeredEntry(decl);
        return `${entry ? '[registered]' : '[UNREGISTERED]'} ${decl.file}:${decl.line} ${decl.styleKey} minHeight: ${decl.expr} = ${decl.value}${entry ? ` — ${entry.reason}` : ''}`;
      }).join('\n  '),
    );
    expect(unregistered).toEqual([]);
  });
});
