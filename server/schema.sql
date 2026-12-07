-- LUMINA schema. Idempotent: safe to run on every start.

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
