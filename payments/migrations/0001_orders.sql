CREATE TABLE orders (
 token_hash TEXT PRIMARY KEY NOT NULL CHECK(length(token_hash)=64),
 reference TEXT NOT NULL UNIQUE CHECK(length(reference)=15),
 edition TEXT NOT NULL CHECK(edition IN ('standard','pro','screator')),
 support INTEGER NOT NULL CHECK(support IN (0,1)),
 amount INTEGER NOT NULL CHECK(amount = CASE edition WHEN 'standard' THEN 1000 WHEN 'pro' THEN 1500 WHEN 'screator' THEN 1650 END + support * 500),
 mode TEXT NOT NULL CHECK(mode IN ('test','bank')),
 bank_json TEXT CHECK((mode='test' AND bank_json IS NULL) OR (mode='bank' AND bank_json IS NOT NULL)),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','cancelled')),
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at>created_at),
 paid_at INTEGER,
 receipt_ref TEXT,
 CHECK((status='paid' AND paid_at IS NOT NULL AND receipt_ref IS NOT NULL) OR (status!='paid' AND paid_at IS NULL AND receipt_ref IS NULL)),
 UNIQUE(mode,receipt_ref)
);
CREATE TABLE order_audit (
 id INTEGER PRIMARY KEY,
 reference TEXT NOT NULL REFERENCES orders(reference),
 old_status TEXT,
 new_status TEXT NOT NULL,
 recorded_at INTEGER NOT NULL,
 receipt_ref TEXT
);
CREATE TRIGGER order_created AFTER INSERT ON orders BEGIN
 INSERT INTO order_audit(reference,old_status,new_status,recorded_at) VALUES(NEW.reference,NULL,NEW.status,NEW.created_at);
END;
CREATE TRIGGER order_immutable BEFORE UPDATE ON orders
WHEN NEW.token_hash!=OLD.token_hash OR NEW.reference!=OLD.reference OR NEW.edition!=OLD.edition OR NEW.support!=OLD.support OR NEW.amount!=OLD.amount OR NEW.mode!=OLD.mode OR NEW.bank_json IS NOT OLD.bank_json OR NEW.created_at!=OLD.created_at OR NEW.expires_at!=OLD.expires_at OR OLD.status!='pending' OR NEW.status NOT IN ('paid','cancelled')
BEGIN SELECT RAISE(ABORT,'invalid order transition'); END;
CREATE TRIGGER order_changed AFTER UPDATE ON orders BEGIN
 INSERT INTO order_audit(reference,old_status,new_status,recorded_at,receipt_ref) VALUES(NEW.reference,OLD.status,NEW.status,CAST(strftime('%s','now') AS INTEGER)*1000,NEW.receipt_ref);
END;
