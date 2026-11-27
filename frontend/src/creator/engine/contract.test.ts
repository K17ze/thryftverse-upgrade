import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from '../core/projectStore/composition';
import {
  assertSupportedEngineVersion,
  CREATOR_ENGINE_VERSION,
  UnsupportedEngineVersionError,
  type CreatorEngine,
} from './contract';
import { evaluateScene } from './evaluateScene';
import { getRenderProfile, type RenderProfileId } from './renderProfiles';

const PROFILES: RenderProfileId[] = ['edit', 'preview', 'viewer', 'thumbnail', 'export'];

function evaluateWithDefaults(renderVersion?: string) {
  const document = createEmptyDocument('look');
  if (renderVersion !== undefined) document.renderVersion = renderVersion;
  return evaluateScene({ document, viewport: { width: 360, height: 640 }, profile: getRenderProfile('edit') });
}

describe('creator engine boundary contract', () => {
  it('every render profile evaluates through the same engine and carries its version', () => {
    for (const id of PROFILES) {
      const profile = getRenderProfile(id);
      const scene = evaluateScene({
        document: createEmptyDocument('poster'),
        viewport: { width: 360, height: 640 },
        profile,
      });
      expect(scene.engineVersion).toBe(CREATOR_ENGINE_VERSION);
      expect(scene.profile.id).toBe(id);
    }
  });

  it('supports legacy documents that omit renderVersion', () => {
    expect(() => evaluateWithDefaults()).not.toThrow();
    expect(evaluateWithDefaults().engineVersion).toBe(CREATOR_ENGINE_VERSION);
  });

  it('supports a document that declares the current engine version', () => {
    expect(() => evaluateWithDefaults(CREATOR_ENGINE_VERSION)).not.toThrow();
  });

  it('fails closed on an unsupported version before producing any scene', () => {
    expect(() => evaluateWithDefaults('99')).toThrow(UnsupportedEngineVersionError);
    try {
      assertSupportedEngineVersion({ ...createEmptyDocument('look'), renderVersion: '99' });
      expect.unreachable('guard must throw');
    } catch (error) {
      expect(error).toBeInstanceOf(UnsupportedEngineVersionError);
      const typed = error as UnsupportedEngineVersionError;
      expect(typed.code).toBe('UNSUPPORTED_ENGINE_VERSION');
      expect(typed.received).toBe('99');
      expect(typed.expected).toBe(CREATOR_ENGINE_VERSION);
    }
  });

  it('a typed engine implementation satisfies the declared boundary', () => {
    const engine: CreatorEngine = {
      version: CREATOR_ENGINE_VERSION,
      evaluate: evaluateScene,
      resolveProfile: getRenderProfile,
    };
    const scene = engine.evaluate({
      document: createEmptyDocument('look'),
      viewport: { width: 360, height: 640 },
      profile: engine.resolveProfile('viewer'),
    });
    expect(scene.engineVersion).toBe(engine.version);
    expect(scene.profile.id).toBe('viewer');
  });
});
