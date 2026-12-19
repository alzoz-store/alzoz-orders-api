// Fills the database with realistic ALZOZ sample data.
// WARNING: it deletes all customers and orders first.
// Run it with:  npm run seed
//
// It only runs on a local SQLite file. On the live server (Postgres) it
// refuses to run, so nobody can wipe the real orders by accident.
const db = require('./src/db');
const { cairoTime } = require('./src/time');

if (db.isPostgres || process.env.NODE_ENV === 'production') {
  console.error('seed.js is for local development only. It does not run against the live database.');
  process.exit(1);
}

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const customers = [
  { name: 'أحمد سيد', phone: '01012345678', address: 'مدينة نصر، القاهرة' },
  { name: 'منى عبد الرحمن', phone: '01198765432', address: 'المهندسين، الجيزة' },
  { name: 'كريم فؤاد', phone: '01234567890', address: 'التجمع الخامس، القاهرة الجديدة' },
  { name: 'هبة مصطفى', phone: '01555667788', address: 'شبرا، القاهرة' },
  { name: 'شركة النور للاستشارات', phone: '01000112233', address: 'وسط البلد، القاهرة', notes: 'شركة - بتحفر دروع تكريم' },
];

// days = how many days ago the order was created.
const orders = [
  {
    customer: 2, days: 4, title: 'مج سيراميك مطبوع "Happy Birthday Farida"',
    quantity: 2, unit_price: 550, status: 'delivered', notes: 'هدية عيد ميلاد - تغليف',
  },
  {
    customer: 1, days: 4, title: 'طقم ترمس ستانلس + مجتين بحفر "VACUUM FLASK SET"',
    quantity: 1, unit_price: 2200, status: 'delivered',
  },
  {
    customer: 5, days: 3, title: 'ستيكر شيت لوجو الشركة',
    quantity: 10, unit_price: 50, status: 'cancelled', notes: 'العميل أجّل الطلب',
  },
  {
    customer: 5, days: 3, title: 'درع أكريليك حفر اسم الشركة',
    quantity: 2, unit_price: 900, status: 'ready',
  },
  {
    customer: 3, days: 2, title: 'صندوق خشب ليزر (علبة هدية) بحفر اسم',
    quantity: 3, unit_price: 380, status: 'ready',
  },
  {
    customer: 4, days: 2, title: 'ماج ديجيتال بحفر صورة',
    quantity: 1, unit_price: 750, status: 'in_progress',
  },
  {
    customer: 3, days: 1, title: 'تيشيرت مطبوع باسم ALZOZ',
    quantity: 5, unit_price: 320, status: 'in_progress',
  },
  {
    customer: 5, days: 1, title: 'طقم 3 دروع تكريم أكريليك',
    quantity: 3, unit_price: 1100, status: 'new', notes: 'حفلات نهاية السنة',
  },
  {
    customer: 2, days: 0, title: 'مج ستانلس بحفر "MADE FOR YOU"',
    quantity: 1, unit_price: 650, status: 'new',
  },
];

// The path an order took to reach its status, used to write the history rows.
function pathTo(status) {
  if (status === 'cancelled') return ['new', 'cancelled'];
  if (status === 'delivered') return ['new', 'in_progress', 'ready', 'delivered'];
  if (status === 'ready') return ['new', 'in_progress', 'ready'];
  if (status === 'in_progress') return ['new', 'in_progress'];
  return ['new'];
}

async function main() {
  await db.migrate();
  await db.exec('DELETE FROM order_events; DELETE FROM orders; DELETE FROM customers;');

  await db.tx(async (t) => {
    const customerIds = [];
    for (const c of customers) {
      const created = await t.run(
        'INSERT INTO customers (name, phone, address, notes, created_at) VALUES (?, ?, ?, ?, ?)',
        [c.name, c.phone, c.address || null, c.notes || null, cairoTime(new Date(Date.now() - 6 * DAY))]
      );
      customerIds.push(created.lastInsertId);
    }

    for (const o of orders) {
      const created = new Date(Date.now() - o.days * DAY);
      const path = pathTo(o.status);
      const updated = new Date(created.getTime() + (path.length - 1) * 3 * HOUR);
      const total = o.quantity * o.unit_price;

      const orderId = (
        await t.run(
          `INSERT INTO orders
             (customer_id, title, quantity, unit_price, total, status, due_date, notes, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?)`,
          [
            customerIds[o.customer - 1], o.title, o.quantity, o.unit_price, total, o.status,
            null, o.notes || null, cairoTime(created), cairoTime(updated),
          ]
        )
      ).lastInsertId;

      // One history row per step: new, then each move.
      await t.run('INSERT INTO order_events (order_id, from_status, to_status, created_at) VALUES (?, ?, ?, ?)', [
        orderId, null, 'new', cairoTime(created),
      ]);
      for (let i = 1; i < path.length; i++) {
        await t.run('INSERT INTO order_events (order_id, from_status, to_status, created_at) VALUES (?, ?, ?, ?)', [
          orderId, path[i - 1], path[i], cairoTime(new Date(created.getTime() + i * 3 * HOUR)),
        ]);
      }
    }
  });

  const rows = await db.all(
    `SELECT o.id, c.name AS customer, o.title, o.quantity, o.unit_price, o.total, o.status
       FROM orders o JOIN customers c ON c.id = o.customer_id ORDER BY o.id`
  );

  console.log(`Seeded ${customers.length} customers and ${rows.length} orders.`);
  console.log('');
  console.table(rows);
  await db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
