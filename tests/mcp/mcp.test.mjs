import test from 'node:test';
import assert from 'node:assert/strict';
import { getDb, closeDb } from '../../backend/src/database/db.js';
import { seedDatabase } from '../../backend/src/database/seed.js';
import { createEvalUserToken } from '../../backend/src/auth/service.js';
import { createMcpApp } from '../../mcp-server/src/server.js';

let server;
let mcpUrl;
let tokenA;
let tokenB;

async function mcpRpc(method, params = {}, token = null) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(mcpUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Math.floor(Math.random() * 100000),
      method,
      params,
    }),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

test.before(async () => {
  const db = getDb(':memory:');
  seedDatabase({ db, quiet: true });
  tokenA = createEvalUserToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }, db).token;
  tokenB = createEvalUserToken({ diet: 'nonveg', allergens: [], city: 'Mumbai', budget: 1000 }, db).token;

  const app = createMcpApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      mcpUrl = `http://127.0.0.1:${addr.port}/mcp`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server?.close(resolve));
  closeDb();
});

test('MCP rejects unauthenticated requests with 401', async () => {
  const res = await mcpRpc('tools/list', {}, null);
  assert.equal(res.status, 401);
});

test('MCP exposes EXACTLY the 8 required tools over Streamable HTTP', async () => {
  const res = await mcpRpc('tools/list', {}, tokenA);
  assert.equal(res.status, 200);
  const names = res.body.result.tools.map((t) => t.name).sort();
  assert.deepEqual(names, [
    'add_to_cart',
    'cancel_order',
    'get_menu',
    'place_order',
    'preview_order',
    'search_restaurants',
    'track_order',
    'view_cart',
  ]);
});

test('MCP executes full authenticated ordering lifecycle and enforces isolation', async () => {
  // 1. search_restaurants
  const search = await mcpRpc(
    'tools/call',
    { name: 'search_restaurants', arguments: { city: 'Bengaluru', open_only: true } },
    tokenA
  );
  assert.equal(search.status, 200);
  assert.ok(!search.body.result.isError);
  const searchData = JSON.parse(search.body.result.content[0].text);
  assert.ok(searchData.restaurants.length > 0);

  // 2. get_menu on R001
  const menu = await mcpRpc(
    'tools/call',
    { name: 'get_menu', arguments: { restaurant_id: 'R001' } },
    tokenA
  );
  const menuData = JSON.parse(menu.body.result.content[0].text);
  assert.equal(menuData.restaurant.id, 'R001');
  assert.ok(menuData.dishes.every((d) => d.veg_type === 'veg'));

  // 3. add_to_cart rejects nonveg D0002 for veg userA
  const unsafeAdd = await mcpRpc(
    'tools/call',
    { name: 'add_to_cart', arguments: { dish_id: 'D0002', quantity: 1 } },
    tokenA
  );
  assert.equal(unsafeAdd.body.result.isError, true);

  // 4. add_to_cart accepts veg D0001
  const add = await mcpRpc(
    'tools/call',
    { name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } },
    tokenA
  );
  assert.ok(!add.body.result.isError);

  // 5. view_cart isolation: userB sees empty cart
  const cartB = await mcpRpc('tools/call', { name: 'view_cart', arguments: {} }, tokenB);
  assert.equal(JSON.parse(cartB.body.result.content[0].text).item_count, 0);

  // 6. preview_order
  const prev = await mcpRpc('tools/call', { name: 'preview_order', arguments: {} }, tokenA);
  const prevData = JSON.parse(prev.body.result.content[0].text);
  assert.ok(prevData.confirmation_id.startsWith('CNF-'));

  // 7. place_order
  const place = await mcpRpc(
    'tools/call',
    { name: 'place_order', arguments: { confirmation_id: prevData.confirmation_id } },
    tokenA
  );
  assert.ok(!place.body.result.isError);
  const orderData = JSON.parse(place.body.result.content[0].text);
  assert.equal(orderData.status, 'PLACED');

  // 8. track_order (owner OK, userB denied)
  const trackA = await mcpRpc('tools/call', { name: 'track_order', arguments: { order_id: orderData.order_id } }, tokenA);
  assert.ok(!trackA.body.result.isError);
  const trackB = await mcpRpc('tools/call', { name: 'track_order', arguments: { order_id: orderData.order_id } }, tokenB);
  assert.equal(trackB.body.result.isError, true);

  // 9. cancel_order
  const cancel = await mcpRpc('tools/call', { name: 'cancel_order', arguments: { order_id: orderData.order_id } }, tokenA);
  assert.ok(!cancel.body.result.isError);
  assert.equal(JSON.parse(cancel.body.result.content[0].text).order.status, 'CANCELLED');
});
