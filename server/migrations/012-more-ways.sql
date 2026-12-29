-- E-mail with a password, and Google, beside passkeys and spare keys.
-- `returns` knows more ways now. SQLite cannot change a CHECK, and dropping the table would empty what hangs on it, so that is
-- put aside first.
CREATE TABLE aside AS SELECT 's' AS what, id AS a, NULL AS b, back FROM sessions WHERE back IS NOT NULL
  UNION ALL SELECT 'p', id, NULL, back FROM passkeys WHERE back IS NOT NULL
  UNION ALL SELECT 'k', NULL, hash, back FROM spare_keys WHERE back IS NOT NULL;
CREATE TABLE aside_records AS SELECT * FROM return_records;
CREATE TABLE aside_returns AS SELECT * FROM returns;
DROP TABLE return_records;
UPDATE sessions SET back = NULL; UPDATE passkeys SET back = NULL; UPDATE spare_keys SET back = NULL;
DROP TABLE returns;
CREATE TABLE returns (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  how TEXT NOT NULL CHECK (how IN ('spare', 'link', 'password', 'mail', 'google')), device TEXT NOT NULL,
  at INTEGER NOT NULL, until INTEGER NOT NULL,
  -- settled: nobody objected, or a second older way in was shown. refused: "This wasn't me". Both are kept for 30 days
  state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'settled', 'refused')),
  seq INTEGER NOT NULL,                     -- where the person's records stood. A new sign-in pushes out nothing older
  spare BLOB                                -- the hash of the spare key that was used
) STRICT, WITHOUT ROWID;
CREATE INDEX returns_user ON returns (user);
CREATE TABLE return_records (
  back TEXT NOT NULL REFERENCES returns ON DELETE CASCADE, kind TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL,
  hurt INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (back, kind, id)
) STRICT, WITHOUT ROWID;
INSERT INTO returns (id, user, how, device, at, until, state, seq, spare) SELECT id, user, how, device, at, until, state, seq, spare FROM aside_returns;
INSERT INTO return_records (back, kind, id, rev, hurt) SELECT back, kind, id, rev, hurt FROM aside_records;
UPDATE sessions SET back = (SELECT a.back FROM aside a WHERE a.what = 's' AND a.a = sessions.id);
UPDATE passkeys SET back = (SELECT a.back FROM aside a WHERE a.what = 'p' AND a.a = passkeys.id);
UPDATE spare_keys SET back = (SELECT a.back FROM aside a WHERE a.what = 'k' AND a.b = spare_keys.hash);
DROP TABLE aside; DROP TABLE aside_records; DROP TABLE aside_returns;

-- `way`: password, mail or google, until a passkey or a spare key was shown there. `proof`: what confirmed it last; missing: a passkey.
ALTER TABLE sessions ADD COLUMN way TEXT;
ALTER TABLE sessions ADD COLUMN proof TEXT;
-- What had confirmed when this way was made, if that alone is not worth as much: for seven days it counts as that, see `ways::made_with`.
ALTER TABLE passkeys ADD COLUMN proof TEXT;
ALTER TABLE spare_keys ADD COLUMN proof TEXT;

-- An address counts only once a code that was sent there came back. Nobody else ever sees it.
CREATE TABLE emails (
  user TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, address TEXT NOT NULL UNIQUE, since INTEGER NOT NULL,
  shut INTEGER NOT NULL DEFAULT 0           -- until then it brings no new password: somebody else was in the mailbox
) STRICT, WITHOUT ROWID;
-- The one before, for seven days: its code takes the change back, and nobody else can have it meanwhile.
CREATE TABLE emails_before (
  address TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, until INTEGER NOT NULL,
  code BLOB NOT NULL
) STRICT, WITHOUT ROWID;
-- The newest one counts. The one before it is kept only while the newest is new, for "This wasn't me".
CREATE TABLE passwords (
  id INTEGER PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, hash TEXT NOT NULL, created INTEGER NOT NULL,
  back TEXT REFERENCES returns ON DELETE SET NULL,
  proof TEXT                                -- as in passkeys
) STRICT;
CREATE INDEX passwords_user ON passwords (user);
CREATE INDEX passwords_back ON passwords (back) WHERE back IS NOT NULL;
-- `sub` is the number that stands for the person at Google. We ask for nothing else.
CREATE TABLE googles (
  sub TEXT PRIMARY KEY, user TEXT NOT NULL UNIQUE REFERENCES users ON DELETE CASCADE, since INTEGER NOT NULL,
  shut INTEGER NOT NULL DEFAULT 0           -- until then it opens no new device, for the same reason
) STRICT, WITHOUT ROWID;
-- Devices that were signed in before: a password from there is no surprise. Opens nothing by itself.
CREATE TABLE known (
  hash BLOB PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, session TEXT NOT NULL UNIQUE,
  used INTEGER NOT NULL, back TEXT REFERENCES returns ON DELETE CASCADE
) STRICT, WITHOUT ROWID;
CREATE INDEX known_user ON known (user);
CREATE INDEX known_back ON known (back) WHERE back IS NOT NULL;
-- Steps that wait seven days, because only Google was there to confirm them. Any device can stop them.
CREATE TABLE later (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, what TEXT NOT NULL, arg TEXT NOT NULL,
  device TEXT NOT NULL, at INTEGER NOT NULL, due INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX later_user ON later (user);
