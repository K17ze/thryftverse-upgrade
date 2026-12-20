/**
 * Receiver-side muted-word matching — the server half of the content filter.
 *
 * Muted words are the RECEIVER's list (users.muted_words, managed via
 * PUT /users/me/muted-words). They never block, delete or alter a message:
 * the sender's message is real. They decide what the receiver SEES — a hit
 * collapses the message behind a reveal in the thread, replaces the inbox
 * row preview, and replaces the push/in-app preview with the neutral line.
 *
 * Matching is a case-insensitive substring fold, the same rule the client
 * applies at render (frontend/src/utils/mutedWords.ts): predictable and
 * what people mean when they mute "warranty" (they also don't want
 * "WARRANTY!" to sneak through). Word-boundary matching would be a
 * silently different product — "sale" would stop hiding "wholesale".
 */

/** Case-insensitive substring fold of one text against a word list. */
export function messageMatchesMutedWords(
  text: string | null | undefined,
  words: readonly string[] | null | undefined,
): boolean {
  if (!text || !words || words.length === 0) return false;
  const folded = text.toLowerCase();
  return words.some((word) => {
    const needle = word?.trim().toLowerCase();
    return Boolean(needle) && folded.includes(needle as string);
  });
}