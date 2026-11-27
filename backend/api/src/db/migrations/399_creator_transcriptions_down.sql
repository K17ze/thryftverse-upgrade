-- Rollback for 399_creator_transcriptions.sql. Cues cascade with their
-- parent; dropping the parent table alone would suffice, but the explicit
-- cue drop keeps the rollback readable and order-independent.
DROP TRIGGER IF EXISTS trg_creator_transcriptions_updated_at ON creator_transcriptions;
DROP TABLE IF EXISTS creator_transcription_cues;
DROP TABLE IF EXISTS creator_transcriptions;
-- update_updated_at_column() is shared infrastructure from migration 120 —
-- deliberately left in place.
