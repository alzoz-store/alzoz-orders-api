-- ALZOZ orders API - database schema (Postgres)
-- Same tables as schema.sql, in Postgres types.
-- Prices are whole Egyptian pounds (EGP), stored as integers.
-- Times are Cairo local time strings like "2026-12-17 22:06:34".

CREATE TABLE IF NOT EXISTS customers (
  id         SERIAL PRIMARY KEY,
  name       TEXT    NOT NULL,
  phone      TEXT    UNIQUE,               -- 01xxxxxxxxx (11 digits), empty for a quick site order
  address    TEXT,
  notes      TEXT,
  created_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id          SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  title       TEXT    NOT NULL,
  quantity    INTEGER NOT NULL CHECK (quantity > 0),
  unit_price  INTEGER NOT NULL CHECK (unit_price >= 0),
  total       INTEGER NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'new'
              CHECK (status IN ('new','in_progress','ready','delivered','cancelled')),
  due_date    TEXT,
  notes       TEXT,
  source      TEXT    NOT NULL DEFAULT 'manual',
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_status   ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);

CREATE TABLE IF NOT EXISTS order_events (
  id          SERIAL PRIMARY KEY,
  order_id    INTEGER NOT NULL REFERENCES orders(id),
  from_status TEXT,
  to_status   TEXT    NOT NULL,
  created_at  TEXT    NOT NULL
);
