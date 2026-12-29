-- For the commands of whoever runs the server (account/operator.rs).
-- Since when the account is paused. Missing: it is not.
ALTER TABLE users ADD COLUMN paused INTEGER;
-- The last day (its start, UTC) on which a sign-in was used that has ended since. Kept for 30 days: a link to get back in
-- has to know that somebody was signed in a moment ago, or signing them out first would hide it.
ALTER TABLE users ADD COLUMN last_day INTEGER;
-- The last day on which a sign-in ended, also one that was not used for long. Kept for 30 days for the same reason.
ALTER TABLE users ADD COLUMN signed_out INTEGER;
-- Sign-ins end in many ways, and none may be forgotten here
CREATE TRIGGER sessions_ended AFTER DELETE ON sessions BEGIN
  UPDATE users SET last_day = max(coalesce(last_day, 0), old.used - old.used % 86400000),
    signed_out = unixepoch() / 86400 * 86400000 WHERE id = old.user;
END;
-- A name for an invite that opens nothing, because commands are written into the log of the machine. Never used twice.
ALTER TABLE invites ADD COLUMN n INTEGER;
UPDATE invites SET n = (SELECT count(*) FROM invites o WHERE o.kind = 'join' AND (o.expires, o.hash) <= (invites.expires, invites.hash)) WHERE kind = 'join';
CREATE UNIQUE INDEX invites_n ON invites (n);
INSERT INTO meta SELECT 'invites', count(*) FROM invites WHERE kind = 'join';
