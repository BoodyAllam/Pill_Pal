
PRAGMA foreign_keys = ON;

CREATE TABLE locations (
    id INTEGER PRIMARY KEY,
    governorate_en TEXT NOT NULL,
    governorate_ar TEXT NOT NULL,
    area_en TEXT NOT NULL,
    area_ar TEXT NOT NULL,
    latitude REAL,
    longitude REAL,
    UNIQUE (governorate_en, area_en)
);

CREATE TABLE users (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE CHECK (phone GLOB '+[1-9]*'),
    email TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'USER' CHECK (role IN ('USER','PARTNER','ADMIN')),
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','SUSPENDED','BLOCKED')),
    language TEXT NOT NULL DEFAULT 'ar' CHECK (language IN ('ar','en')),
    location_id INTEGER REFERENCES locations(id) ON DELETE RESTRICT,
    otp_hash TEXT,
    otp_expires_at TEXT,
    otp_attempts INTEGER NOT NULL DEFAULT 0 CHECK (otp_attempts BETWEEN 0 AND 3),
    policy_accepted_at TEXT,
    partner_type TEXT CHECK (partner_type IN ('PHARMACY','NGO')),
    license_no TEXT UNIQUE,
    license_expiry TEXT,
    address TEXT,
    latitude REAL,
    longitude REAL,
    working_hours TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    deleted_at TEXT,
    CONSTRAINT ck_users_partner CHECK (role <> 'PARTNER' OR (partner_type IS NOT NULL AND license_no IS NOT NULL AND license_expiry IS NOT NULL AND address IS NOT NULL AND latitude IS NOT NULL AND longitude IS NOT NULL AND location_id IS NOT NULL)),
    CONSTRAINT ck_users_active CHECK (status <> 'ACTIVE' OR role <> 'USER' OR policy_accepted_at IS NOT NULL)
);

CREATE TABLE notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    channel TEXT NOT NULL CHECK (channel IN ('PUSH','IN_APP','SMS')),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE categories (
    id INTEGER PRIMARY KEY,
    name_en TEXT NOT NULL UNIQUE,
    name_ar TEXT
);

CREATE TABLE medicines (
    id TEXT PRIMARY KEY,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    name_en TEXT NOT NULL,
    name_ar TEXT,
    active_ingredient TEXT NOT NULL,
    strength TEXT NOT NULL,
    dosage_form TEXT NOT NULL,
    rx_required INTEGER NOT NULL DEFAULT 0 CHECK (rx_required IN (0,1)),
    is_restricted INTEGER NOT NULL DEFAULT 0 CHECK (is_restricted IN (0,1)),
    restriction_reason TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE (name_en, strength, dosage_form),
    CONSTRAINT ck_medicines_restr CHECK (is_restricted = 0 OR restriction_reason IS NOT NULL)
);

CREATE TABLE listings (
    id TEXT PRIMARY KEY,
    listing_no TEXT NOT NULL UNIQUE,
    donor_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE RESTRICT,
    location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    available_qty INTEGER NOT NULL,
    unit TEXT NOT NULL,
    expiry_date TEXT NOT NULL,
    batch_no TEXT,
    storage TEXT NOT NULL CHECK (storage IN ('ROOM','COOL','REFRIGERATED')),
    packaging TEXT NOT NULL CHECK (packaging IN ('SEALED','INTACT_BLISTER')),
    status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW','INFO_REQUESTED','PUBLISHED','RESERVED','COMPLETED','REJECTED','WITHDRAWN','EXPIRED','UNPUBLISHED')),
    declaration_accepted INTEGER NOT NULL CHECK (declaration_accepted = 1),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    deleted_at TEXT,
    CONSTRAINT ck_listings_avail CHECK (available_qty BETWEEN 0 AND quantity)
);

CREATE TABLE listing_images (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE (listing_id, sort_order)
);

