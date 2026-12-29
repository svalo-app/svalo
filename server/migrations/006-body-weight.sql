-- A coach and an AI may see the body weight that was saved with a workout. Its own switch beside history, off at first for everybody.
ALTER TABLE invites ADD COLUMN weight INTEGER NOT NULL DEFAULT 0;
ALTER TABLE coaches ADD COLUMN weight INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_connections ADD COLUMN weight INTEGER NOT NULL DEFAULT 0;
