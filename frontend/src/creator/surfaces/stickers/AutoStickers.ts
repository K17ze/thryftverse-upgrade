/**
 * AutoStickers — media-derived sticker suggestions.
 *
 * Per spec 08_DRAWING_STICKERS_CUTOUT_MASKING: Auto Stickers are suggestions
 * derived from real analysis of the current composition, not random or
 * AI-fabricated. This module analyzes:
 *
 *   1. Dominant colors from the current media (via MediaPalette) → mood
 *      (warm → sun/heart, cool → snow/water, vibrant → fire/sparkle).
 *   2. Content type — if a product layer exists → shopping/sale stickers.
 *   3. Season/time — if metadata has a timestamp → seasonal stickers.
 *
 * The output is an ordered array of StickerDef suggestions (5–8 entries),
 * labeled truthfully as "Suggested" (never "AI-generated").
 */
import type { MediaPaletteEntry } from '../../color/ColorTypes';
import type { CreatorDocument, CreatorLayer } from '../../core/projectStore/composition';
import { rgbToHsv, relativeLuminance } from '../../color/ColorMath';
import type { StickerDef } from './StickerCategories';

// ── Types ─────────────────────────────────────────────────────────────

/** Input for auto-sticker suggestion generation. */
export interface AutoStickerInput {
  /** Dominant color palette extracted from the current media (may be empty). */
  palette: MediaPaletteEntry[];
  /** The full creator document (used to detect product layers, metadata, etc). */
  document?: CreatorDocument;
  /** Optional timestamp (ms epoch) for seasonal suggestions; defaults to now. */
  timestamp?: number;
}

/** A scored sticker suggestion with the reason it was selected. */
export interface ScoredSticker {
  sticker: StickerDef;
  /** 0..1 relevance score; higher = more relevant. */
  score: number;
  /** i18n key (creator namespace) for the human-readable reason — resolved
   *  at render for accessibility/debug copy. */
  reasonKey: string;
}

// ── Mood classification from palette ──────────────────────────────────

type Mood = 'warm' | 'cool' | 'vibrant' | 'muted' | 'neutral';

/**
 * Classify the overall mood of a palette by examining hue distribution and
 * saturation. Returns the dominant mood.
 */
function classifyMood(palette: MediaPaletteEntry[]): Mood {
  if (palette.length === 0) return 'neutral';

  let warmVotes = 0;
  let coolVotes = 0;
  let vibrantVotes = 0;
  let mutedVotes = 0;

  for (const entry of palette) {
    const hsv = rgbToHsv(entry.color);
    const weight = entry.weight > 0 ? entry.weight : 0.1;

    // Vibrant = high saturation + medium-high value
    if (hsv.s > 0.5 && hsv.v > 0.4) {
      vibrantVotes += weight;
    }
    // Muted = low saturation
    if (hsv.s < 0.25) {
      mutedVotes += weight;
    }
    // Warm hues: red (0..60), orange/yellow (60..90), magenta (300..360)
    if ((hsv.h >= 0 && hsv.h <= 90) || hsv.h >= 300) {
      warmVotes += weight;
    }
    // Cool hues: green (90..180), cyan/blue (180..300)
    if (hsv.h > 90 && hsv.h < 300) {
      coolVotes += weight;
    }
  }

  const max = Math.max(warmVotes, coolVotes, vibrantVotes, mutedVotes);
  if (max === 0) return 'neutral';
  if (max === warmVotes) return 'warm';
  if (max === coolVotes) return 'cool';
  if (max === vibrantVotes) return 'vibrant';
  return 'muted';
}

/**
 * Compute the average luminance of the palette to detect bright vs dark media.
 */
function averageLuminance(palette: MediaPaletteEntry[]): number {
  if (palette.length === 0) return 0.5;
  const totalWeight = palette.reduce((s, e) => s + (e.weight > 0 ? e.weight : 0.1), 0);
  const weighted = palette.reduce(
    (s, e) => s + relativeLuminance(e.color) * (e.weight > 0 ? e.weight : 0.1),
    0,
  );
  return weighted / totalWeight;
}

// ── Seasonal detection ────────────────────────────────────────────────

type Season = 'spring' | 'summer' | 'autumn' | 'winter' | 'holiday';

function getSeason(date: Date): Season {
  const month = date.getMonth(); // 0..11
  // Holiday season: late Nov → Dec
  if (month === 10 && date.getDate() >= 20) return 'holiday';
  if (month === 11) return 'holiday';
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
}

// ── Sticker candidate pools ───────────────────────────────────────────

/** Auto sticker defs carry the same chrome-copy nameKey convention as the
 *  static catalog (`stickers.item.<id>.name`); `name` stays English data. */
function autoSticker(id: string, name: string, emoji: string): StickerDef {
  return { id, name, nameKey: `stickers.item.${id}.name`, emoji, category: 'auto' };
}

const MOOD_STICKERS: Record<Mood, StickerDef[]> = {
  warm: [
    autoSticker('auto-sun', 'Sun', '☀️'),
    autoSticker('auto-heart', 'Heart', '❤️'),
    autoSticker('auto-fire', 'Fire', '🔥'),
  ],
  cool: [
    autoSticker('auto-snow', 'Snow', '❄️'),
    autoSticker('auto-water', 'Water', '💧'),
    autoSticker('auto-moon', 'Moon', '🌙'),
  ],
  vibrant: [
    autoSticker('auto-sparkle', 'Sparkle', '✨'),
    autoSticker('auto-party', 'Party', '🎉'),
    autoSticker('auto-rainbow', 'Rainbow', '🌈'),
  ],
  muted: [
    autoSticker('auto-leaf', 'Leaf', '🍃'),
    autoSticker('auto-cloud', 'Cloud', '☁️'),
  ],
  neutral: [
    autoSticker('auto-star', 'Star', '⭐'),
    autoSticker('auto-sparkle', 'Sparkle', '✨'),
  ],
};