CREATE TABLE reviews (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    reviewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    decision TEXT NOT NULL CHECK (decision IN ('APPROVE','REJECT','REQUEST_INFO','UNPUBLISH')),
    chk_identity INTEGER NOT NULL DEFAULT 0 CHECK (chk_identity IN (0,1)),
    chk_expiry INTEGER NOT NULL DEFAULT 0 CHECK (chk_expiry IN (0,1)),
    chk_packaging INTEGER NOT NULL DEFAULT 0 CHECK (chk_packaging IN (0,1)),
    chk_storage INTEGER NOT NULL DEFAULT 0 CHECK (chk_storage IN (0,1)),
    chk_not_restricted INTEGER NOT NULL DEFAULT 0 CHECK (chk_not_restricted IN (0,1)),
    reason TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    CONSTRAINT ck_reviews_approve CHECK (decision <> 'APPROVE' OR (chk_identity + chk_expiry + chk_packaging + chk_storage + chk_not_restricted) = 5),
    CONSTRAINT ck_reviews_reason CHECK (decision = 'APPROVE' OR reason IS NOT NULL)
);

CREATE TABLE reports (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE RESTRICT,
    reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    category TEXT NOT NULL CHECK (category IN ('FAKE','RESTRICTED','SALE_ATTEMPT','ABUSE','OTHER')),
    details TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACTIONED','DISMISSED')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE requests (
    id TEXT PRIMARY KEY,
    request_no TEXT NOT NULL UNIQUE,
    listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE RESTRICT,
    seeker_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    partner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED','ACCEPTED','RECEIVED','READY','COMPLETED','DECLINED','EXPIRED','CANCELLED','REJECTED')),
    prescription_path TEXT,
    respond_by TEXT NOT NULL,
    reason TEXT,
    dropoff_code TEXT UNIQUE,
    collection_code TEXT UNIQUE,
    inspection TEXT NOT NULL DEFAULT 'PENDING' CHECK (inspection IN ('PENDING','PASSED','FAILED')),
    inspection_note TEXT,
    identity_checked INTEGER NOT NULL DEFAULT 0 CHECK (identity_checked IN (0,1)),
    released_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    CONSTRAINT ck_requests_codes CHECK (status IN ('SUBMITTED','DECLINED','EXPIRED','CANCELLED') OR (dropoff_code IS NOT NULL AND collection_code IS NOT NULL)),
    CONSTRAINT ck_requests_reason CHECK (status NOT IN ('DECLINED','CANCELLED','REJECTED') OR reason IS NOT NULL),
    CONSTRAINT ck_requests_fail CHECK (inspection <> 'FAILED' OR inspection_note IS NOT NULL),
    CONSTRAINT ck_requests_done CHECK (status <> 'COMPLETED' OR (inspection = 'PASSED' AND identity_checked = 1 AND released_at IS NOT NULL))
);

CREATE INDEX ix_users_location_id ON users(location_id);
CREATE INDEX ix_notifications_user_id ON notifications(user_id);
CREATE INDEX ix_medicines_category_id ON medicines(category_id);
CREATE INDEX ix_listings_donor_id ON listings(donor_id);
CREATE INDEX ix_listings_medicine_id ON listings(medicine_id);
CREATE INDEX ix_listings_location_id ON listings(location_id);
CREATE INDEX ix_reviews_listing_id ON reviews(listing_id);
CREATE INDEX ix_reviews_reviewer_id ON reviews(reviewer_id);
CREATE INDEX ix_reports_listing_id ON reports(listing_id);
CREATE INDEX ix_reports_reporter_id ON reports(reporter_id);
CREATE INDEX ix_requests_listing_id ON requests(listing_id);
CREATE INDEX ix_requests_seeker_id ON requests(seeker_id);
CREATE INDEX ix_requests_partner_id ON requests(partner_id);
CREATE INDEX ix_users_role ON users(role, status);
CREATE INDEX ix_listings_search ON listings(status, location_id, expiry_date);
CREATE INDEX ix_medicines_name ON medicines(name_en COLLATE NOCASE);

CREATE TRIGGER trg_listing_insert BEFORE INSERT ON listings
BEGIN
  SELECT RAISE(ABORT, 'Expiry date must be at least 90 days away')
   WHERE NEW.expiry_date < date('now', '+90 days');
  SELECT RAISE(ABORT, 'This medicine is restricted and cannot be listed')
   WHERE (SELECT is_restricted FROM medicines WHERE id = NEW.medicine_id) = 1;
