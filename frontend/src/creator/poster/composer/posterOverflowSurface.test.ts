/**
 * PosterOverflowSurface section contracts.
 *
 * The "More" sheet renders titled groups that must never repeat a
 * heading or a tool: context tools bucket into Advanced editing /
 * Accessibility / Project, the persistent precision editors and help
 * merge into those same groups, destructive rows close out Advanced
 * editing, and tools promoted onto the rail (pinned) are omitted.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  assemblePosterOverflowSections,
  buildPosterOverflowSections,
  type PosterOverflowSection,
} from './PosterOverflowSurface';
import type { ToolDefinition } from '../../core/toolRegistry';

const t = ((key: string) => key) as never;

const tool = (id: string): ToolDefinition => ({
  id,
  label: id,
  icon: 'star',
  onPress: vi.fn(),
  accessibilityLabel: id,
});

function buildSections(activeOverflowTools: ToolDefinition[], primaryToolIds: string[] = []) {
  return buildPosterOverflowSections({
    activeOverflowTools,
    primaryToolIds,
    hasMultipleFrames: false,
    canExportDraft: false,
    handleExportDraftImage: vi.fn(),
    setShowFrameTray: vi.fn(),
    t,
  });
}

const persistent = [
  { title: 'Accessibility' as const, tool: tool('a11y-move') },
  { title: 'Project' as const, tool: tool('help') },
];

describe('buildPosterOverflowSections', () => {
  it('drops overflow tools whose id is already on the rail', () => {
    const sections = buildSections([tool('draw'), tool('layers'), tool('settings')], ['layers']);
    const ids = sections.flatMap((s) => s.tools.map((t) => t.id));
    expect(ids).toEqual(expect.arrayContaining(['draw', 'settings']));
    expect(ids).not.toContain('layers');
  });

  it('dedups repeated ids inside the overflow list itself', () => {
    const sections = buildSections([tool('draw'), tool('draw'), tool('settings')]);
    const ids = sections.flatMap((s) => s.tools.map((t) => t.id));
    expect(ids.filter((id) => id === 'draw')).toHaveLength(1);
  });
});

describe('assemblePosterOverflowSections', () => {
  // Mirrors the poster-photo-default overflow shape: context tools across
  // all three buckets plus the persistent rows and a destructive tail.
  const photoDefaultSections: PosterOverflowSection[] = [
    {
      title: 'Advanced editing',
      tools: [tool('effects'), tool('captions')],
    },
    {
      title: 'Accessibility',
      tools: [tool('safe-zone')],
    },
    {
      title: 'Project',
      tools: [tool('product'), tool('transitions'), tool('settings')],
    },
  ];

  it('produces unique section titles in canonical order', () => {
    const sections = assemblePosterOverflowSections(photoDefaultSections, {
      persistent,
      destructive: [tool('delete')],
    });
    expect(sections.map((s) => s.title)).toEqual([
      'Advanced editing',
      'Accessibility',
      'Project',
    ]);
  });

  it('produces unique tool ids across the whole sheet', () => {
    const sections = assemblePosterOverflowSections(photoDefaultSections, {
      persistent,
      destructive: [tool('delete')],
    });
    const ids = sections.flatMap((s) => s.tools.map((t) => t.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('merges persistent rows into their titled sections instead of duplicating titles', () => {
    const sections = assemblePosterOverflowSections(photoDefaultSections, { persistent });
    const accessibility = sections.find((s) => s.title === 'Accessibility')!;
    const project = sections.find((s) => s.title === 'Project')!;
    expect(accessibility.tools.map((t) => t.id)).toEqual(['safe-zone', 'a11y-move']);
    expect(project.tools.map((t) => t.id)).toEqual(['product', 'transitions', 'settings', 'help']);
    expect(sections.filter((s) => s.title === 'Accessibility')).toHaveLength(1);
    expect(sections.filter((s) => s.title === 'Project')).toHaveLength(1);
  });

  it('appends destructive tools last inside Advanced editing', () => {
    const sections = assemblePosterOverflowSections(photoDefaultSections, {
      persistent,
      destructive: [tool('delete')],
    });
    const advanced = sections.find((s) => s.title === 'Advanced editing')!;
    expect(advanced.tools.map((t) => t.id)).toEqual(['effects', 'captions', 'delete']);
  });

  it('creates the Accessibility and Project sections when context tools bucket elsewhere', () => {
    const sections = assemblePosterOverflowSections(
      [{ title: 'Advanced editing', tools: [tool('multi-align-center')] }],
      { persistent },
    );
    expect(sections.map((s) => s.title)).toEqual([
      'Advanced editing',
      'Accessibility',
      'Project',
    ]);
  });

  it('omits tools promoted onto the rail (pinned) from every section', () => {
    const sections = assemblePosterOverflowSections(photoDefaultSections, {
      persistent,
      destructive: [tool('delete')],
      excludeToolIds: new Set(['product', 'delete']),
    });
    const ids = sections.flatMap((s) => s.tools.map((t) => t.id));
    expect(ids).not.toContain('product');
    expect(ids).not.toContain('delete');
    // Persistent rows are sheet-owned, never pinnable rail tools — they stay.
    expect(ids).toEqual(expect.arrayContaining(['a11y-move', 'help']));
  });

  it('drops a section left empty after exclusions', () => {
    const sections = assemblePosterOverflowSections(
      [{ title: 'Accessibility', tools: [tool('safe-zone')] }],
      { excludeToolIds: new Set(['safe-zone']) },
    );
    expect(sections).toEqual([]);
  });
});
