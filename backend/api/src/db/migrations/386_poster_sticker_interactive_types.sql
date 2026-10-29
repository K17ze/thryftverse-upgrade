-- 386: poster_stickers.type — admit the interactive sticker types the
-- clients already declare on the wire (PosterStickerType):
--   'poll', 'quiz', 'question', 'countdown', 'emojiSlider'.
--
-- The creation contract (POST /poster-stories) and the publication
-- orchestrator (creatorPublicationService.createPosterProjection) now
-- emit these types — poll-vote, quiz-vote and answer endpoints already
-- exist and the viewers render them — but migration 040's CHECK list
-- still hard-fails the INSERT, which would roll back the whole
-- publication transaction. Widen the constraint so the declared wire
-- types persist.
--
-- 'link', 'location', 'hashtag' and 'music' are deliberately NOT
-- admitted: they have no backend sticker projection or interaction
-- endpoint, and the composer gates their tools off via the capability
-- registry.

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
