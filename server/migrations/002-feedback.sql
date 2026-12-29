-- Messages to the owner of the server about an exercise or the app. "id" comes from the phone, "n" is what the owner uses.
CREATE TABLE feedback (
  n INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, id TEXT NOT NULL,
  at INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL, about TEXT, exercise TEXT, moment REAL,
  text TEXT NOT NULL, app TEXT NOT NULL, UNIQUE (user, id) -- app: JSON
) STRICT;
