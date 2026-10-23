/**
 * supportEvidenceContract.test.ts
 *
 * D15 (docs 121 §C.3 — eBay `AfterSalesFileListUploaderImpl`): support,
 * appeals and returns evidence is a typed per-file list — photo and PDF —
 * where each row carries a typed lifecycle (uploading → uploaded | failed)
 * and, once the upload pipeline confirms, the server-side file ids
 * (mediaAssetId / finalizationId — the `FileUploadResponse` parity). Only
 * `uploaded` rows may project into a submit payload; a failed or in-flight
 * row must never be silently promoted, and remove must never claim a
 * remote delete the backend does not expose.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { ApiRequestError } from '../lib/apiClient';
import { MediaProcessingError } from '../services/mediaUpload';
import {
  classifyEvidenceUploadError,
  createEvidenceFile,
  evidenceFileNameFromUrl,
  hasPendingEvidenceUploads,
  isEvidenceAbortError,
  isImageEvidenceUrl,
  SUPPORT_EVIDENCE_MAX_FILES,
  supportEvidenceReducer,
  uploadedEvidenceFileIds,
  uploadedEvidenceUrls,
  type SupportEvidenceFile,
} from '../services/supportEvidence';

const file = (over: Partial<SupportEvidenceFile> = {}): SupportEvidenceFile => ({
  id: over.id ?? 'f1',
  kind: 'image',
  fileName: 'photo.jpg',
  localUri: 'file:///photo.jpg',
  mimeType: 'image/jpeg',
  status: 'uploading',
  ...over,
});

describe('supportEvidenceReducer — per-file lifecycle', () => {
  it('enqueue appends uploading rows; uploaded stamps server ids + URL', () => {
    const f = file({ id: 'f1' });
    let state = supportEvidenceReducer([], { type: 'enqueue', files: [f] });
    expect(state).toHaveLength(1);
    state = supportEvidenceReducer(state, {
      type: 'uploaded',
      id: 'f1',
      fileId: 'asset_123',
      finalizationId: 'fin_9',
      publicUrl: 'https://cdn.example.com/evidence/f1.jpg',
      sizeBytes: 2048,
    });
    expect(state[0].status).toBe('uploaded');
    expect(state[0].fileId).toBe('asset_123');
    expect(state[0].finalizationId).toBe('fin_9');
    expect(state[0].publicUrl).toBe('https://cdn.example.com/evidence/f1.jpg');
    expect(state[0].sizeBytes).toBe(2048);
  });

  it('failed only lands from uploading — a confirmed row cannot regress', () => {
    const done = file({ id: 'f1', status: 'uploaded', publicUrl: 'https://x/y.jpg' });
    const state = supportEvidenceReducer([done], {
      type: 'failed',
      id: 'f1',
      error: { kind: 'server', message: 'x' },
    });
    expect(state[0].status).toBe('uploaded');
    expect(state[0].error).toBeUndefined();
  });

  it('retry revives only failed rows and clears the error', () => {
    const failed = file({ id: 'f1', status: 'failed', error: { kind: 'network', message: 'x' } });
    const uploading = file({ id: 'f2' });
    const state = supportEvidenceReducer([failed, uploading], { type: 'retry', id: 'f1' });
    expect(state[0].status).toBe('uploading');
    expect(state[0].error).toBeUndefined();
    // Retry against a non-failed row is a no-op — no silent re-upload.
    expect(
      supportEvidenceReducer(state, { type: 'retry', id: 'f2' })[1].status,
    ).toBe('uploading');
    const done = file({ id: 'f1', status: 'uploaded', publicUrl: 'https://x/y.jpg' });
    expect(
      supportEvidenceReducer([done], { type: 'retry', id: 'f1' })[0].status,
    ).toBe('uploaded');
  });

  it('remove detaches the row; clear empties the list', () => {
    const state = [file({ id: 'a' }), file({ id: 'b' })];
    expect(supportEvidenceReducer(state, { type: 'remove', id: 'a' })).toHaveLength(1);
    expect(supportEvidenceReducer(state, { type: 'clear' })).toHaveLength(0);
  });
});

describe('classifyEvidenceUploadError — the FileUploadError analog', () => {
  it('maps ApiRequestError status + payload codes onto the typed taxonomy', () => {
    expect(classifyEvidenceUploadError(
      new ApiRequestError('too big', 413, undefined),
    ).kind).toBe('too_large');
    expect(classifyEvidenceUploadError(
      new ApiRequestError('too big', 400, { code: 'FILE_TOO_LARGE' }),
    ).kind).toBe('too_large');
    expect(classifyEvidenceUploadError(
      new ApiRequestError('invalid', 422, { code: 'UPLOAD_INVALID' }),
    ).kind).toBe('unsupported_type');
    expect(classifyEvidenceUploadError(
      new ApiRequestError('denied', 403, undefined),
    ).kind).toBe('unauthorized');
    expect(classifyEvidenceUploadError(
      new ApiRequestError('boom', 500, undefined),
    ).kind).toBe('server');
    expect(classifyEvidenceUploadError(
      new ApiRequestError('offline', undefined, undefined),
    ).kind).toBe('network');
  });

  it('maps MediaProcessingError to rejected and message heuristics otherwise', () => {
    expect(
      classifyEvidenceUploadError(new MediaProcessingError('rejected', 'asset rejected')).kind,
    ).toBe('rejected');
    expect(classifyEvidenceUploadError(new Error('File too large')).kind).toBe('too_large');
    expect(classifyEvidenceUploadError(new Error('Type not supported')).kind).toBe('unsupported_type');
    expect(classifyEvidenceUploadError(new Error('Network request failed')).kind).toBe('network');
    expect(classifyEvidenceUploadError(new Error('media corrupted')).kind).toBe('rejected');
    expect(classifyEvidenceUploadError(new Error('???')).kind).toBe('unknown');
  });

  it('isEvidenceAbortError recognises caller-initiated aborts', () => {
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    expect(isEvidenceAbortError(abort)).toBe(true);
    expect(isEvidenceAbortError(new Error('other'))).toBe(false);
  });
});

describe('submit projections — only server-confirmed rows leave the client', () => {
  const list = [
    file({ id: 'up', status: 'uploaded', publicUrl: 'https://cdn/x.jpg', fileId: 'asset_1' }),
    file({ id: 'pend', status: 'uploading' }),
    file({ id: 'fail', status: 'failed', error: { kind: 'server', message: 'x' } }),
    file({ id: 'finOnly', status: 'uploaded', publicUrl: 'https://cdn/y.pdf', finalizationId: 'fin_2' }),
  ];

  it('uploadedEvidenceUrls returns verified URLs only', () => {
    expect(uploadedEvidenceUrls(list)).toEqual([
      'https://cdn/x.jpg',
      'https://cdn/y.pdf',
    ]);
  });

  it('uploadedEvidenceFileIds returns server ids — mediaAssetId, else finalizationId', () => {
    expect(uploadedEvidenceFileIds(list)).toEqual(['asset_1', 'fin_2']);
  });

  it('hasPendingEvidenceUploads gates submit on in-flight rows', () => {
    expect(hasPendingEvidenceUploads(list)).toBe(true);
    expect(hasPendingEvidenceUploads([list[0], list[3]])).toBe(false);
  });

  it('the product cap matches the tightest evidence contract (5)', () => {
    expect(SUPPORT_EVIDENCE_MAX_FILES).toBe(5);
  });
});

describe('evidence display + input helpers', () => {
  it('isImageEvidenceUrl keeps PDFs out of image renderers', () => {
    expect(isImageEvidenceUrl('https://cdn/e/p.jpg')).toBe(true);
    expect(isImageEvidenceUrl('https://cdn/e/p.HEIC?sig=1')).toBe(true);
    expect(isImageEvidenceUrl('https://cdn/e/receipt.pdf')).toBe(false);
    expect(isImageEvidenceUrl('https://cdn/e/noext')).toBe(false);
  });

  it('evidenceFileNameFromUrl strips the presign uuid prefix', () => {
    expect(
      evidenceFileNameFromUrl('https://cdn/evidence/u1/123e4567-e89b-42d3-a456-426614174000_receipt.pdf'),
    ).toBe('receipt.pdf');
    expect(evidenceFileNameFromUrl('https://cdn/evidence/u1/plain.jpg?x=1')).toBe('plain.jpg');
  });

  it('createEvidenceFile builds an uploading row preserving picker metadata', () => {
    const row = createEvidenceFile({
      kind: 'document',
      localUri: 'file:///doc.pdf',
      fileName: 'doc.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 99,
    });
    expect(row.status).toBe('uploading');
    expect(row.kind).toBe('document');
    expect(row.id).toContain('evidence');
    // A row born before upload carries no server id — ids are earned.
    expect(row.fileId).toBeUndefined();
    expect(row.publicUrl).toBeUndefined();
  });
});

const readSrc = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('D15 wiring guards — real endpoint, real consumers', () => {
  it('evidence upload routes through the real presign→PUT→finalize pipeline under the evidence scope', () => {
    const src = readSrc('../services/supportEvidence.ts');
    expect(src).toContain("from './mediaUpload'");
    expect(src).toContain('uploadMedia(');
    // The evidence folder constant — documents and photos share it.
    expect(src).toContain("'evidence'");
  });

  it('the claims surfaces mount the typed file list through the shared hook', () => {
    // What this guard exists for: no claims surface hand-rolls its own file picker, and none of
    // them hands the server a row the upload pipeline has not confirmed. Two of the three mount
    // the shared list directly. The order-support flow composes it through the section that
    // decides what a claim needs as evidence by return reason or ticket topic
    // (components/support/OrderSupportEvidenceSection.tsx:158), and the screen's own comment at
    // OrderSupportScreen.tsx:514-517 says that is deliberate — the screen passes the hook result
    // to the section at OrderSupportScreen.tsx:519-523. Checking for a direct mount there fails
    // on code that is more correct than the assertion, so the guard follows the chain each
    // surface actually takes and fails if any link in it is removed.
    for (const surface of [
      { file: '../screens/AppealScreen.tsx', via: null as string | null },
      { file: '../components/orders/ReturnCaseActions.tsx', via: null as string | null },
      {
        file: '../screens/OrderSupportScreen.tsx',
        via: '../components/support/OrderSupportEvidenceSection.tsx',
      },
    ]) {
      const src = readSrc(surface.file);
      expect(src, surface.file).toContain('useSupportEvidenceFiles');
      if (surface.via) {
        expect(src, `${surface.file} renders the shared evidence section`).toContain('<OrderSupportEvidenceSection');
        expect(src, `${surface.file} hands the section its upload state`).toContain('evidence={evidence}');
        const composed = readSrc(surface.via);
        expect(composed, surface.via).toContain('SupportEvidenceFileList');
        expect(composed, `${surface.via} types what it is handed`).toContain('UseSupportEvidenceFilesResult');
      } else {
        expect(src, surface.file).toContain('SupportEvidenceFileList');
      }
    }
  });

  it('submit reads the verified projections — never a localUri or unconfirmed row', () => {
    const appeal = readSrc('../screens/AppealScreen.tsx');
    expect(appeal).toMatch(/uploaded(Urls|FileIds)/);
    // No surface may hand picker URIs to the server contract.
    expect(appeal).not.toMatch(/evidenceUrls.*localUri/);
  });
});
