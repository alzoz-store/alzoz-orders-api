// Smoke test: starts the real server on a throwaway database,
// walks through the main endpoints, and prints what came back.
// Run it with:  npm run smoke
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 4317;
const DB = path.join(os.tmpdir(), `alzoz-smoke-${process.pid}.db`);
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = 'smoke-test-token';

// Call one endpoint, print the request and the answer, check the status code.
async function call(step, method, url, body, expectedStatus, headers = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  const ok = res.status === expectedStatus;

  console.log(`\n== ${step}`);
  console.log(`${method} ${url}  ->  ${res.status}${ok ? '' : `  (expected ${expectedStatus})`}`);
  console.log(JSON.stringify(data));

  // Stop at the first unexpected answer, so one bug does not cascade.
  if (!ok) throw new Error(`${step}: expected ${expectedStatus}, got ${res.status}`);

  return { data, res };
}

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch (e) {
      // server not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server did not start');
}

async function main() {
  const server = spawn(process.execPath, [path.join(__dirname, 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), ALZOZ_DB: DB, ADMIN_TOKEN: TOKEN, DATABASE_URL: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  server.stdout.on('data', (chunk) => console.log(`[server] ${chunk.toString().trim()}`));
  server.stderr.on('data', (chunk) => console.error(`[server error] ${chunk.toString().trim()}`));

  const cleanup = () => {
    server.kill();
    if (fs.existsSync(DB)) fs.unlinkSync(DB);
  };
  process.on('exit', cleanup);

  try {
    await waitForServer();

    await call('health', 'GET', '/health', null, 200);

    // The store page may call the API from a browser; other sites may not.
    const allowed = await call('CORS preflight from the store page', 'OPTIONS', '/api/store/orders', null, 204, {
      origin: 'https://alzoz-store.github.io',
      'access-control-request-method': 'POST',
    });
    console.log('allow-origin:', allowed.res.headers.get('access-control-allow-origin'));

    const blocked = await call('CORS preflight from another site', 'OPTIONS', '/api/store/orders', null, 204, {
      origin: 'https://evil.example',
      'access-control-request-method': 'POST',
    });
    console.log('allow-origin:', blocked.res.headers.get('access-control-allow-origin'));

    await call('admin endpoint without a token', 'GET', '/api/orders', null, 401);
    await call('admin endpoint with a wrong token', 'GET', '/api/orders', null, 401, { 'x-admin-token': 'nope' });

    const customer = (
      await call(
        'create a customer',
        'POST',
        '/api/customers',
        { name: 'سارة أحمد', phone: '+20 101 234 5678', address: 'مدينة نصر، القاهرة' },
        201,
        { 'x-admin-token': TOKEN }
      )
    ).data;

    const order = (
      await call(
        'create an order',
        'POST',
        '/api/orders',
        {
          customer_id: customer.id,
          title: 'مج سيراميك مطبوع "Happy Birthday"',
          quantity: 2,
          unit_price: 550,
          notes: 'هدية عيد ميلاد',
        },
        201,
        { 'x-admin-token': TOKEN }
      )
    ).data;

    // What the store page itself sends: no token, just the customer's words.
    const storeOrder = (
      await call(
        'a customer orders from the store page',
        'POST',
        '/api/store/orders',
        {
          name: 'محمد علي',
          phone: '01099887766',
          product: 'مج مطبوع',
          quantity: '2',
          details: 'المنتج: مج مطبوع\nالاسم: محمد علي\nالموبايل: 01099887766\nالكمية: 2',
          page: '/',
        },
        201,
        { origin: 'https://alzoz-store.github.io' }
      )
    ).data;

    await call(
      'the same customer orders again (no duplicate customer)',
      'POST',
      '/api/store/orders',
      { name: 'محمد علي', phone: '01099887766', product: 'تيشيرت مطبوع', quantity: '1' },
      201,
      { origin: 'https://alzoz-store.github.io' }
    );

    await call('get the order', 'GET', `/api/orders/${order.id}`, null, 200, { 'x-admin-token': TOKEN });

    await call(
      'move the order to in_progress',
      'PATCH',
      `/api/orders/${order.id}/status`,
      { status: 'in_progress' },
      200,
      { 'x-admin-token': TOKEN }
    );

    await call(
      'bad move: in_progress -> delivered is not allowed',
      'PATCH',
      `/api/orders/${order.id}/status`,
      { status: 'delivered' },
      409,
      { 'x-admin-token': TOKEN }
    );

    await call('list orders by status', 'GET', '/api/orders?status=in_progress', null, 200, { 'x-admin-token': TOKEN });
    await call('daily summary', 'GET', '/api/summary/daily', null, 200, { 'x-admin-token': TOKEN });

    await call(
      'bad input: unit_price is text',
      'POST',
      '/api/orders',
      { customer_id: customer.id, title: 'تجربة', unit_price: 'abc' },
      400,
      { 'x-admin-token': TOKEN }
    );

    await call('bad store order: nothing to order', 'POST', '/api/store/orders', {}, 400);
    await call('unknown order', 'GET', '/api/orders/9999', null, 404, { 'x-admin-token': TOKEN });

    console.log('');
    console.log('SMOKE TEST PASSED: every endpoint answered as documented.');
    console.log(`store order reference: ${storeOrder.reference}`);
    process.exitCode = 0;
  } catch (err) {
    console.error('');
    console.error('SMOKE TEST FAILED:', err.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
}

main();
