/**
 * Creator engine boundary contract.
 *
 * Reference evidence (2026-11-20 REA campaign):
 * - TikTok — OBSERVED — ev_92493b5b…: the edit engine is a named layer
 *   (`com.bytedance.ies.nle.*`, ~301 classes) with explicit seam types
 *   (`INLEApplyPatchCallback`, `INLECompileListenerWrapper`).
 * - Snapchat — OBSERVED — ev_07d613c8…: `com.snap.modules.snap_editor_api`
 *   is an interface package imported by the editor, and
 *   `SnapEditorVersion` is an exported boundary type.
 *
 * Our evaluator was a free function with an options bag: pure and correct,
 * but with no named boundary a second consumer could verify against
 * (GAP-ENG-01/04). This file declares that boundary. `evaluateScene` is the
 * reference implementation; no `compile` method is declared here because
 * none exists yet — declaring one would fabricate a capability.
 */

import type { CreatorDocument } from '../core/projectStore/composition';
import type { EvaluateSceneOptions, ResolvedScene } from './evaluateScene';
import type { RenderProfile, RenderProfileId } from './renderProfiles';

/** Current engine contract version. Mirrors `CreatorDocument.renderVersion`. */
export const CREATOR_ENGINE_VERSION = '1' as const;
export type CreatorEngineVersion = typeof CREATOR_ENGINE_VERSION;

/**
 * A document that declares an unsupported render contract must be refused,
 * not evaluated into a partially resolved scene. Legacy documents omit the
 * field and remain supported (they target the v1 pipeline implicitly).
 */
export class UnsupportedEngineVersionError extends Error {
  readonly code = 'UNSUPPORTED_ENGINE_VERSION' as const;
  constructor(readonly received: string, readonly expected: CreatorEngineVersion) {
    super(`Unsupported creator engine version "${received}"; expected "${expected}".`);
    this.name = 'UnsupportedEngineVersionError';
  }
}

/**
 * Fail-closed guard at the engine boundary. Throws before any evaluation:
 * an unsupported document never produces a partially populated scene.
 */
export function assertSupportedEngineVersion(document: CreatorDocument): void {
  const declared = document.renderVersion;
  if (declared !== undefined && declared !== CREATOR_ENGINE_VERSION) {
    throw new UnsupportedEngineVersionError(declared, CREATOR_ENGINE_VERSION);
  }
}

/**
 * The named engine boundary. Renderers and export consumers depend on this
 * interface, not on the implementation module — a second implementation can
 * be verified against the same contract (TikTok `INLE*` / Snapchat
 * `snap_editor_api` seam). Only capabilities that exist are declared;
 * `compile` is deliberately absent until a real controller is built.
 */
export interface CreatorEngine {
  readonly version: CreatorEngineVersion;
  evaluate(options: EvaluateSceneOptions): ResolvedScene;
  resolveProfile(id: RenderProfileId): RenderProfile;
}
