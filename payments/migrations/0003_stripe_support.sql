-- Preserve existing checkout operations; historical sessions had no add-on.
ALTER TABLE stripe_checkouts ADD COLUMN support INTEGER NOT NULL DEFAULT 0 CHECK(support IN (0,1));
