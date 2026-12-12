-- Furnora schema. Idempotent: safe to run on every start.

CREATE TABLE IF NOT EXISTS users (
  id            BIGSERIAL PRIMARY KEY,
  name          TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  email         TEXT NOT NULL CHECK (char_length(email) <= 254),
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (lower(email));

-- Only a SHA-256 hash of the session token is stored, never the token itself.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS rooms (
  id         TEXT PRIMARY KEY,
  label      TEXT NOT NULL,
  image      TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS categories (
  id          TEXT PRIMARY KEY,
  label       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  short_name  TEXT NOT NULL,
  room_id     TEXT NOT NULL REFERENCES rooms(id),
  category_id TEXT NOT NULL REFERENCES categories(id),
  type        TEXT NOT NULL,
  finish      TEXT NOT NULL,
  price       INTEGER NOT NULL CHECK (price > 0),
  rating      NUMERIC(2,1) NOT NULL DEFAULT 0,
  reviews     INTEGER NOT NULL DEFAULT 0,
  added       DATE NOT NULL,
  image       TEXT NOT NULL,
  room_image  TEXT NOT NULL,
  description TEXT NOT NULL,
  dimensions  TEXT NOT NULL,
  materials   TEXT NOT NULL,
  finishes    TEXT[] NOT NULL DEFAULT '{}',
  specs       JSONB NOT NULL DEFAULT '[]',
  keywords    TEXT[] NOT NULL DEFAULT '{}',
  model       JSONB,                      -- null = no 3D model; the UI falls back to the photograph
  search_text TEXT NOT NULL DEFAULT '',
  stock_qty   INTEGER NOT NULL DEFAULT 12 CHECK (stock_qty >= 0)
);
-- Existing databases created before stock tracking:
ALTER TABLE products ADD COLUMN IF NOT EXISTS stock_qty INTEGER NOT NULL DEFAULT 12;
CREATE INDEX IF NOT EXISTS products_room_idx ON products (room_id);
CREATE INDEX IF NOT EXISTS products_category_idx ON products (category_id);
CREATE INDEX IF NOT EXISTS products_price_idx ON products (price);

CREATE TABLE IF NOT EXISTS cart_items (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT   NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty        INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 10),
  finish     TEXT,
  added_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE IF NOT EXISTS wishlist_items (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT   NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  added_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);

-- "Notify me" requests for out-of-stock pieces. Emails are collected here; sending is out of scope.
CREATE TABLE IF NOT EXISTS notify_requests (
  id         BIGSERIAL PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  email      TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (product_id, email)
);
CREATE INDEX IF NOT EXISTS notify_requests_product_idx ON notify_requests (product_id);

-- ---- Admin panel ----
-- Roles: 'customer' (default) or 'admin' (the owner). The owner is seeded from ADMIN_EMAIL / ADMIN_PASSWORD on migrate.
ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin'));

-- 'catalog' rows come from server/data/catalog.js and are refreshed by `npm run seed`; rows created or edited in the
-- admin panel become 'admin' and are never overwritten or deleted by the seed.
ALTER TABLE rooms      ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'catalog';
ALTER TABLE categories ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'catalog';
ALTER TABLE products   ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'catalog';

-- Photo-to-3D generation jobs (the work runs server-side; see server/model3d.js).
CREATE TABLE IF NOT EXISTS model_jobs (
  id          BIGSERIAL PRIMARY KEY,
  product_id  TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  provider    TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  external_id TEXT,
  progress    INTEGER NOT NULL DEFAULT 0,
  error       TEXT,
  created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS model_jobs_product_idx ON model_jobs (product_id, id DESC);

-- ---- User profile ----
-- All optional; existing rows (and the seeded owner) simply keep NULLs.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone          TEXT CHECK (char_length(phone) <= 20);
ALTER TABLE users ADD COLUMN IF NOT EXISTS address_street TEXT CHECK (char_length(address_street) <= 120);
ALTER TABLE users ADD COLUMN IF NOT EXISTS address_city   TEXT CHECK (char_length(address_city) <= 60);
ALTER TABLE users ADD COLUMN IF NOT EXISTS address_postal TEXT CHECK (char_length(address_postal) <= 12);
ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth  DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS residency      TEXT CHECK (char_length(residency) <= 60);

-- ---- Marketplace (multi-vendor, PKR, launch city Lahore) ----
-- Seller profile + plan/wallet counters on users. The 3 free sales and the
-- Basic 3 active listings are SEPARATE counters (free_sales_used tracks
-- commission-free sales only); commission is 7% after the first 3 free sales.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_seller       BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS store_name      TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS store_city      TEXT NOT NULL DEFAULT 'Lahore';
ALTER TABLE users ADD COLUMN IF NOT EXISTS store_phone     TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp         TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS seller_rating    NUMERIC(2,1) NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS seller_reviews   INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS seller_sales     INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS response_time    TEXT NOT NULL DEFAULT '~2 hours';
ALTER TABLE users ADD COLUMN IF NOT EXISTS verified_seller  BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS top_seller       BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan             TEXT NOT NULL DEFAULT 'basic' CHECK (plan IN ('basic', 'pro', 'premium'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS free_sales_used  INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS conversions_used INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS wallet_balance   INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS users_sellers_idx ON users (is_seller) WHERE is_seller;

-- Seller-owned listing fields on products.
ALTER TABLE products ADD COLUMN IF NOT EXISTS seller_id       BIGINT REFERENCES users(id);
ALTER TABLE products ADD COLUMN IF NOT EXISTS condition       TEXT NOT NULL DEFAULT 'new' CHECK (condition IN ('new', 'used'));
ALTER TABLE products ADD COLUMN IF NOT EXISTS city            TEXT NOT NULL DEFAULT 'Lahore';
ALTER TABLE products ADD COLUMN IF NOT EXISTS delivery_charge INTEGER NOT NULL DEFAULT 1500;
ALTER TABLE products ADD COLUMN IF NOT EXISTS delivery_days   TEXT NOT NULL DEFAULT '2-3 days';
ALTER TABLE products ADD COLUMN IF NOT EXISTS moderation      TEXT NOT NULL DEFAULT 'live' CHECK (moderation IN ('pending', 'live', 'rejected'));
ALTER TABLE products ADD COLUMN IF NOT EXISTS promoted        BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS promotion_type  TEXT;
CREATE INDEX IF NOT EXISTS products_seller_idx ON products (seller_id);
CREATE INDEX IF NOT EXISTS products_city_idx ON products (city);
CREATE INDEX IF NOT EXISTS products_moderation_idx ON products (moderation);

CREATE TABLE IF NOT EXISTS orders (
  id               BIGSERIAL PRIMARY KEY,
  number           TEXT UNIQUE,
  buyer_id         BIGINT REFERENCES users(id),
  seller_id        BIGINT REFERENCES users(id),
  status           TEXT NOT NULL DEFAULT 'placed' CHECK (status IN ('placed', 'confirmed', 'out_for_delivery', 'delivered', 'review_requested')),
  payment_method   TEXT,
  delivery_method  TEXT NOT NULL DEFAULT 'self',
  subtotal         INTEGER,
  delivery_charge  INTEGER,
  total            INTEGER,
  commission       INTEGER,
  net_payout       INTEGER,
  address_street   TEXT,
  address_city     TEXT,
  address_phone    TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_buyer_idx ON orders (buyer_id);
CREATE INDEX IF NOT EXISTS orders_seller_idx ON orders (seller_id);

CREATE TABLE IF NOT EXISTS order_items (
  id         BIGSERIAL PRIMARY KEY,
  order_id   BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id),
  qty        INTEGER,
  price      INTEGER,
  finish     TEXT
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);

CREATE TABLE IF NOT EXISTS chats (
  id         BIGSERIAL PRIMARY KEY,
  product_id TEXT REFERENCES products(id),
  buyer_id   BIGINT REFERENCES users(id),
  seller_id  BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (product_id, buyer_id)
);
CREATE INDEX IF NOT EXISTS chats_buyer_idx ON chats (buyer_id);
CREATE INDEX IF NOT EXISTS chats_seller_idx ON chats (seller_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id         BIGSERIAL PRIMARY KEY,
  chat_id    BIGINT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  sender_id  BIGINT REFERENCES users(id),
  text       TEXT,
  image_url  TEXT,
  read       BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_chat_idx ON chat_messages (chat_id);

CREATE TABLE IF NOT EXISTS reviews (
  id           BIGSERIAL PRIMARY KEY,
  product_id   TEXT REFERENCES products(id),
  buyer_id     BIGINT REFERENCES users(id),
  order_id     BIGINT REFERENCES orders(id),
  rating       INTEGER CHECK (rating BETWEEN 1 AND 5),
  text         TEXT,
  photos       JSONB NOT NULL DEFAULT '[]',
  seller_reply TEXT,
  verified     BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reviews_product_idx ON reviews (product_id);

CREATE TABLE IF NOT EXISTS wallet_transactions (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT REFERENCES users(id),
  kind        TEXT,
  amount      INTEGER,
  description TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_transactions_user_idx ON wallet_transactions (user_id);

CREATE TABLE IF NOT EXISTS promotions (
  id         BIGSERIAL PRIMARY KEY,
  product_id TEXT REFERENCES products(id),
  seller_id  BIGINT REFERENCES users(id),
  type       TEXT,
  price      INTEGER,
  ends_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS promotions_product_idx ON promotions (product_id);

CREATE TABLE IF NOT EXISTS disputes (
  id         BIGSERIAL PRIMARY KEY,
  order_id   BIGINT REFERENCES orders(id),
  buyer_id   BIGINT REFERENCES users(id),
  seller_id  BIGINT REFERENCES users(id),
  reason     TEXT,
  status     TEXT NOT NULL DEFAULT 'open',
  resolution TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS disputes_order_idx ON disputes (order_id);

-- Platform-wide marketplace settings (PKR amounts; commission_rate is a fraction).
CREATE TABLE IF NOT EXISTS platform_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO platform_settings (key, value) VALUES
  ('commission_rate', '0.07'),
  ('free_sales', '3'),
  ('free_listings', '3'),
  ('free_conversions', '3'),
  ('conversion_price', '1000'),
  ('boosted_price', '1500'),
  ('featured_price', '3000')
ON CONFLICT (key) DO NOTHING;
-- Launch period: no fees/commission are charged until this date. Seeded once to 3 months out;
-- admins can edit it in Commission & plans. Set to a past date to re-enable charges immediately.
INSERT INTO platform_settings (key, value)
  VALUES ('launch_free_until', to_char(now() + interval '3 months', 'YYYY-MM-DD'))
ON CONFLICT (key) DO NOTHING;

-- ---- Extension: buyer/seller registration, verification, subscription tracking, orders/audit ----

-- Account / seller profile
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'buyer' CHECK (account_type IN ('buyer', 'seller'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS cnic TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS residential_address TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS seller_type TEXT CHECK (seller_type IN ('individual', 'business'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS business_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS business_address TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS business_phone TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS representative_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS seller_verification_status TEXT NOT NULL DEFAULT 'pending'
  CHECK (seller_verification_status IN ('pending', 'verified', 'rejected'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS seller_verification_note TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS seller_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS seller_verified_by BIGINT REFERENCES users(id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspension_reason TEXT;

-- Backfill account_type for existing sellers/customers.
UPDATE users SET account_type = 'seller' WHERE is_seller = true AND account_type = 'buyer';
-- Existing sellers were already active in the old flow; mark them verified.
UPDATE users SET seller_verification_status = 'verified', verified_seller = true
  WHERE is_seller = true AND seller_verification_status = 'pending' AND created_at < now() - interval '1 minute';

-- Subscription / conversion period tracking
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_started_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_status TEXT NOT NULL DEFAULT 'active' CHECK (plan_status IN ('active', 'expired', 'cancelled'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS conversions_period_start DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS conversions_used_period INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS purchased_conversions INTEGER NOT NULL DEFAULT 0;

-- Order workflow expansion (keep legacy values; add new ones)
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('placed', 'confirmed', 'processing', 'dispatched', 'out_for_delivery', 'delivered', 'review_requested', 'cancelled'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_by BIGINT REFERENCES users(id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'pending';

CREATE TABLE IF NOT EXISTS order_status_history (
  id          BIGSERIAL PRIMARY KEY,
  order_id    BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  old_status  TEXT,
  new_status  TEXT NOT NULL,
  changed_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  actor_role  TEXT NOT NULL DEFAULT 'system',
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_status_history_order_idx ON order_status_history (order_id, created_at, id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id          BIGSERIAL PRIMARY KEY,
  actor_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  actor_role  TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT,
  details     JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON audit_logs (actor_id);

-- Conversion job metadata for credit accounting (do not deduct on failure)
ALTER TABLE model_jobs ADD COLUMN IF NOT EXISTS charged_pkr INTEGER NOT NULL DEFAULT 0;
ALTER TABLE model_jobs ADD COLUMN IF NOT EXISTS credit_deducted BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE model_jobs ADD COLUMN IF NOT EXISTS credit_source TEXT; -- monthly|purchased|unlimited|free_demo

