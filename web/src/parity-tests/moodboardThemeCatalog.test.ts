import { describe, expect, it } from 'vitest';
import { mapMoodboardThemes } from '@/components/moodboard/useMoodboardThemes';
import { MOODBOARD_THEMES } from '@/lib/data/fixtures-content';

/**
 * The server catalog is authoritative (backend GET /moodboards/themes). The
 * local array is only a synchronous fallback, so the mapping must accept a
 * valid server answer verbatim and reject anything that could not paint a
 * canvas — a theme with a non-colour fill would render an invisible board.
 */
describe('mapMoodboardThemes', () => {
  it('accepts the server catalog shape and preserves order', () => {
    const mapped = mapMoodboardThemes(MOODBOARD_THEMES);

    expect(mapped).toHaveLength(MOODBOARD_THEMES.length);
    expect(mapped.map((t) => t.id)).toEqual(MOODBOARD_THEMES.map((t) => t.id));
    expect(mapped[0]).toEqual({
      id: 'theme-linen',
      label: 'Linen',
      backgroundColor: '#F7F4EE',
      accentColor: '#8A6A3F',
      fontColor: '#2A2A2A',
    });
  });

  it('keeps a server theme the local fallback has never heard of', () => {
    const mapped = mapMoodboardThemes([
      { id: 'theme-new', label: 'Terracotta', backgroundColor: '#C96F4A', accentColor: '#5A2E1E', fontColor: '#FFF6F0' },
    ]);

    expect(mapped).toEqual([
      { id: 'theme-new', label: 'Terracotta', backgroundColor: '#C96F4A', accentColor: '#5A2E1E', fontColor: '#FFF6F0' },
    ]);
  });

  it('drops entries missing an id or label', () => {
    const mapped = mapMoodboardThemes([
      { id: '', label: 'No id', backgroundColor: '#fff', accentColor: '#000', fontColor: '#111' },
      { id: 'theme-x', label: '  ', backgroundColor: '#fff', accentColor: '#000', fontColor: '#111' },
      { id: 'theme-ok', label: 'Ok', backgroundColor: '#ffffff', accentColor: '#000000', fontColor: '#111111' },
    ]);

    expect(mapped.map((t) => t.id)).toEqual(['theme-ok']);
  });

  it('drops entries whose colours are not hex values', () => {
    const mapped = mapMoodboardThemes([
      { id: 'theme-a', label: 'A', backgroundColor: 'transparent', accentColor: '#000', fontColor: '#111' },
      { id: 'theme-b', label: 'B', backgroundColor: '#fff', accentColor: 'rgb(0,0,0)', fontColor: '#111' },
    ]);

    expect(mapped).toHaveLength(0);
  });

  it('returns an empty list for a non-array payload, so the caller can fall back', () => {
    expect(mapMoodboardThemes(undefined)).toEqual([]);
    expect(mapMoodboardThemes({ items: [] })).toEqual([]);
    expect(mapMoodboardThemes('nope')).toEqual([]);
  });
});
