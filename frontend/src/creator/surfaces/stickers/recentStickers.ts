/**
 * Recent-sticker memory — the creator editor remembers which stickers the
 * seller actually placed and offers them back when a search comes up empty
 * (Pinterest parity: `story_pin_sticker_search_empty_state_recently_used`).
 *
 * Fire-and-forget by design: a failed recollection or an unreadable store
 * must never break sticker selection. The list is capped and de-duplicated,
 * most-recent first.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const RECENT_STICKERS_KEY = '@thryftverse_recent_stickers';
const RECENT_STICKER_CAP = 24;

/** Record one selection. Never throws, never blocks. */
export function recordStickerUse(stickerId: string): void {
  if (!stickerId) return;
  void (async () => {
    try {
      const raw = await AsyncStorage.getItem(RECENT_STICKERS_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      const prev: string[] = Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string' && id !== stickerId)
        : [];
      const next = [stickerId, ...prev].slice(0, RECENT_STICKER_CAP);
      await AsyncStorage.setItem(RECENT_STICKERS_KEY, JSON.stringify(next));
    } catch {
      // A failed recollection is invisible by design — selection still works.
    }
  })();
}

/** Load the remembered ids (most-recent first). Corrupt/absent → []. */
export async function loadRecentStickerIds(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(RECENT_STICKERS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    return [];
  }
}