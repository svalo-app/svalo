-- What the app added to a message with the person's consent: details as JSON, and a picture of the screen. Both go again by themselves.
ALTER TABLE feedback ADD COLUMN seen TEXT;
ALTER TABLE feedback ADD COLUMN done_at INTEGER;
CREATE TABLE feedback_pictures (
  n INTEGER PRIMARY KEY REFERENCES feedback ON DELETE CASCADE, jpeg BLOB NOT NULL
) STRICT;

-- What an AI proposes to change in a gym, as JSON. Only for kind "machine".
ALTER TABLE proposals ADD COLUMN detail TEXT;
