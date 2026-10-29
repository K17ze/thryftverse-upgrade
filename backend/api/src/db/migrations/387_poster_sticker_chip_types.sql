-- 387: poster_stickers.type — admit the remaining chip sticker types the
-- clients already declare on the wire (PosterStickerType):
--   'link', 'location', 'hashtag', 'music'.
--
-- The frontend layer engine and the backend compositionRenderer already
-- draw all four (link pill, location pin chip, hashtag chip, music card),
-- so a published document carrying them renders honestly end-to-end.
-- Migration 386 deliberately excluded them pending the backend sticker
-- projection; this widens the constraint so the declared wire types
-- persist alongside the rendered frame.
ALTER TABLE poster_stickers
  DROP CONSTRAINT IF EXISTS poster_stickers_type_check;

ALTER TABLE poster_stickers
  ADD CONSTRAINT poster_stickers_type_check
  CHECK (
    type IN (
      'text',
      'mention',
      'listing',
      'look',
      'style_vote',
      'poll',
      'quiz',
      'question',
      'countdown',
      'emojiSlider',
      'link',
      'location',
      'hashtag',
      'music'
    )
  );
