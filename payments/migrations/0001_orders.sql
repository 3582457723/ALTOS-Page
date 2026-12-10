CREATE TABLE orders (
 id TEXT PRIMARY KEY NOT NULL,
 edition TEXT NOT NULL CHECK (edition IN ('standard','pro','screator')),
 support INTEGER NOT NULL CHECK (support IN (0,1)),
 amount INTEGER NOT NULL CHECK (amount = CASE edition WHEN 'standard' THEN 1000 WHEN 'pro' THEN 1500 WHEN 'screator' THEN 1650 END + support * 500),
 status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired')),
 session_id TEXT UNIQUE,
 created_at INTEGER NOT NULL,
 paid_at INTEGER
);
