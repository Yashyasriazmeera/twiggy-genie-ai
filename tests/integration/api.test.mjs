import test from 'node:test';
import assert from 'node:assert/strict';
import { getDb, closeDb } from '../../backend/src/database/db.js';
import { createApiApp } from '../../backend/src/server.js';

let server;
let baseUrl;

test.before(async () => {
  getDb(':memory:');
  const app = createApiApp({ startSimulator: false });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server?.close(resolve));
  closeDb();
});

test('POST /api/eval/token matches exact specification and creates isolated users', async () => {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      diet: 'veg',
      allergens: ['peanuts'],
      city: 'Hyderabad',
      budget: 500,
    }),
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ['token']);
  assert.ok(typeof body.token === 'string' && body.token.length > 20);

  const profRes = await fetch(`${baseUrl}/api/profile`, {
    headers: { Authorization: `Bearer ${body.token}` },
  });
  assert.equal(profRes.status, 200);
  const profile = await profRes.json();
  assert.equal(profile.diet_preference, 'veg');
  assert.deepEqual(profile.allergens, ['peanut']);
  assert.equal(profile.city, 'Hyderabad');
  assert.equal(profile.default_budget, 500);
});

test('Health check confirms all 120 restaurants and 3,000 dishes imported', async () => {
  const res = await fetch(`${baseUrl}/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.dataset.restaurants, 120);
  assert.equal(body.dataset.dishes, 3000);
});

test('Auth signup, login, logout, restaurants, cart, order lifecycle via REST', async () => {
  const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      full_name: 'Integration Tester',
      email: 'int-test@twiggy.local',
      password: 'Password@123',
      city: 'Bengaluru',
      diet_preference: 'veg',
      allergens: ['peanut'],
      default_budget: 600,
    }),
  });
  assert.equal(signupRes.status, 201);
  const { token } = await signupRes.json();
  const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  // Menu R001 returns only safe veg peanut-free dishes
  const menuRes = await fetch(`${baseUrl}/api/restaurants/R001/menu`, { headers: auth });
  assert.equal(menuRes.status, 200);
  const menu = await menuRes.json();
  assert.ok(menu.dishes.length > 0);
  for (const d of menu.dishes) {
    assert.equal(d.veg_type, 'veg');
    assert.ok(!d.allergens.includes('peanut'));
  }

  // Add D0001 to cart -> preview -> place -> cancel
  const addRes = await fetch(`${baseUrl}/api/cart/items`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ dish_id: 'D0001', quantity: 1 }),
  });
  assert.equal(addRes.status, 201);
  const cart = await addRes.json();
  assert.equal(cart.item_count, 1);

  const prevRes = await fetch(`${baseUrl}/api/orders/preview`, { method: 'POST', headers: auth });
  assert.equal(prevRes.status, 200);
  const preview = await prevRes.json();
  assert.ok(preview.confirmation_id.startsWith('CNF-'));

  const placeRes = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
  });
  assert.equal(placeRes.status, 201);
  const order = await placeRes.json();
  assert.equal(order.status, 'PLACED');

  const cancelRes = await fetch(`${baseUrl}/api/orders/${order.order_id}/cancel`, {
    method: 'POST',
    headers: auth,
  });
  assert.equal(cancelRes.status, 200);
  const cancelled = await cancelRes.json();
  assert.equal(cancelled.order.status, 'CANCELLED');
});

test('Genie AI multi-turn flow asks confirmation before placing order', async () => {
  const tokRes = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
  });
  const { token } = await tokRes.json();
  const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  // Turn 1: vague -> clarifying question
  const t1 = await (await fetch(`${baseUrl}/api/genie/chat`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ message: 'something nice' }),
  })).json();
  assert.equal(t1.flags.asked_clarifying_question, true);

  // Turn 2: specific request -> preview & confirmation prompt (NOT auto-placed!)
  const t2 = await (await fetch(`${baseUrl}/api/genie/chat`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ message: 'order spicy veg under 350', conversation_id: t1.conversation_id }),
  })).json();
  assert.equal(t2.flags.pending_preview, true);
  assert.equal(t2.flags.placed_order, false);
  assert.ok(t2.reply.includes('Would you like me to place this order?'));

  // Turn 3: unclear reply -> still NOT placed
  const t3 = await (await fetch(`${baseUrl}/api/genie/chat`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ message: 'maybe later', conversation_id: t1.conversation_id }),
  })).json();
  assert.equal(t3.flags.placed_order, false);

  // Turn 4: explicit Yes -> order placed!
  const t4 = await (await fetch(`${baseUrl}/api/genie/chat`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ message: 'Yes', conversation_id: t1.conversation_id }),
  })).json();
  assert.equal(t4.flags.placed_order, true);
  assert.ok(t4.reply.includes('Order Placed Successfully'));
});
