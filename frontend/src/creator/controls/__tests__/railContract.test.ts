/**
 * Wave 9 — rail contract grammar.
 *
 * Mechanical acceptance checks for the declared rail mode/group contract:
 * one mode, one group, one selected state, one capacity, one overflow set.
 * Complements the render-level tests in poster/__tests__/ContextToolRail.test.tsx.
 */
import { describe, expect, it, vi } from 'vitest';
import { buildRailContract, RAIL_MODE } from '../railContract';
import type { ToolDefinition, ToolGroup } from '../../core/toolRegistry';

function tool(id: string, overrides: Partial<ToolDefinition> = {}): ToolDefinition {
  return {
    id,
    label: id.toUpperCase(),
    icon: 'star',
    accessibilityLabel: `${id} action`,
    onPress: vi.fn(),
    ...overrides,
  };
}

function group(primary: ToolDefinition[], overflow: ToolDefinition[] = []): ToolGroup[] {
  return [{ context: 'poster-photo-default', primary, overflow }];
}

function build(
  groups: ToolGroup[],
  pinned: string[] = [],
  primaryLimit = 4,
) {
  return buildRailContract({
    context: 'poster-photo-default',
    groups,
    pinnedToolIds: new Set(pinned),
    primaryLimit,
  });
}

describe('railContract — one declared mode/group grammar', () => {
  it('stamps one mode and one group id on every cell', () => {
    const c = build(group([tool('a'), tool('b', { weight: 'primary' })]));
    expect(c.mode).toBe(RAIL_MODE);
    expect(c.groupId).toBe('poster-photo-default');
    for (const cell of c.cells) {
      expect(cell.mode).toBe(RAIL_MODE);
      expect(cell.groupId).toBe('poster-photo-default');
    }
    // lane is a declared property of the tool, not a positional guess.
    expect(c.cells.find((x) => x.id === 'b')?.lane).toBe('primary');
    expect(c.cells.find((x) => x.id === 'a')?.lane).toBe('secondary');
  });

  it('carries exactly one selected boolean, sourced from authored active', () => {
    const c = build(group([
      tool('on', { active: true, selectedStyle: 'indicator' } as Partial<ToolDefinition>),
      tool('off', { active: false, selectedStyle: 'accent' } as Partial<ToolDefinition>),
    ]));
    const on = c.cells.find((x) => x.id === 'on')!;
    const off = c.cells.find((x) => x.id === 'off')!;
    expect(on.selected).toBe(true);
    expect(off.selected).toBe(false);
    // Deprecated style hints cannot fork the grammar into a second treatment.
    expect(on).not.toHaveProperty('selectedStyle');
    expect(off).not.toHaveProperty('selectedStyle');
  });

  it('resolves selected through one injected selector for every cell', () => {
    const c = buildRailContract({
      context: 'poster-photo-default',
      groups: group([tool('x'), tool('y')]),
      pinnedToolIds: new Set(),
      primaryLimit: 4,
      resolveSelected: (t) => t.id === 'y',
    });
    expect(c.cells.map((x) => [x.id, x.selected])).toEqual([['x', false], ['y', true]]);
  });

  it('never exposes more than four visible actions before More', () => {
    const c = build(group([
      tool('1'), tool('2'), tool('3'), tool('4'), tool('5'), tool('6'),
    ]));
    expect(c.cells).toHaveLength(4);
    expect(c.cells.map((x) => x.id)).toEqual(['1', '2', '3', '4']);
    // Spilled tools stay reachable under More with the authored overflow.
    expect(c.overflow.map((t) => t.id)).toEqual(['5', '6']);
    expect(c.overflowCount).toBe(2);
  });

  it('honours a tighter declared cap without losing tools', () => {
    const c = build(group([tool('1'), tool('2'), tool('3')]), [], 2);
    expect(c.cells.map((x) => x.id)).toEqual(['1', '2']);
    expect(c.overflow.map((t) => t.id)).toEqual(['3']);
  });

  it('promotes a pinned overflow tool once, ahead of authored primary', () => {
    const c = build(
      group([tool('text')], [tool('draw'), tool('stickers')]),
      ['draw'],
    );
    expect(c.cells.map((x) => x.id)).toEqual(['draw', 'text']);
    expect(c.cells[0].pinned).toBe(true);
    expect(c.cells[1].pinned).toBe(false);
    // One tool, one place on the rail.
    expect(c.cells.filter((x) => x.id === 'draw')).toHaveLength(1);
    expect(c.overflow.map((t) => t.id)).not.toContain('draw');
    // The hint names a tool More will actually reveal, not the promoted one.
    expect(c.firstOverflowLabel).toBe('STICKERS');
  });

  it('keeps the active overflow action in More without displacing a declared cell', () => {
    const c = build(
      group(
        [tool('one'), tool('two'), tool('three'), tool('four')],
        [tool('adjust', { active: true }), tool('draw')],
      ),
      ['draw'],
    );
    expect(c.cells.map((x) => x.id)).toEqual(['draw', 'one', 'two', 'three']);
    // The active overflow action remains reachable under More.
    expect(c.overflow.map((x) => x.id)).toContain('adjust');
    expect(c.overflow.map((x) => x.id)).toContain('four');
  });

  it('ignores pinned ids absent from the active context', () => {
    const c = build(group([tool('text')]), ['not-a-tool']);
    expect(c.cells.map((x) => x.id)).toEqual(['text']);
    expect(c.cells[0].pinned).toBe(false);
  });

  it('reports an empty overflow set when nothing is hidden', () => {
    const c = build(group([tool('text')]));
    expect(c.overflowCount).toBe(0);
    expect(c.firstOverflowLabel).toBeUndefined();
  });

  it('keeps primary/secondary lane views as disjoint partitions of cells', () => {
    const c = build(group([
      tool('a', { weight: 'primary' }),
      tool('b', { weight: 'secondary' }),
      tool('c', { weight: 'primary' }),
    ]));
    expect(c.primaryCells.map((x) => x.id)).toEqual(['a', 'c']);
    expect(c.secondaryCells.map((x) => x.id)).toEqual(['b']);
    expect(c.primaryCells.length + c.secondaryCells.length).toBe(c.cells.length);
  });
});