const SEASON_STICKERS: Record<Season, StickerDef[]> = {
  spring: [
    autoSticker('auto-flower', 'Flower', '🌸'),
    autoSticker('auto-tulip', 'Tulip', '🌷'),
  ],
  summer: [
    autoSticker('auto-sun', 'Sun', '☀️'),
    autoSticker('auto-beach', 'Beach', '🏖️'),
  ],
  autumn: [
    autoSticker('auto-leaf', 'Leaf', '🍂'),
    autoSticker('auto-maple', 'Maple', '🍁'),
  ],
  winter: [
    autoSticker('auto-snow', 'Snow', '❄️'),
    autoSticker('auto-snowman', 'Snowman', '⛄'),
  ],
  holiday: [
    autoSticker('auto-gift', 'Gift', '🎁'),
    autoSticker('auto-tree', 'Tree', '🎄'),
  ],
};

const PRODUCT_STICKERS: StickerDef[] = [
  autoSticker('auto-sale', 'Sale', '🏷️'),
  autoSticker('auto-shopping', 'Shopping', '🛍️'),
  autoSticker('auto-money', 'Money', '💰'),
];

const BRIGHT_STICKERS: StickerDef[] = [
  autoSticker('auto-sparkle', 'Sparkle', '✨'),
  autoSticker('auto-star', 'Star', '⭐'),
];

const DARK_STICKERS: StickerDef[] = [
  autoSticker('auto-moon', 'Moon', '🌙'),
  autoSticker('auto-sparkle', 'Sparkle', '✨'),
];

// ── Layer analysis helpers ────────────────────────────────────────────

function hasProductLayer(doc?: CreatorDocument): boolean {
  if (!doc) return false;
  return doc.pages.some((page) =>
    page.layers.some((layer: CreatorLayer) => layer.type === 'product'),
  );
}

// ── Public API ────────────────────────────────────────────────────────

/**
 * Generate 5–8 media-derived sticker suggestions.
 *
 * The suggestions are genuinely derived from:
 *   - palette mood (warm/cool/vibrant/muted)
 *   - palette brightness (bright/dark media)
 *   - composition content (product layers → shopping stickers)
 *   - season (from timestamp)
 *
 * Each suggestion carries a reasonKey resolved to human-readable copy at
 * render. The results are deduped by sticker id and sorted by score
 * descending.
 */
export function suggestAutoStickers(input: AutoStickerInput): ScoredSticker[] {
  const { palette, document: doc, timestamp } = input;
  const date = timestamp ? new Date(timestamp) : new Date();
  const mood = classifyMood(palette);
  const luminance = averageLuminance(palette);
  const season = getSeason(date);
  const hasProduct = hasProductLayer(doc);

  const scored: ScoredSticker[] = [];
  const seen = new Set<string>();

  const add = (sticker: StickerDef, score: number, reasonKey: string) => {
    if (seen.has(sticker.id)) {
      // Boost existing entry's score
      const existing = scored.find((s) => s.sticker.id === sticker.id);
      if (existing) {
        existing.score = Math.max(existing.score, score);
      }
      return;
    }
    seen.add(sticker.id);
    scored.push({ sticker, score, reasonKey });
  };

  const MOOD_REASON_KEYS: Record<Mood, string> = {
    warm: 'stickers.auto.reason.moodWarm',
    cool: 'stickers.auto.reason.moodCool',
    vibrant: 'stickers.auto.reason.moodVibrant',
    muted: 'stickers.auto.reason.moodMuted',
    neutral: 'stickers.auto.reason.moodNeutral',
  };
  const SEASON_REASON_KEYS: Record<Season, string> = {
    spring: 'stickers.auto.reason.seasonSpring',
    summer: 'stickers.auto.reason.seasonSummer',
    autumn: 'stickers.auto.reason.seasonAutumn',
    winter: 'stickers.auto.reason.seasonWinter',
    holiday: 'stickers.auto.reason.seasonHoliday',
  };

  // 1. Mood-derived suggestions (highest weight)
  for (const sticker of MOOD_STICKERS[mood] ?? []) {
    add(sticker, 0.8, MOOD_REASON_KEYS[mood]);
  }

  // 2. Brightness-derived suggestions
  if (luminance > 0.6) {
    for (const sticker of BRIGHT_STICKERS) {
      add(sticker, 0.6, 'stickers.auto.reason.bright');
    }
  } else if (luminance < 0.3) {
    for (const sticker of DARK_STICKERS) {
      add(sticker, 0.6, 'stickers.auto.reason.dark');
    }
  }

  // 3. Seasonal suggestions
  for (const sticker of SEASON_STICKERS[season] ?? []) {
    add(sticker, 0.5, SEASON_REASON_KEYS[season]);
  }

  // 4. Product-derived suggestions
  if (hasProduct) {
    for (const sticker of PRODUCT_STICKERS) {
      add(sticker, 0.7, 'stickers.auto.reason.product');
    }
  }

  // Sort by score descending and return top 8
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 8);
}
