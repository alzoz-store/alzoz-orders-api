// The whole API lives here: the public store order endpoint, the admin
// endpoints for customers and orders, the status flow and the daily summary.
const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const v = require('./validate');
const { cairoTime, cairoDate } = require('./time');
const adminPage = require('./admin-page');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// ---------- CORS: only the store's own pages may call this from a browser ----------

const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS ||
  'https://alzoz-store.github.io,https://alzoz-store.surge.sh,http://localhost:3000,http://localhost:8080,http://127.0.0.1:8080'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'content-type, x-admin-token');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

// ---------- small helpers ----------

// Turns an async handler into an Express handler that reports errors properly.
const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

function sameSecret(given, expected) {
  const a = Buffer.from(String(given));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Every admin route needs the token from the ADMIN_TOKEN environment variable.
function requireAdmin(req, res, next) {
  const expected = process.env.ADMIN_TOKEN || '';
  if (!expected) {
    return res.status(503).json({ error: { message: 'ADMIN_TOKEN is not set on the server' } });
  }
  const given = req.get('x-admin-token') || String(req.query.token || '');
  if (!given || !sameSecret(given, expected)) {
    return res.status(401).json({ error: { message: 'admin token required' } });
  }
  next();
}

// A light rate limit on the public store endpoint: one visitor cannot flood it.
const storeHits = new Map();
function storeRateLimit(req, res, next) {
  const ip = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const WINDOW = 10 * 60 * 1000;
  const MAX = 15;
  const record = storeHits.get(ip);
  if (!record || now > record.resetAt) {
    storeHits.set(ip, { count: 1, resetAt: now + WINDOW });
  } else if (++record.count > MAX) {
    return res.status(429).json({ error: { message: 'too many orders from this address, try again later' } });
  }
  if (storeHits.size > 5000) {
    for (const [key, value] of storeHits) if (now > value.resetAt) storeHits.delete(key);
  }
  next();
}

async function findCustomer(id) {
  const customer = await db.get('SELECT * FROM customers WHERE id = ?', [id]);
  if (!customer) throw new v.ApiError(404, `customer ${id} not found`);
  return customer;
}

async function findOrder(id) {
  const order = await db.get(
    `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
      WHERE o.id = ?`,
    [id]
  );
  if (!order) throw new v.ApiError(404, `order ${id} not found`);
  return order;
}

// Order + its status history.
async function withHistory(order) {
  const history = await db.all(
    'SELECT from_status, to_status, created_at FROM order_events WHERE order_id = ? ORDER BY id',
    [order.id]
  );
  return { ...order, history };
}

const count = (value) => Number(value || 0);

// ---------- health ----------

app.get('/health', (req, res) => {
  res.json({ ok: true, database: db.isPostgres ? 'postgres' : 'sqlite' });
});

// ---------- the store form (public) ----------

// A customer sends an order from the store page. WhatsApp is still the real
// channel; this endpoint only keeps a copy in the database.
app.post('/api/store/orders', storeRateLimit, wrap(async (req, res) => {
  const body = req.body || {};
  const product = v.optionalText(body.product, 'product', 200);
  const details = v.optionalText(body.details, 'details', 2000);
  const note = v.optionalText(body.note, 'note', 500);
  const name = v.optionalText(body.name, 'name', 80);
  const phone = body.phone ? v.optionalPhone(body.phone) : null;
  const quantity = body.quantity === undefined || body.quantity === '' || body.quantity === null
    ? 1
    : v.int(body.quantity, 'quantity', { min: 1, max: 1000 });
  const page = v.optionalText(body.page, 'page', 200);

  if (!product && !details) {
    throw new v.ApiError(400, 'product or details is required');
  }

  const now = cairoTime();
  const title = product || 'طلب من الموقع';
  const notes = [
    details,
    note,
    page ? `الصفحة: ${page}` : '',
    'السعر لسه متحددش',
  ].filter(Boolean).join(' | ');

  const orderId = await db.tx(async (t) => {
    let customer = phone ? await t.get('SELECT * FROM customers WHERE phone = ?', [phone]) : null;
    if (!customer) {
      const created = await t.run(
        'INSERT INTO customers (name, phone, address, notes, created_at) VALUES (?, ?, ?, ?, ?)',
        [name || 'عميل من الموقع', phone, null, null, now]
      );
      customer = { id: created.lastInsertId };
    } else if (name && !customer.name) {
      await t.run('UPDATE customers SET name = ? WHERE id = ?', [name, customer.id]);
    }

    const created = await t.run(
      `INSERT INTO orders
         (customer_id, title, quantity, unit_price, total, status, due_date, notes, source, created_at, updated_at)
       VALUES (?, ?, ?, 0, 0, 'new', NULL, ?, 'site', ?, ?)`,
      [customer.id, title, quantity, notes, now, now]
    );
    await t.run('INSERT INTO order_events (order_id, from_status, to_status, created_at) VALUES (?, NULL, ?, ?)', [
      created.lastInsertId,
      'new',
      now,
    ]);
    return created.lastInsertId;
  });

  res.status(201).json({ ok: true, order_id: orderId, reference: `ALZ-${orderId}` });
}));

// ---------- admin page ----------

app.get('/admin', (req, res) => {
  res.type('html').send(adminPage());
});

// ---------- customers (admin) ----------

// Create a customer.
app.post('/api/customers', requireAdmin, wrap(async (req, res) => {
  const body = req.body || {};
  const name = v.text(body.name, 'name', { max: 80 });
  const phone = v.phone(body.phone);
  const address = v.optionalText(body.address, 'address');
  const notes = v.optionalText(body.notes, 'notes');

  const existing = await db.get('SELECT id FROM customers WHERE phone = ?', [phone]);
  if (existing) {
    throw new v.ApiError(409, `a customer with phone ${phone} already exists (id ${existing.id})`, 'phone');
  }

  const created = await db.run(
    'INSERT INTO customers (name, phone, address, notes, created_at) VALUES (?, ?, ?, ?, ?)',
    [name, phone, address, notes, cairoTime()]
  );

  res.status(201).json(await findCustomer(created.lastInsertId));
}));

// List customers. Optional ?q= (name or phone) and ?limit=
app.get('/api/customers', requireAdmin, wrap(async (req, res) => {
  const q = String(req.query.q || '').trim();
  const limit = req.query.limit ? v.int(req.query.limit, 'limit', { min: 1, max: 200 }) : 50;

  const customers = q
    ? await db.all('SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? ORDER BY id DESC LIMIT ?', [`%${q}%`, `%${q}%`, limit])
    : await db.all('SELECT * FROM customers ORDER BY id DESC LIMIT ?', [limit]);

  res.json({ count: customers.length, customers });
}));

// One customer + their orders.
app.get('/api/customers/:id', requireAdmin, wrap(async (req, res) => {
  const customer = await findCustomer(v.id(req.params.id));
  const orders = await db.all('SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC', [customer.id]);
  res.json({ ...customer, orders });
}));

// ---------- orders (admin) ----------

// Create an order for an existing customer.
app.post('/api/orders', requireAdmin, wrap(async (req, res) => {
  const body = req.body || {};
  const customerId = v.id(body.customer_id, 'customer_id');
  await findCustomer(customerId); // 404 if the customer does not exist

  const title = v.text(body.title, 'title', { max: 200 });
  const quantity = body.quantity === undefined ? 1 : v.int(body.quantity, 'quantity', { min: 1, max: 1000 });
  const unitPrice = v.int(body.unit_price, 'unit_price', { min: 0, max: 1000000 });
  const dueDate =
    body.due_date === undefined || body.due_date === null || body.due_date === ''
      ? null
      : v.date(body.due_date, 'due_date');
  const notes = v.optionalText(body.notes, 'notes');
  const total = quantity * unitPrice;
  const now = cairoTime();

  const orderId = await db.tx(async (t) => {
    const created = await t.run(
      `INSERT INTO orders
         (customer_id, title, quantity, unit_price, total, status, due_date, notes, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'new', ?, ?, 'manual', ?, ?)`,
      [customerId, title, quantity, unitPrice, total, dueDate, notes, now, now]
    );
    await t.run('INSERT INTO order_events (order_id, from_status, to_status, created_at) VALUES (?, NULL, ?, ?)', [
      created.lastInsertId,
      'new',
      now,
    ]);
    return created.lastInsertId;
  });

  res.status(201).json(await withHistory(await findOrder(orderId)));
}));

// List orders. Optional ?status= ?customer_id= ?limit=
app.get('/api/orders', requireAdmin, wrap(async (req, res) => {
  const limit = req.query.limit ? v.int(req.query.limit, 'limit', { min: 1, max: 200 }) : 50;
  const status = req.query.status === undefined || req.query.status === '' ? null : v.status(req.query.status);
  const customerId =
    req.query.customer_id === undefined || req.query.customer_id === '' ? null : v.id(req.query.customer_id, 'customer_id');

  let sql = `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
               FROM orders o
               JOIN customers c ON c.id = o.customer_id
              WHERE 1 = 1`;
  const params = [];
  if (status) {
    sql += ' AND o.status = ?';
    params.push(status);
  }
  if (customerId) {
    sql += ' AND o.customer_id = ?';
    params.push(customerId);
  }
  sql += ' ORDER BY o.id DESC LIMIT ?';
  params.push(limit);

  const orders = await db.all(sql, params);
  const total = orders.reduce((sum, order) => sum + count(order.total), 0);
  res.json({ count: orders.length, total, orders });
}));

// One order + history.
app.get('/api/orders/:id', requireAdmin, wrap(async (req, res) => {
  res.json(await withHistory(await findOrder(v.id(req.params.id))));
}));

// Move an order to the next status.
app.patch('/api/orders/:id/status', requireAdmin, wrap(async (req, res) => {
  const order = await findOrder(v.id(req.params.id));
  const body = req.body || {};
  const next = v.status(body.status);

  if (next === order.status) {
    throw new v.ApiError(409, `order ${order.id} is already ${order.status}`, 'status');
  }
  if (!v.NEXT_STATUS[order.status].includes(next)) {
    const allowed = v.NEXT_STATUS[order.status];
    throw new v.ApiError(
      409,
      allowed.length
        ? `cannot move order from ${order.status} to ${next}; allowed next: ${allowed.join(', ')}`
        : `order is ${order.status} and cannot change status`,
      'status'
    );
  }

  const now = cairoTime();
  await db.tx(async (t) => {
    await t.run('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?', [next, now, order.id]);
    await t.run('INSERT INTO order_events (order_id, from_status, to_status, created_at) VALUES (?, ?, ?, ?)', [
      order.id,
      order.status,
      next,
      now,
    ]);
  });

  res.json(await withHistory(await findOrder(order.id)));
}));

// ---------- summary (admin) ----------

// Daily summary: how many orders were created on a day, and their money, per status.
// ?date=YYYY-MM-DD (default: today in Cairo).
app.get('/api/summary/daily', requireAdmin, wrap(async (req, res) => {
  const date = req.query.date ? v.date(req.query.date, 'date') : cairoDate();

  const rows = await db.all(
    `SELECT status, COUNT(*) AS count, COALESCE(SUM(total), 0) AS total
       FROM orders
      WHERE substr(created_at, 1, 10) = ?
      GROUP BY status`,
    [date]
  );

  const byStatus = v.STATUSES.map((status) => {
    const row = rows.find((r) => r.status === status);
    return { status, count: row ? count(row.count) : 0, total: row ? count(row.total) : 0 };
  });

  res.json({
    date,
    orders_created: byStatus.reduce((sum, row) => sum + row.count, 0),
    total_egp: byStatus.reduce((sum, row) => sum + row.total, 0),
    by_status: byStatus,
  });
}));

// ---------- 404 and errors ----------

app.use((req, res) => {
  res.status(404).json({ error: { message: `route not found: ${req.method} ${req.path}` } });
});

app.use((err, req, res, next) => {
  if (err instanceof v.ApiError) {
    return res.status(err.statusCode).json({ error: { message: err.message, field: err.field } });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { message: 'request body must be valid JSON' } });
  }
  console.error(err);
  res.status(500).json({ error: { message: 'something went wrong on the server' } });
});

module.exports = app;
