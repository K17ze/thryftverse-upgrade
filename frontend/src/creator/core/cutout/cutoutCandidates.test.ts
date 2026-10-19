import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('../../../services/aiPhotoEnhancementApi', () => {
  class EnhancementCapabilityError extends Error {
    readonly code = 'capability_unavailable';
    readonly reason: string;
    constructor(reason = 'no_provider_configured') {
      super('AI photo enhancement is not available.');
      this.name = 'EnhancementCapabilityError';
      this.reason = reason;
    }
  }
  return {
    EnhancementCapabilityError,
    fetchEnhancementCapability: vi.fn(),
    applyEnhancement: vi.fn(),
  };
});

import {
  fetchEnhancementCapability,
  applyEnhancement,
  EnhancementCapabilityError,
} from '../../../services/aiPhotoEnhancementApi';
import {
  probeCutoutProvider,
  requestCutoutCandidate,
  selectCutoutOperation,
  cutoutErrorCode,
  CutoutProviderError,
} from './cutoutCandidates';
import type { EnhancementOption } from '../../../services/aiPhotoEnhancementApi';

const BG_REMOVAL: EnhancementOption = {
  id: 'op-background-removal',
  label: 'Background removal',
  description: '',
  type: 'background_removal',
  riskTier: 'B',
};

const AUTO_CROP: EnhancementOption = {
  id: 'op-auto-crop',
  label: 'Auto crop',
  description: '',
  type: 'auto_crop',
  riskTier: 'A',
};

const mockFetch = vi.mocked(fetchEnhancementCapability);
const mockApply = vi.mocked(applyEnhancement);

beforeEach(() => {
  vi.resetAllMocks();
});

describe('selectCutoutOperation', () => {
  it('picks the background_removal operation the server advertised', () => {
    expect(selectCutoutOperation([AUTO_CROP, BG_REMOVAL])).toBe(BG_REMOVAL);
  });

  it('returns null when no cutout-capable operation exists', () => {
    expect(selectCutoutOperation([AUTO_CROP])).toBeNull();
    expect(selectCutoutOperation([])).toBeNull();
  });
});

describe('probeCutoutProvider', () => {
  it('is available with the operation id when the backend advertises it', async () => {
    mockFetch.mockResolvedValue({
      available: true,
      reason: null,
      policyVersion: '1',
      operations: [BG_REMOVAL],
      generatedAt: 'now',
    });
    const probe = await probeCutoutProvider();
    expect(probe.available).toBe(true);
    expect(probe.operationId).toBe('op-background-removal');
    expect(probe.reason).toBeNull();
  });

  it('is unavailable when the capability says so (fail-closed)', async () => {
    mockFetch.mockResolvedValue({
      available: false,
      reason: 'no_provider_configured',
      policyVersion: '1',
      operations: [],
      generatedAt: 'now',
    });
    const probe = await probeCutoutProvider();
    expect(probe.available).toBe(false);
    expect(probe.operationId).toBeNull();
    expect(probe.reason).toBe('no_provider_configured');
  });

  it('is unavailable when the capability lacks a background_removal op', async () => {
    mockFetch.mockResolvedValue({
      available: true,
      reason: null,
      policyVersion: '1',
      operations: [AUTO_CROP],
      generatedAt: 'now',
    });
    const probe = await probeCutoutProvider();
    expect(probe.available).toBe(false);
    expect(probe.reason).toBe('no_cutout_operation');
  });

  it('fails closed when the probe throws', async () => {
    mockFetch.mockRejectedValue(new Error('offline'));
    const probe = await probeCutoutProvider();
    expect(probe.available).toBe(false);
    expect(probe.reason).toBe('probe_failed');
  });
});

describe('requestCutoutCandidate', () => {
  it('returns the candidate URI and provenance on success', async () => {
    mockApply.mockResolvedValue({
      id: 'r1',
      originalUri: 'file:///src.jpg',
      enhancedUri: 'https://cdn.example/candidate.png',
      appliedOperationLabel: 'Background removal',
      appliedAt: 'now',
      jobId: 'job-1',
      provenance: {
        jobId: 'job-1',
        provider: 'photoroom',
        modelVersion: null,
        policyVersion: '1',
        disclosureType: 'ai_assisted',
        c2paManifestRef: null,
        operations: ['op-background-removal'],
      },
    });
    const res = await requestCutoutCandidate('file:///src.jpg', 'op-background-removal');
    expect(res.uri).toBe('https://cdn.example/candidate.png');
    expect(res.provenance.provider).toBe('photoroom');
    expect(mockApply).toHaveBeenCalledWith('file:///src.jpg', 'op-background-removal');
  });

  it('throws an attributed CutoutProviderError on capability rejection', async () => {
    mockApply.mockRejectedValue(new EnhancementCapabilityError('no_provider_configured'));
    await expect(
      requestCutoutCandidate('file:///src.jpg', 'op-background-removal'),
    ).rejects.toMatchObject({
      name: 'CutoutProviderError',
      code: 'unavailable',
      source: 'media-enhancement',
    });
  });

  it('maps job failures to the rejected code', async () => {
    mockApply.mockRejectedValue(new Error('Enhancement failed: provider_error'));
    await expect(
      requestCutoutCandidate('file:///src.jpg', 'op-background-removal'),
    ).rejects.toMatchObject({ code: 'rejected' });
  });
});

describe('cutoutErrorCode', () => {
  it('passes through CutoutProviderError codes', () => {
    expect(cutoutErrorCode(new CutoutProviderError('network', 'x'))).toBe('network');
  });
  it('maps capability errors to unavailable', () => {
    expect(cutoutErrorCode(new EnhancementCapabilityError())).toBe('unavailable');
  });
  it('maps unknown throws to network', () => {
    expect(cutoutErrorCode('boom')).toBe('network');
  });
});
