-- The sender decides whether the owner of the server sees their name. The message still belongs to them.
ALTER TABLE feedback ADD COLUMN nameless INTEGER NOT NULL DEFAULT 0;
