-- 387 down: restore the migration 386 CHECK list — drops 'link',
-- 'location', 'hashtag' and 'music' from poster_stickers.type.
-- Note: any rows persisted with those types must be removed before
-- running this down migration or the constraint re-add will fail.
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
      'emojiSlider'
    )
  );
