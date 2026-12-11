-- Stripe-derived payment state. No card details or customer personal data.
ALTER TABLE stripe_checkouts ADD COLUMN payment_state TEXT NOT NULL DEFAULT 'unverified' CHECK(payment_state IN ('unverified','pending','processing','failed','expired','paid','free','refund_pending','partially_refunded','refunded'));
ALTER TABLE stripe_checkouts ADD COLUMN currency TEXT;
ALTER TABLE stripe_checkouts ADD COLUMN amount_total INTEGER;
ALTER TABLE stripe_checkouts ADD COLUMN amount_refunded INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stripe_checkouts ADD COLUMN refund_pending INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stripe_checkouts ADD COLUMN payment_intent_id TEXT;
ALTER TABLE stripe_checkouts ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stripe_checkouts ADD COLUMN verified_at INTEGER;
CREATE UNIQUE INDEX stripe_payment_intent_unique ON stripe_checkouts(payment_intent_id) WHERE payment_intent_id IS NOT NULL;

CREATE TABLE stripe_webhook_events (
 event_id TEXT PRIMARY KEY NOT NULL,
 event_type TEXT NOT NULL,
 token_hash TEXT NOT NULL REFERENCES stripe_checkouts(token_hash),
 session_id TEXT NOT NULL,
 expected_revision INTEGER NOT NULL,
 payment_state TEXT NOT NULL,
 currency TEXT NOT NULL,
 amount_total INTEGER NOT NULL CHECK(amount_total>=0),
 amount_refunded INTEGER NOT NULL CHECK(amount_refunded>=0 AND amount_refunded<=amount_total),
 refund_pending INTEGER NOT NULL CHECK(refund_pending>=0 AND refund_pending+amount_refunded<=amount_total),
 payment_intent_id TEXT,
 processed_at INTEGER NOT NULL
);
-- Event insertion and state update are atomic, with optimistic concurrency.
CREATE TRIGGER stripe_event_guard BEFORE INSERT ON stripe_webhook_events
WHEN NOT EXISTS(SELECT 1 FROM stripe_webhook_events WHERE event_id=NEW.event_id)
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM stripe_checkouts WHERE token_hash=NEW.token_hash AND revision=NEW.expected_revision AND (session_id IS NULL OR session_id=NEW.session_id) AND (payment_intent_id IS NULL OR payment_intent_id IS NEW.payment_intent_id)) THEN RAISE(ABORT,'stripe_reconcile_retry') END;
END;
CREATE TRIGGER stripe_event_apply AFTER INSERT ON stripe_webhook_events
BEGIN
 UPDATE stripe_checkouts SET session_id=NEW.session_id,payment_state=NEW.payment_state,currency=NEW.currency,amount_total=NEW.amount_total,amount_refunded=NEW.amount_refunded,refund_pending=NEW.refund_pending,payment_intent_id=NEW.payment_intent_id,verified_at=NEW.processed_at,revision=revision+1 WHERE token_hash=NEW.token_hash;
END;
