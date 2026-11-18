/**
 * CreatorToolRegistry — the plugin host for the creator editor (D1).
 *
 * Snap counterpart: the snap_editor host that holds every
 * SnapEditorPluginBase and queries their slot members. This registry is
 * deliberately small: plugins register, slot contributions resolve per
 * rail context, guards evaluate in order, and activation is tracked.
 *
 * The composer owns one registry instance (created in usePosterToolRail)
 * and hands it the same host bag the tool rail config already receives —
 * plugins capture host closures exactly like today's mk(...) helpers.
 */

import type { ReactNode } from 'react';
import type { ToolContext, ToolDefinition } from '../../core/toolRegistry';
import type { CreatorDocument } from '../../core/projectStore/composition';
import {
  DEFAULT_PLUGIN_ORDER,
  GUARD_ALLOWED,
  type CreatorGuardVerdict,
  type CreatorGuardedAction,
  type CreatorToolContribution,
  type CreatorToolEnv,
  type CreatorToolPlugin,
  type CreatorToolRailLane,
  type CreatorToolSlot,
  type CreatorTimelineToolItem,
} from './CreatorToolPlugin';

interface RankedContribution<THost> {
  plugin: CreatorToolPlugin<THost>;
  contribution: CreatorToolContribution<THost>;
}

export class CreatorToolRegistry<THost = unknown> {
  private readonly plugins = new Map<string, CreatorToolPlugin<THost>>();
  private readonly activeIds = new Set<string>();

  // ── Registration ──────────────────────────────────────────────────

  /**
   * Registers a plugin. Duplicate ids throw — a silent overwrite would
   * let two tools fight over the same slot position with no signal.
   */
  register(plugin: CreatorToolPlugin<THost>): void {
    if (this.plugins.has(plugin.id)) {
      throw new Error(`CreatorToolRegistry: duplicate plugin id "${plugin.id}"`);
    }
    this.plugins.set(plugin.id, plugin);
  }

  /** Removes a plugin (deactivating it first). Returns false if absent. */
  unregister(id: string): boolean {
    this.activeIds.delete(id);
    return this.plugins.delete(id);
  }

  has(id: string): boolean {
    return this.plugins.has(id);
  }

  get(id: string): CreatorToolPlugin<THost> | undefined {
    return this.plugins.get(id);
  }

  get size(): number {
    return this.plugins.size;
  }

  /**
   * All registered plugins in deterministic order: `order` ascending,
   * then id. Registration order never affects resolution order.
   */
  list(): CreatorToolPlugin<THost>[] {
    return [...this.plugins.values()].sort(
      (a, b) =>
        (a.order ?? DEFAULT_PLUGIN_ORDER) - (b.order ?? DEFAULT_PLUGIN_ORDER) ||
        a.id.localeCompare(b.id),
    );
  }

  // ── Slot resolution ───────────────────────────────────────────────

