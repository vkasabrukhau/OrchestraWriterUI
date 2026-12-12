-- Motifs found in the score and the user's decisions about them (ADR 0027):
-- a MotifMap (src/shared/motifs/types.ts), saved by PUT /api/projects/:id/motifs.
-- NULL until motif detection is first run. Cleared with sync and display when
-- the score is replaced, because occurrences point at the old score's notes.
ALTER TABLE app.projects ADD COLUMN motifs JSONB;
