-- Rules for sharing gyms, reports about them to the owner, and people whom somebody hides.
-- The version of this server's rules that a person said yes to last, and the day.
CREATE TABLE rules_accepted (
  user TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, version TEXT NOT NULL, day INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

-- edit: null for the gym itself. What somebody wrote about it is read from the gym and its edits, so that it goes when it goes there.
CREATE TABLE gym_reports (
  n INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, id TEXT NOT NULL, at INTEGER NOT NULL,
  gym TEXT NOT NULL REFERENCES gyms ON DELETE CASCADE, edit TEXT, why TEXT NOT NULL, text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0, done_at INTEGER, UNIQUE (user, id)
) STRICT;
CREATE INDEX gym_reports_gym ON gym_reports (gym, edit);

-- user no longer wants to see what against adds. gym: where it was done from.
CREATE TABLE gym_hidden (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  against TEXT NOT NULL REFERENCES users ON DELETE CASCADE, gym TEXT NOT NULL, at INTEGER NOT NULL,
  UNIQUE (user, against), CHECK (user <> against)
) STRICT, WITHOUT ROWID;
CREATE INDEX gym_hidden_against ON gym_hidden (against);