END;

CREATE TRIGGER trg_listing_publish BEFORE UPDATE OF status ON listings
WHEN NEW.status = 'PUBLISHED' AND OLD.status NOT IN ('PUBLISHED','RESERVED')
BEGIN
  SELECT RAISE(ABORT, 'Listing has no approved review')
   WHERE COALESCE((SELECT decision FROM reviews WHERE listing_id = NEW.id ORDER BY created_at DESC, rowid DESC LIMIT 1), '') <> 'APPROVE';
END;

CREATE TRIGGER trg_review_admin BEFORE INSERT ON reviews
BEGIN
  SELECT RAISE(ABORT, 'Only an ADMIN can review listings')
   WHERE COALESCE((SELECT role FROM users WHERE id = NEW.reviewer_id), '') <> 'ADMIN';
END;

CREATE TRIGGER trg_listing_closed AFTER UPDATE OF status ON listings
WHEN NEW.status IN ('UNPUBLISHED','EXPIRED','WITHDRAWN') AND OLD.status <> NEW.status
BEGIN
  UPDATE requests SET status = 'CANCELLED', reason = 'Listing ' || lower(NEW.status)
   WHERE listing_id = NEW.id AND status = 'SUBMITTED';
END;

CREATE TRIGGER trg_request_insert BEFORE INSERT ON requests
BEGIN
  SELECT RAISE(ABORT, 'Listing is not available') WHERE (SELECT status FROM listings WHERE id = NEW.listing_id) <> 'PUBLISHED';
  SELECT RAISE(ABORT, 'Quantity exceeds available quantity') WHERE NEW.quantity > (SELECT available_qty FROM listings WHERE id = NEW.listing_id);
  SELECT RAISE(ABORT, 'You cannot request your own listing') WHERE NEW.seeker_id = (SELECT donor_id FROM listings WHERE id = NEW.listing_id);
  SELECT RAISE(ABORT, 'A prescription is required for this medicine')
   WHERE NEW.prescription_path IS NULL
     AND (SELECT m.rx_required FROM listings l JOIN medicines m ON m.id = l.medicine_id WHERE l.id = NEW.listing_id) = 1;
  SELECT RAISE(ABORT, 'Maximum of 3 active requests reached')
   WHERE (SELECT count(*) FROM requests WHERE seeker_id = NEW.seeker_id AND status IN ('SUBMITTED','ACCEPTED','RECEIVED','READY')) >= 3;
  SELECT RAISE(ABORT, 'Selected partner is not an active, licensed partner')
   WHERE NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.partner_id AND role = 'PARTNER' AND status = 'ACTIVE'
                       AND license_expiry >= date('now') AND deleted_at IS NULL);
END;

CREATE TRIGGER trg_request_reserve AFTER UPDATE OF status ON requests
WHEN NEW.status = 'ACCEPTED' AND OLD.status = 'SUBMITTED'
BEGIN
  UPDATE listings SET available_qty = available_qty - NEW.quantity,
         status = CASE WHEN available_qty - NEW.quantity = 0 THEN 'RESERVED' ELSE status END
   WHERE id = NEW.listing_id;
END;
CREATE TRIGGER trg_request_release AFTER UPDATE OF status ON requests
WHEN OLD.status IN ('ACCEPTED','RECEIVED','READY') AND NEW.status IN ('CANCELLED','EXPIRED','REJECTED')
BEGIN
  UPDATE listings SET available_qty = available_qty + NEW.quantity,
         status = CASE WHEN status = 'RESERVED' THEN 'PUBLISHED' ELSE status END
   WHERE id = NEW.listing_id;
END;

