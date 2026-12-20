/**
 * Receiver-side muted-word fold — the client half of the content filter
 * (server half: backend/api/src/lib/chatMutedWords.ts, kept semantics-
 * identical on purpose).
 *
 * Muted words are the viewer's own list. They never delete or alter a
 * message — the sender's message is real. They decide what THIS viewer
 * sees: a hit collapses the bubble behind a reveal, replaces the inbox row
 * preview, and (server-side) replaces the push preview with the neutral
 * line. Case-insensitive substring fold: predictable, and what people mean
 * when they mute "warranty" — word-boundary matching would silently stop
 * hiding "WARRANTY!".
 */
export function messageHitsMutedWords(
  text: string | null | undefined,
  words: readonly string[] | null | undefined,
): boolean {
  if (!text || !words || words.length === 0) return false;
  const folded = text.toLowerCase();
  return words.some((word) => {
    const needle = word?.trim().toLowerCase();
    return Boolean(needle) && folded.includes(needle);
  });
}