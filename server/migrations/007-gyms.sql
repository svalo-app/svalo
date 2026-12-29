-- Shared gyms look after themselves: what would take something away waits for a second person or 30 quiet days.
-- state: waits, done, or dropped. how: free (no rule applied), alone (one person's word), agreed (a second person said so),
-- slow (over the daily limit, or part of a big undo: never passes by time).
ALTER TABLE gym_edits ADD COLUMN state TEXT NOT NULL DEFAULT 'done' CHECK (state IN ('waits', 'done', 'dropped'));
ALTER TABLE gym_edits ADD COLUMN how TEXT NOT NULL DEFAULT 'free' CHECK (how IN ('free', 'alone', 'agreed', 'slow'));
CREATE INDEX gym_edits_waits ON gym_edits (gym, field, key) WHERE state = 'waits';

-- Equipment that one person switched on and nobody else has confirmed.
CREATE TABLE gym_fresh (
  gym TEXT NOT NULL REFERENCES gyms ON DELETE CASCADE, part TEXT NOT NULL, user TEXT REFERENCES users ON DELETE SET NULL,
  PRIMARY KEY (gym, part)
) STRICT, WITHOUT ROWID;

-- Who undid everything by whom. shut: until then the other one cannot change this gym.
CREATE TABLE gym_undone (
  gym TEXT NOT NULL REFERENCES gyms ON DELETE CASCADE, against TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  by TEXT NOT NULL REFERENCES users ON DELETE CASCADE, at INTEGER NOT NULL, shut INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX gym_undone_gym ON gym_undone (gym, against);
CREATE INDEX gym_undone_against ON gym_undone (against);
CREATE INDEX gym_undone_by ON gym_undone (by);
