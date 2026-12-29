-- Feedback from people without an account here: they have no "user". SQLite cannot take NOT NULL away, and dropping the table would
-- empty the pictures that hang on it, so both are made anew and filled before the old ones go.
CREATE TABLE feedback_new (
  n INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT REFERENCES users ON DELETE CASCADE, id TEXT NOT NULL, -- user: null for a report from outside
  at INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL, about TEXT, exercise TEXT, moment REAL,
  text TEXT NOT NULL, app TEXT NOT NULL, seen TEXT, done_at INTEGER, movement TEXT, -- app, seen and movement: JSON
  nameless INTEGER NOT NULL DEFAULT 0, UNIQUE (user, id)
) STRICT;
CREATE TABLE feedback_pictures_new (
  n INTEGER PRIMARY KEY REFERENCES feedback_new ON DELETE CASCADE, jpeg BLOB NOT NULL
) STRICT;
INSERT INTO feedback_new (n, user, id, at, done, kind, about, exercise, moment, text, app, seen, done_at, movement, nameless)
  SELECT n, user, id, at, done, kind, about, exercise, moment, text, app, seen, done_at, movement, nameless FROM feedback;
INSERT INTO feedback_pictures_new SELECT n, jpeg FROM feedback_pictures;
-- A number that was used once never comes again.
DELETE FROM sqlite_sequence WHERE name = 'feedback_new';
INSERT INTO sqlite_sequence SELECT 'feedback_new', seq FROM sqlite_sequence WHERE name = 'feedback';
DROP TABLE feedback_pictures;
DROP TABLE feedback;
ALTER TABLE feedback_new RENAME TO feedback;
ALTER TABLE feedback_pictures_new RENAME TO feedback_pictures;
-- Two nulls count as different, so UNIQUE above does not see these.
CREATE UNIQUE INDEX feedback_outside ON feedback (id) WHERE user IS NULL;
