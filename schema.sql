-- ALZOZ orders API - database schema (SQLite)
-- Prices are whole Egyptian pounds (EGP), stored as integers.
-- Times are Cairo local time strings like "2026-12-17 22:06:34".

CREATE TABLE IF NOT EXISTS customers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  phone      TEXT    UNIQUE,               -- 01xxxxxxxxx (11 digits), empty for a quick site order
  address    TEXT,
  notes      TEXT,
  created_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  title       TEXT    NOT NULL,            -- what the customer ordered
  quantity    INTEGER NOT NULL CHECK (quantity > 0),
  unit_price  INTEGER NOT NULL CHECK (unit_price >= 0),
  total       INTEGER NOT NULL,            -- quantity * unit_price
  status      TEXT    NOT NULL DEFAULT 'new'
              CHECK (status IN ('new','in_progress','ready','delivered','cancelled')),
  due_date    TEXT,                        -- optional, "YYYY-MM-DD"
  notes       TEXT,
  source      TEXT    NOT NULL DEFAULT 'manual', -- 'site' when it came from the store form
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_status   ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);

-- Every status change is saved here, so an order has a small history.
CREATE TABLE IF NOT EXISTS order_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id    INTEGER NOT NULL REFERENCES orders(id),
  from_status TEXT,                        -- NULL when the order was created
  to_status   TEXT    NOT NULL,
  created_at  TEXT    NOT NULL
);
