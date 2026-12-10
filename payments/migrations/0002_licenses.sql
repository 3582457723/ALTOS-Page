CREATE TABLE licenses (
 id TEXT PRIMARY KEY REFERENCES orders(reference),
 key_hash TEXT NOT NULL UNIQUE CHECK(length(key_hash)=64),
 edition TEXT NOT NULL CHECK(edition IN ('standard','pro','screator')),
 mode TEXT NOT NULL CHECK(mode IN ('test','bank')),
 issued_at INTEGER NOT NULL,
 support_until INTEGER NOT NULL CHECK(support_until>issued_at),
 revoked_at INTEGER CHECK(revoked_at IS NULL OR revoked_at>=issued_at)
);
CREATE TABLE license_devices (
 license_id TEXT PRIMARY KEY REFERENCES licenses(id),
 device_hash TEXT NOT NULL CHECK(length(device_hash)=64),
 activated_at INTEGER NOT NULL
);
CREATE TABLE license_audit (
 id INTEGER PRIMARY KEY,
 license_id TEXT NOT NULL REFERENCES licenses(id),
 event TEXT NOT NULL CHECK(event IN ('issued','activated','deactivated','revoked')),
 device_hash TEXT,
 recorded_at INTEGER NOT NULL
);
CREATE TRIGGER license_paid_only BEFORE INSERT ON licenses
WHEN NOT EXISTS(SELECT 1 FROM orders WHERE reference=NEW.id AND status='paid' AND mode=NEW.mode AND edition=NEW.edition)
BEGIN SELECT RAISE(ABORT,'paid order required'); END;
CREATE TRIGGER license_immutable BEFORE UPDATE ON licenses
WHEN NEW.id!=OLD.id OR NEW.key_hash!=OLD.key_hash OR NEW.edition!=OLD.edition OR NEW.mode!=OLD.mode OR NEW.issued_at!=OLD.issued_at OR NEW.support_until!=OLD.support_until OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
BEGIN SELECT RAISE(ABORT,'invalid license transition'); END;
CREATE TRIGGER license_issued AFTER INSERT ON licenses BEGIN
 INSERT INTO license_audit(license_id,event,recorded_at) VALUES(NEW.id,'issued',NEW.issued_at);
END;
CREATE TRIGGER license_revoked AFTER UPDATE ON licenses BEGIN
 INSERT INTO license_audit(license_id,event,recorded_at) VALUES(NEW.id,'revoked',NEW.revoked_at);
 DELETE FROM license_devices WHERE license_id=NEW.id;
END;
CREATE TRIGGER device_active_only BEFORE INSERT ON license_devices
WHEN NOT EXISTS(SELECT 1 FROM licenses WHERE id=NEW.license_id AND revoked_at IS NULL)
BEGIN SELECT RAISE(ABORT,'license inactive'); END;
CREATE TRIGGER device_immutable BEFORE UPDATE ON license_devices BEGIN
 SELECT RAISE(ABORT,'device binding immutable');
END;
CREATE TRIGGER device_activated AFTER INSERT ON license_devices BEGIN
 INSERT INTO license_audit(license_id,event,device_hash,recorded_at) VALUES(NEW.license_id,'activated',NEW.device_hash,NEW.activated_at);
END;
CREATE TRIGGER device_deactivated AFTER DELETE ON license_devices BEGIN
 INSERT INTO license_audit(license_id,event,device_hash,recorded_at) VALUES(OLD.license_id,'deactivated',OLD.device_hash,CAST(strftime('%s','now') AS INTEGER)*1000);
END;
