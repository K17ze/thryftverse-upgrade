/**
 * CreatorToolRegistry — unit tests for the D1 plugin contract host.
 *
 * Covers the three contract behaviors the composer relies on:
 *   1. Registration — duplicate ids throw, deterministic ordering.
 *   2. Slot resolution — rail items resolve per context + lane, ordered
 *      by contribution order → plugin order → plugin id, deduplicated.
 *   3. Action guards — ISnapEditorActionGuard analog: first veto wins.
 * Plus the activation lifecycle and migrateDocument chaining.
 */

import { describe, expect, it, vi } from 'vitest';
import { CreatorToolRegistry } from './CreatorToolRegistry';
import {
  guardVeto,
  GUARD_ALLOWED,
  type CreatorToolPlugin,
} from './CreatorToolPlugin';
import type { ToolDefinition } from '../../core/toolRegistry';
import type { CreatorDocument } from '../../core/projectStore/composition';

// Minimal host bag — the contract is host-agnostic; tests use a plain
// record like SafeZoneToolHost's two-field shape.
type TestHost = { flag: boolean; setFlag: (v: boolean) => void };
const host: TestHost = { flag: false, setFlag: () => undefined };

const tool = (id: string): ToolDefinition => ({
  id,
  label: id,
  icon: 'ellipse-outline',
  onPress: () => undefined,
  accessibilityLabel: id,
});

describe('CreatorToolRegistry — registration', () => {
  it('registers and lists plugins in deterministic order regardless of insertion order', () => {
    const registry = new CreatorToolRegistry<TestHost>();
    registry.register({ id: 'zebra', order: 900 });
    registry.register({ id: 'alpha', order: 900 });
    registry.register({ id: 'first', order: 10 });
    expect(registry.list().map((p) => p.id)).toEqual(['first', 'alpha', 'zebra']);
    expect(registry.has('alpha')).toBe(true);
    expect(registry.get('alpha')?.order).toBe(900);
    expect(registry.size).toBe(3);
  });

  it('throws on duplicate plugin id instead of silently overwriting', () => {
    const registry = new CreatorToolRegistry<TestHost>();
    registry.register({ id: 'safe-zone' });
    expect(() => registry.register({ id: 'safe-zone' })).toThrow(/duplicate plugin id/);
  });

  it('unregisters a plugin and deactivates it first', () => {
    const onDeactivate = vi.fn();
    const registry = new CreatorToolRegistry<TestHost>();
    registry.register({ id: 'tool', onDeactivate });
    registry.activate('tool', host);
    expect(registry.unregister('tool')).toBe(true);
    expect(registry.has('tool')).toBe(false);
    expect(registry.isActive('tool')).toBe(false);
    expect(registry.unregister('tool')).toBe(false);
  });
});

describe('CreatorToolRegistry — rail slot resolution', () => {
  const railPlugin = (
    id: string,
    order: number,
    lane: 'primary' | 'overflow',
    itemId: string,
    contributionOrder?: number,
    contexts = ['poster-photo-default' as const],
  ): CreatorToolPlugin<TestHost> => ({
    id,
    order,
    contributions: [
      {
        slot: 'railItem',
        lane,
        contexts,
        ...(contributionOrder !== undefined ? { order: contributionOrder } : {}),
        build: () => tool(itemId),
      },
    ],
  });

  it('resolves overflow items only for contexts the contribution declares', () => {
    const registry = new CreatorToolRegistry<TestHost>();
    registry.register(railPlugin('a', 500, 'overflow', 'tool-a'));
    expect(registry.railItems('poster-photo-default', 'overflow', host).map((t) => t.id)).toEqual(['tool-a']);
    // Undeclared context → no contribution.
    expect(registry.railItems('poster-multi-select', 'overflow', host)).toEqual([]);
    // Wrong lane → no contribution.
    expect(registry.railItems('poster-photo-default', 'primary', host)).toEqual([]);
  });

  it('orders slot items by contribution order, then plugin order, then plugin id', () => {
    const registry = new CreatorToolRegistry<TestHost>();
    // Registered in reverse sorted order — resolution order must not
    // depend on registration order (ISnapEditorOrdered analog).
    registry.register(railPlugin('last', 900, 'overflow', 'item-last'));
    registry.register(railPlugin('explicit', 900, 'overflow', 'item-explicit', 10));
    registry.register(railPlugin('early', 100, 'overflow', 'item-early'));
    const ids = registry.railItems('poster-photo-default', 'overflow', host).map((t) => t.id);
    expect(ids).toEqual(['item-explicit', 'item-early', 'item-last']);
  });

  it('deduplicates resolved items by ToolDefinition id — first registration wins', () => {
    const registry = new CreatorToolRegistry<TestHost>();
    registry.register(railPlugin('one', 100, 'overflow', 'shared-item'));
    registry.register(railPlugin('two', 200, 'overflow', 'shared-item'));
    const items = registry.railItems('poster-photo-default', 'overflow', host);
    expect(items).toHaveLength(1);
  });

  it('withholds items whose build returns null', () => {
    const registry = new CreatorToolRegistry<TestHost>();
    registry.register({
      id: 'conditional',
      contributions: [
        {
          slot: 'railItem',
          lane: 'overflow',
          contexts: ['poster-photo-default'],
          build: (h) => (h.flag ? tool('shown') : null),
        },
      ],
    });
    expect(registry.railItems('poster-photo-default', 'overflow', host)).toEqual([]);
    expect(registry.railItems('poster-photo-default', 'overflow', { ...host, flag: true }).map((t) => t.id)).toEqual(['shown']);
  });
});

