import { useEffect, useState } from 'react';
import { fetchJson } from '@/lib/api/http';
import {
  MOODBOARD_THEMES,
  type MoodboardCanvasTheme,
} from '@/lib/data/fixtures-content';

/**
 * Canvas theme catalog for the moodboard pickers.
 *
 * `GET /moodboards/themes` is the source of truth (backend/api/src/routes/
 * moodboards.ts:704 — "this route is the source of truth for the theme picker
 * rail"). The local `MOODBOARD_THEMES` array is the same six themes and exists
 * only as a synchronous fallback, exactly like native's LOCAL_THEME_FALLBACK:
 * it keeps the rail paintable when the catalog request fails or returns junk,
 * but it must never win over a valid server answer — otherwise a theme added
 * or renamed on the server silently never reaches the browser.
 */

interface ThemeWire {
  id?: unknown;
  label?: unknown;
  backgroundColor?: unknown;
  accentColor?: unknown;
  fontColor?: unknown;
}

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function mapTheme(raw: ThemeWire): MoodboardCanvasTheme | null {
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const label = typeof raw.label === 'string' ? raw.label.trim() : '';
  const backgroundColor = typeof raw.backgroundColor === 'string' ? raw.backgroundColor.trim() : '';
  const accentColor = typeof raw.accentColor === 'string' ? raw.accentColor.trim() : '';
  const fontColor = typeof raw.fontColor === 'string' ? raw.fontColor.trim() : '';
  // A theme with no id or a non-colour value would render an invisible canvas —
  // drop it rather than guessing a fill.
  if (!id || !label) return null;
  if (!HEX.test(backgroundColor) || !HEX.test(accentColor) || !HEX.test(fontColor)) return null;
  return { id, label, backgroundColor, accentColor, fontColor };
}

/**
 * Maps the wire catalog, dropping anything that cannot paint a canvas.
 * Exported so the mapping rules are testable without mounting the hook.
 */
export function mapMoodboardThemes(items: unknown): MoodboardCanvasTheme[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((raw) => (raw && typeof raw === 'object' ? mapTheme(raw as ThemeWire) : null))
    .filter((theme): theme is MoodboardCanvasTheme => theme !== null);
}

let cachedThemes: MoodboardCanvasTheme[] | null = null;
let inflight: Promise<MoodboardCanvasTheme[]> | null = null;

async function loadThemes(): Promise<MoodboardCanvasTheme[]> {
  const payload = await fetchJson<{ items?: ThemeWire[] }>('/moodboards/themes');
  const mapped = mapMoodboardThemes(payload.items);
  // An empty or wholly malformed catalog is a failed read, not a product state:
  // keep the fallback rail rather than offering the author no themes at all.
  return mapped.length > 0 ? mapped : MOODBOARD_THEMES;
}

/**
 * @returns `source: 'server'` once the authoritative catalog has been applied;
 * `'fallback'` while it is in flight or if it failed.
 */
export function useMoodboardThemes(): {
  themes: MoodboardCanvasTheme[];
  source: 'server' | 'fallback';
} {
  const [themes, setThemes] = useState<MoodboardCanvasTheme[]>(cachedThemes ?? MOODBOARD_THEMES);

  useEffect(() => {
    let active = true;
    if (cachedThemes) {
      setThemes(cachedThemes);
      return () => {
        active = false;
      };
    }
    inflight ??= loadThemes();
    inflight
      .then((next) => {
        cachedThemes = next;
        if (active) setThemes(next);
      })
      .catch(() => {
        // Keep the fallback rail; the create/edit flow stays usable.
      });
    return () => {
      active = false;
    };
  }, []);

  return { themes, source: cachedThemes ? 'server' : 'fallback' };
}

/** Test seam — clears the module cache between cases. */
export function __resetMoodboardThemeCacheForTests(): void {
  cachedThemes = null;
  inflight = null;
}