-- ================= Views =================
CREATE VIEW vw_public_listings AS
SELECT l.id, l.listing_no, m.name_en, m.name_ar, m.active_ingredient, m.strength, m.dosage_form,
       l.available_qty, l.unit, l.expiry_date, loc.governorate_en, loc.area_en, loc.latitude, loc.longitude
  FROM listings l
  JOIN medicines m ON m.id = l.medicine_id
  JOIN locations loc ON loc.id = l.location_id
 WHERE l.status = 'PUBLISHED' AND l.deleted_at IS NULL AND l.available_qty > 0;

CREATE VIEW vw_active_partners AS
SELECT u.id, u.full_name AS partner_name, u.partner_type, u.phone, u.address, u.latitude, u.longitude, u.working_hours,
       loc.governorate_en, loc.area_en
  FROM users u JOIN locations loc ON loc.id = u.location_id
 WHERE u.role = 'PARTNER' AND u.status = 'ACTIVE' AND u.license_expiry >= date('now') AND u.deleted_at IS NULL;

-- ================= Reference data =================
INSERT INTO categories (id, name_en, name_ar) VALUES
 (1,'Analgesics','مسكنات'),(2,'Antibiotics','مضادات حيوية'),(3,'Cardiovascular','القلب والأوعية'),(4,'Diabetes','السكري'),
 (5,'Respiratory','الجهاز التنفسي'),(6,'Gastrointestinal','الجهاز الهضمي'),(7,'Vitamins & Supplements','فيتامينات ومكملات'),
 (8,'Dermatology','الجلدية'),(9,'Other','أخرى');
-- One row per area. Starter data: each governorate capital plus main Cairo and Giza districts. Add more areas as needed.
INSERT INTO locations (id, governorate_en, governorate_ar, area_en, area_ar) VALUES
 (1,'Cairo','القاهرة','Nasr City','مدينة نصر'),(2,'Cairo','القاهرة','Heliopolis','مصر الجديدة'),(3,'Cairo','القاهرة','Maadi','المعادي'),
 (4,'Cairo','القاهرة','New Cairo','القاهرة الجديدة'),(5,'Cairo','القاهرة','Downtown','وسط البلد'),
 (6,'Giza','الجيزة','Dokki','الدقي'),(7,'Giza','الجيزة','Mohandessin','المهندسين'),(8,'Giza','الجيزة','6th of October','السادس من أكتوبر'),
 (9,'Giza','الجيزة','Haram','الهرم'),(10,'Alexandria','الإسكندرية','Alexandria','الإسكندرية'),
 (11,'Qalyubia','القليوبية','Banha','بنها'),(12,'Sharqia','الشرقية','Zagazig','الزقازيق'),(13,'Dakahlia','الدقهلية','Mansoura','المنصورة'),
 (14,'Gharbia','الغربية','Tanta','طنطا'),(15,'Monufia','المنوفية','Shibin El Kom','شبين الكوم'),(16,'Beheira','البحيرة','Damanhur','دمنهور'),
 (17,'Kafr El Sheikh','كفر الشيخ','Kafr El Sheikh','كفر الشيخ'),(18,'Damietta','دمياط','Damietta','دمياط'),
 (19,'Port Said','بورسعيد','Port Said','بورسعيد'),(20,'Ismailia','الإسماعيلية','Ismailia','الإسماعيلية'),(21,'Suez','السويس','Suez','السويس'),
 (22,'North Sinai','شمال سيناء','Arish','العريش'),(23,'South Sinai','جنوب سيناء','El Tor','الطور'),(24,'Red Sea','البحر الأحمر','Hurghada','الغردقة'),
 (25,'Faiyum','الفيوم','Faiyum','الفيوم'),(26,'Beni Suef','بني سويف','Beni Suef','بني سويف'),(27,'Minya','المنيا','Minya','المنيا'),
 (28,'Asyut','أسيوط','Asyut','أسيوط'),(29,'Sohag','سوهاج','Sohag','سوهاج'),(30,'Qena','قنا','Qena','قنا'),(31,'Luxor','الأقصر','Luxor','الأقصر'),
 (32,'Aswan','أسوان','Aswan','أسوان'),(33,'New Valley','الوادي الجديد','Kharga','الخارجة'),(34,'Matrouh','مطروح','Marsa Matrouh','مرسى مطروح');