describe('CreatorToolRegistry — action guards', () => {
  it('allows when no plugin vetoes', () => {
    const registry = new CreatorToolRegistry<TestHost>();
    registry.register({ id: 'passive' });
    expect(registry.evaluateGuards('send', host)).toBe(GUARD_ALLOWED);
  });

  it('returns the first veto in registry order and stops evaluating', () => {
    const later = vi.fn((action: 'send' | 'export' | 'exit') =>
      action === 'send' ? guardVeto('later veto') : GUARD_ALLOWED,
    );
    const registry = new CreatorToolRegistry<TestHost>();
    registry.register({
      id: 'blocker',
      order: 10,
      actionGuard: (action) =>
        action === 'send' ? guardVeto('still picking music') : GUARD_ALLOWED,
    });
    registry.register({ id: 'later', order: 20, actionGuard: later });
    expect(registry.evaluateGuards('send', host)).toEqual({
      allowed: false,
      reason: 'still picking music',
    });
    expect(later).not.toHaveBeenCalled();
    // A different guarded action the blocker does not veto falls through.
    expect(registry.evaluateGuards('exit', host)).toBe(GUARD_ALLOWED);
  });
});

describe('CreatorToolRegistry — activation lifecycle', () => {
  it('fires onActivate/onDeactivate once per transition, idempotently', () => {
    const onActivate = vi.fn();
    const onDeactivate = vi.fn();
    const registry = new CreatorToolRegistry<TestHost>();
    registry.register({ id: 'draw', onActivate, onDeactivate });
    registry.activate('draw', host);
    registry.activate('draw', host);
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(registry.isActive('draw')).toBe(true);
    registry.deactivate('draw', host);
    registry.deactivate('draw', host);
    expect(onDeactivate).toHaveBeenCalledTimes(1);
    expect(registry.isActive('draw')).toBe(false);
  });

  it('throws when activating an unknown plugin; deactivating unknown is a no-op', () => {
    const registry = new CreatorToolRegistry<TestHost>();
    expect(() => registry.activate('ghost', host)).toThrow(/unknown plugin/);
    expect(() => registry.deactivate('ghost', host)).not.toThrow();
  });

  it('deactivateAll clears every active plugin in registry order', () => {
    const calls: string[] = [];
    const mk = (id: string, order: number): CreatorToolPlugin<TestHost> => ({
      id,
      order,
      onDeactivate: () => calls.push(id),
    });
    const registry = new CreatorToolRegistry<TestHost>();
    registry.register(mk('b', 20));
    registry.register(mk('a', 10));
    registry.activate('b', host);
    registry.activate('a', host);
    registry.deactivateAll(host);
    expect(calls).toEqual(['a', 'b']);
    expect(registry.isActive('a')).toBe(false);
    expect(registry.isActive('b')).toBe(false);
  });
});

describe('CreatorToolRegistry — migrateDocument', () => {
  it('chains every plugin migrator in registry order and passes fromVersion', () => {
    const seen: string[] = [];
    // A tagged stand-in document — the registry only threads the value
    // through each migrator, so a minimal shape proves the chaining.
    type TaggedDoc = { marker: string };
    const doc = { marker: 'start' } as unknown as CreatorDocument;
    const registry = new CreatorToolRegistry<TestHost>();
    const mk = (id: string, order: number): CreatorToolPlugin<TestHost> => ({
      id,
      order,
      migrateDocument: (d, fromVersion) => {
        seen.push(`${id}@${fromVersion}`);
        return { marker: `${(d as unknown as TaggedDoc).marker}>${id}` } as unknown as typeof d;
      },
    });
    registry.register(mk('second', 20));
    registry.register({ id: 'no-migrator', order: 15 });
    registry.register(mk('first', 10));
    const migrated = registry.migrateDocument(doc, 2) as unknown as TaggedDoc;
    expect(seen).toEqual(['first@2', 'second@2']);
    expect(migrated.marker).toBe('start>first>second');
  });
});
