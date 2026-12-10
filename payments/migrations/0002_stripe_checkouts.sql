-- Separate Stripe Checkout operations; never change the bank-transfer ledger.
CREATE TABLE stripe_checkouts (
 token_hash TEXT PRIMARY KEY NOT NULL CHECK(length(token_hash)=64),
 edition TEXT NOT NULL CHECK(edition IN ('standard','pro','screator')),
 price_id TEXT NOT NULL,
 request_params TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 session_id TEXT UNIQUE
);
