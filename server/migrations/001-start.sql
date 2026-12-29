-- Numbered, and never edited after a release: a change is a new file (code rule S4).
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT, WITHOUT ROWID;

CREATE TABLE users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, owner INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0            -- counts every change to this person's records
) STRICT, WITHOUT ROWID;

CREATE TABLE passkeys (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  name TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER
) STRICT, WITHOUT ROWID;
CREATE INDEX passkeys_user ON passkeys (user);

CREATE TABLE sessions (
  hash BLOB PRIMARY KEY, id TEXT NOT NULL UNIQUE, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  device TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL,
  passkey_at INTEGER                        -- last time a passkey was used in it, null after pairing
) STRICT, WITHOUT ROWID;
CREATE INDEX sessions_user ON sessions (user);

-- Codes that let someone in once. join: a new person. recover: a new passkey for "user". coach: access to "user".
CREATE TABLE invites (
  hash BLOB PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('join', 'recover', 'coach')),
  user TEXT REFERENCES users ON DELETE CASCADE,
  maker TEXT REFERENCES users ON DELETE SET NULL, -- shown to whoever opens it
  owner INTEGER NOT NULL DEFAULT 0, history INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE records (
  user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, kind TEXT NOT NULL, id TEXT NOT NULL,
  rev INTEGER NOT NULL, base INTEGER NOT NULL, body TEXT, by TEXT NOT NULL, session TEXT, at INTEGER NOT NULL,
  PRIMARY KEY (user, kind, id)
) STRICT, WITHOUT ROWID;
CREATE UNIQUE INDEX records_rev ON records (user, rev);

-- What records held before they were replaced or deleted.
CREATE TABLE versions (
  user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, kind TEXT NOT NULL, id TEXT NOT NULL,
  rev INTEGER NOT NULL, body TEXT, by TEXT NOT NULL, at INTEGER NOT NULL, replaced INTEGER NOT NULL,
  PRIMARY KEY (user, kind, id, rev)
) STRICT, WITHOUT ROWID;
CREATE INDEX versions_replaced ON versions (replaced);

CREATE TABLE gyms (id TEXT PRIMARY KEY, rev INTEGER NOT NULL UNIQUE, body TEXT NOT NULL) STRICT, WITHOUT ROWID;
CREATE TABLE gym_edits (
  n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, gym TEXT NOT NULL REFERENCES gyms ON DELETE CASCADE,
  user TEXT REFERENCES users ON DELETE SET NULL, at INTEGER NOT NULL,
  field TEXT NOT NULL, key TEXT, was TEXT NOT NULL, now TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX gym_edits_gym ON gym_edits (gym, n);
CREATE INDEX gym_edits_user ON gym_edits (user);

CREATE TABLE coaches (
  id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  coach TEXT NOT NULL REFERENCES users ON DELETE CASCADE, history INTEGER NOT NULL, since INTEGER NOT NULL,
  UNIQUE (person, coach), CHECK (person <> coach)
) STRICT, WITHOUT ROWID;
CREATE INDEX coaches_coach ON coaches (coach);

CREATE TABLE notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0, undone INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL, who TEXT NOT NULL, coach TEXT, template TEXT, template_name TEXT,
  rev_before INTEGER, rev_after INTEGER
) STRICT;
CREATE INDEX notices_user ON notices (user, id);

CREATE TABLE ai_clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, redirects TEXT NOT NULL, created INTEGER NOT NULL) STRICT, WITHOUT ROWID;
CREATE TABLE ai_connections (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('key', 'app')), client TEXT, history INTEGER NOT NULL,
  created INTEGER NOT NULL, used INTEGER
) STRICT, WITHOUT ROWID;
CREATE INDEX ai_connections_user ON ai_connections (user);
CREATE TABLE ai_tokens (
  hash BLOB PRIMARY KEY, connection TEXT NOT NULL REFERENCES ai_connections ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('key', 'access', 'refresh')), expires INTEGER, rotated INTEGER
) STRICT, WITHOUT ROWID;
CREATE INDEX ai_tokens_connection ON ai_tokens (connection);

CREATE TABLE proposals (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, who TEXT NOT NULL,
  connection TEXT, at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'open', decided INTEGER,
  kind TEXT NOT NULL, template TEXT, base INTEGER, name TEXT NOT NULL, gym TEXT NOT NULL, items TEXT NOT NULL, reason TEXT NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX proposals_user ON proposals (user, at);
