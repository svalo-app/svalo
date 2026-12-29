-- Somebody came back into an account without its passkey: with the spare key, or with a link from whoever runs the server.
-- Until `until` everything that grew out of it is new: it may read and train, but not lock out or let in anybody, and an older
-- device can take all of it back at once.
CREATE TABLE returns (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  how TEXT NOT NULL CHECK (how IN ('spare', 'link')), device TEXT NOT NULL, at INTEGER NOT NULL, until INTEGER NOT NULL,
  -- settled: nobody objected, or a second older way in was shown. refused: "This wasn't me". Both are kept for 30 days
  state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'settled', 'refused')),
  seq INTEGER NOT NULL,                     -- where the person's records stood. A new sign-in pushes out nothing older
  spare BLOB                                -- the hash of the spare key that was used
) STRICT, WITHOUT ROWID;
CREATE INDEX returns_user ON returns (user);
-- Records that a new sign-in changed. `rev` is what stood there right before, 0 for nothing: that version stays, and can be put back.
CREATE TABLE return_records (
  back TEXT NOT NULL REFERENCES returns ON DELETE CASCADE, kind TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL,
  hurt INTEGER NOT NULL DEFAULT 0,          -- something that hurt was taken out. It leaves the old versions once this is settled
  PRIMARY KEY (back, kind, id)
) STRICT, WITHOUT ROWID;
-- `back` is what something grew out of. Missing: it is as good as any other.
ALTER TABLE sessions ADD COLUMN back TEXT REFERENCES returns ON DELETE SET NULL;
ALTER TABLE passkeys ADD COLUMN back TEXT REFERENCES returns ON DELETE SET NULL;
-- One for each person, and a second one only while it is new. The server never gets the key itself, see docs/api.md.
CREATE TABLE spare_keys (
  hash BLOB PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, created INTEGER NOT NULL,
  doubtful INTEGER NOT NULL DEFAULT 0,      -- came back with an older copy of the database, and may have been replaced since
  back TEXT REFERENCES returns ON DELETE SET NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX spare_keys_user ON spare_keys (user);
CREATE INDEX sessions_back ON sessions (back) WHERE back IS NOT NULL;
CREATE INDEX passkeys_back ON passkeys (back) WHERE back IS NOT NULL;
CREATE INDEX spare_keys_back ON spare_keys (back) WHERE back IS NOT NULL;
-- A link for a person who is here already works from `starts` on, and not once a device of theirs has stopped it.
ALTER TABLE invites ADD COLUMN starts INTEGER;
ALTER TABLE invites ADD COLUMN stopped INTEGER NOT NULL DEFAULT 0;
