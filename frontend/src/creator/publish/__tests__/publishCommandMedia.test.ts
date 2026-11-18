/**
 * What the publish command says about a document's media.
 *
 * Two assertions that used to live in `creator/core/projectStore/mediaReferences.test.ts`,
 * which is the test for the media-receipt pipeline — walking a document's media
 * references, and replacing a local URI with a finalized one. Reading them from there
 * meant the record layer importing the publish feature to check the feature's own
 * behaviour (`buildPublishCommand`, `humanizeUploadError`), which is the inverted edge
 * this file removes.
 *
 * The behaviour itself is the publish feature's: the receipts the media walker produced
 * are mapped into `expectedMedia` on the command the publications API receives, and an
 * upload failure is turned into the sentence a person is shown. Both were kept
 * assertion-for-assertion; only the file they live in changed, along with a fixture
 * small enough to state the case on its own.
 */
import { describe, expect, it, vi } from 'vitest';

// Same boundary stubs src/creator/publish/__tests__/publishSendFlow.test.ts uses:
// publishWorkflowShared reaches the upload pipeline, which imports the legacy Expo
// file-system/media-library entry points. Nothing here touches the filesystem.
vi.mock('expo-file-system/legacy', () => ({}));
vi.mock('expo-media-library/legacy', () => ({}));

import { createEmptyDocument, createMediaLayer } from '../../core/projectStore/composition';
import { replaceMediaReference } from '../../core/projectStore/mediaReferenceReplacement';
import { walkMediaReferences } from '../../core/projectStore/mediaReferenceWalker';
import { buildPublishCommand, humanizeUploadError } from '../publishWorkflowShared';

describe('the publish command carries the media receipts of the document it publishes', () => {
  it('maps a finalized media reference into expectedMedia, with its receipt ids', () => {
    const doc = createEmptyDocument('look');
    doc.pages[0].layers = [createMediaLayer({ uri: 'file:///overlay.png', kind: 'image' })];
    const finalized = replaceMediaReference(doc, doc.pages[0].layers[0]!.id, 'mediaUri', 'https://cdn.example/overlay.png',
      { finalizationId: 'overlay-final', mediaAssetId: 'overlay-asset' });

    // The receipt the core media walker produces is the input the command is built from;
    // this is the seam between the two features, so both sides are named here.
    expect(walkMediaReferences(finalized)).toContainEqual(expect.objectContaining({
      field: 'mediaUri', uri: 'https://cdn.example/overlay.png',
      mediaType: 'image', finalizationId: 'overlay-final', mediaAssetId: 'overlay-asset',
    }));

    const command = buildPublishCommand(finalized, {
      documentId: finalized.id, lockVersion: 1, documentHash: 'hash', headRevision: 1, updatedAt: new Date(0).toISOString(),
    }, 'light');

    expect(command.expectedMedia).toContainEqual(expect.objectContaining({
      layerId: doc.pages[0].layers[0]!.id, finalizationId: 'overlay-final', assetId: 'overlay-asset',
      mediaType: 'image', suppliedUrl: 'https://cdn.example/overlay.png',
    }));
  });
});

describe('an upload failure is said to the person in publish’s own words', () => {
  it('turns the file-size failure of a gone-local asset into the message that asks them to choose it again', () => {
    expect(humanizeUploadError('Could not determine file size. The file may be inaccessible.'))
      .toBe('This media is no longer available. Choose it again before publishing.');
  });
});