  /**
   * Resolves rail items for a context + lane. Items are sorted by
   * contribution order (falling back to plugin order, then plugin id),
   * deduplicated by ToolDefinition id — first registration wins, so a
   * second tool cannot shadow an existing id silently.
   */
  railItems(
    context: ToolContext,
    lane: CreatorToolRailLane,
    host: THost,
    env?: Omit<CreatorToolEnv, 'context'>,
  ): ToolDefinition[] {
    const resolvedEnv: CreatorToolEnv = { context, ...env };
    const seen = new Set<string>();
    const items: ToolDefinition[] = [];
    for (const { plugin, contribution } of this.contributionsFor('railItem', context)) {
      if (contribution.slot !== 'railItem' || contribution.lane !== lane) continue;
      const item = contribution.build(host, resolvedEnv);
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
    return items;
  }

  /** Resolves timeline toolbar items for a context. */
  timelineItems(
    context: ToolContext,
    host: THost,
    env?: Omit<CreatorToolEnv, 'context'>,
  ): CreatorTimelineToolItem[] {
    const resolvedEnv: CreatorToolEnv = { context, ...env };
    const items: CreatorTimelineToolItem[] = [];
    for (const { contribution } of this.contributionsFor('timelineToolbarItem', context)) {
      if (contribution.slot !== 'timelineToolbarItem') continue;
      const item = contribution.build(host, resolvedEnv);
      if (item) items.push(item);
    }
    return items;
  }

  /** Resolves canvas overlay contributions for a context. */
  overlayItems(
    context: ToolContext,
    host: THost,
    env?: Omit<CreatorToolEnv, 'context'>,
  ): ReactNode[] {
    const resolvedEnv: CreatorToolEnv = { context, ...env };
    const nodes: ReactNode[] = [];
    for (const { contribution } of this.contributionsFor('overlayItem', context)) {
      if (contribution.slot !== 'overlayItem') continue;
      nodes.push(contribution.build(host, resolvedEnv));
    }
    return nodes;
  }

  // ── Action guards ─────────────────────────────────────────────────
  // ISnapEditorActionGuard analog: plugins are asked in registry order;
  // the first veto wins and its reason propagates (send-blocking tools
  // surface one honest reason, not a queue).

  evaluateGuards(action: CreatorGuardedAction, host: THost): CreatorGuardVerdict {
    for (const plugin of this.list()) {
      const verdict = plugin.actionGuard?.(action, host);
      if (verdict && !verdict.allowed) return verdict;
    }
    return GUARD_ALLOWED;
  }

  // ── Activation lifecycle ──────────────────────────────────────────
  // Activation is session state (a tool mode opened/closed), tracked
  // per plugin id. Both transitions are idempotent — a double-open or a
  // deactivate-after-dismissal must not fire the hook twice.

  /** Marks a tool session active. Throws on unknown id. Idempotent. */
  activate(id: string, host: THost): void {
    const plugin = this.plugins.get(id);
    if (!plugin) {
      throw new Error(`CreatorToolRegistry: activate unknown plugin "${id}"`);
    }
    if (this.activeIds.has(id)) return;
    this.activeIds.add(id);
    plugin.onActivate?.(host);
  }

  /** Marks a tool session inactive. Idempotent — unknown ids are a no-op. */
  deactivate(id: string, host: THost): void {
    if (!this.activeIds.delete(id)) return;
    this.plugins.get(id)?.onDeactivate?.(host);
  }

  isActive(id: string): boolean {
    return this.activeIds.has(id);
  }

  /** Deactivates every active plugin in registry order. */
  deactivateAll(host: THost): void {
    for (const plugin of this.list()) {
      this.deactivate(plugin.id, host);
    }
  }

  // ── Document migration ────────────────────────────────────────────
  // snapDocMigrator analog: chains every plugin's migrateDocument in
  // registry order. ProjectMigrations stays the single writer — this
  // exists so a tool that owns document state can migrate its slice
  // without editing the shared migration module.

  migrateDocument(doc: CreatorDocument, fromVersion: number): CreatorDocument {
    let current = doc;
    for (const plugin of this.list()) {
      if (plugin.migrateDocument) {
        current = plugin.migrateDocument(current, fromVersion);
      }
    }
    return current;
  }

  // ── Internals ─────────────────────────────────────────────────────

  /**
   * Collects contributions for a slot + context, sorted by contribution
   * order → plugin order → plugin id so resolution is total and stable.
   */
  private contributionsFor(
    slot: CreatorToolSlot,
    context: ToolContext,
  ): RankedContribution<THost>[] {
    const ranked: RankedContribution<THost>[] = [];
    for (const plugin of this.list()) {
      for (const contribution of plugin.contributions ?? []) {
        if (contribution.slot !== slot) continue;
        if (!contribution.contexts.includes(context)) continue;
        ranked.push({ plugin, contribution });
      }
    }
    ranked.sort(
      (a, b) =>
        (a.contribution.order ?? a.plugin.order ?? DEFAULT_PLUGIN_ORDER) -
          (b.contribution.order ?? b.plugin.order ?? DEFAULT_PLUGIN_ORDER) ||
        a.plugin.id.localeCompare(b.plugin.id),
    );
    return ranked;
  }
}
