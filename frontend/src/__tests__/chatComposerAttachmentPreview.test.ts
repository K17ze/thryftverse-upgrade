/**
 * Composer attachments must preview as thumbnails, not filename chips.
 *
 * eBay's M2M composer shows the pending attachment as a 100dp image card inside a
 * 116dp frame (`M2mDimens.attachmentOuterSize` / `attachmentImageCardSize`, decoded
 * from the shipped DEX). Ours rendered a pill with a generic image icon — the buyer
 * had no way to see *which* photo they were about to send before sending it.
 *
 * `AttachmentPreview` already carried `uri`, so the honest fix is a real thumbnail
 * with the reference frame geometry, a video affordance, and a remove target that
 * is a declared 44dp box rather than icon hitSlop.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (...parts: string[]) => readFileSync(path.join(SRC, ...parts), 'utf8');

const composerSource = read('components', 'chat', 'ChatComposerBar.tsx');
const enSource = read('i18n', 'locales', 'en.json');

describe('chat composer attachment preview', () => {
  it('uses the decoded 116dp frame with a 100dp image card', () => {
    expect(composerSource).toContain('const ATTACHMENT_FRAME_SIZE = 116;');
    expect(composerSource).toContain('const ATTACHMENT_IMAGE_SIZE = 100;');
    // The citation must survive in the source: the frame geometry is a reference
    // fact, not a number someone picked.
    expect(composerSource).toContain('attachmentOuterSize');
    expect(composerSource).toContain('attachmentImageCardSize');
  });

  it('renders the real image, not an icon placeholder', () => {
    expect(composerSource).toMatch(/<CachedImage[\s\S]{0,160}uri=\{att\.uri\}/);
    expect(composerSource).toContain('contentFit="cover"');
    expect(composerSource).toContain('style={styles.attachmentImage}');
  });

  it('marks video attachments without covering image behaviour', () => {
    expect(composerSource).toMatch(/att\.type === 'video' \? \(/);
    expect(composerSource).toContain('pointerEvents="none"');
  });

  it('the remove affordance is a declared 44dp box, not hitSlop padding', () => {
    const block = composerSource.slice(composerSource.indexOf('attachmentRemove:'));
    expect(block).toContain('width: Control.hit');
    expect(block).toContain('height: Control.hit');
    // Inside the thumbnail block there must be no icon hitSlop: the box is the
    // target, so the drawn thumbnail stays exactly 100dp.
    const renderBlock = composerSource.slice(
      composerSource.indexOf('attachments.map((att, i)'),
      composerSource.indexOf('quickReplyStrip'),
    );
    expect(renderBlock).not.toContain('hitSlop');
    expect(renderBlock).toContain('onRemoveAttachment(i)');
  });

  it('the strip is tall enough for the frame instead of clipping at chip height', () => {
    // The style carries a citation comment before the value, so allow it.
    expect(composerSource).toMatch(
      /attachmentStrip:\s*\{[\s\S]{0,320}?maxHeight: ATTACHMENT_FRAME_SIZE \+ Space\.xs/,
    );
  });

  it('the preview is announced in the buyer’s language key set', () => {
    expect(enSource).toContain('"attachmentPreviewA11y": "Attachment {{index}} preview"');
  });
});
