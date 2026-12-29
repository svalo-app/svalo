-- A row means: this person lets the others see on which days they trained. "id" is what others get, a new one each time it is switched on.
CREATE TABLE friends (
  user TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, id TEXT NOT NULL UNIQUE,
  minutes INTEGER NOT NULL, since INTEGER NOT NULL -- minutes: from UTC to the person's own day
) STRICT, WITHOUT ROWID;

-- Someone's key for Hevy, encrypted. What opens it is in a file outside the database, so a copy of the database alone does not give it away.
CREATE TABLE hevy_keys (
  user TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, sealed BLOB NOT NULL, since INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

-- Workouts sent to Hevy in the last day, so that a repeat does not make a second one. answer: null until Hevy confirmed it.
CREATE TABLE hevy_sent (
  user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, repeat TEXT NOT NULL, body BLOB NOT NULL,
  at INTEGER NOT NULL, answer TEXT, PRIMARY KEY (user, repeat)
) STRICT, WITHOUT ROWID;
CREATE INDEX hevy_sent_at ON hevy_sent (at);
