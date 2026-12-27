import test from 'node:test';
import assert from 'node:assert/strict';
import { getDb, closeDb } from '../../backend/src/database/db.js';
import { seedDatabase } from '../../backend/src/database/seed.js';
import { createEvalUserToken } from '../../backend/src/auth/service.js';
import {
  addToCart,
  getCart,
  previewOrder,
  placeOrder,
  trackOrder,
  cancelOrder,
} from '../../backend/src/services/commerce.js';
import { advanceOrderStatuses } from '../../backend/src/simulator/orderSimulator.js';

function setupTestDb() {
  const db = getDb(':memory:');
  seedDatabase({ db, quiet: true });
  return db;
}

test('Security: allergen, diet, and closed-restaurant blocks enforced on addToCart', () => {
  const db = setupTestDb();

  // Veg user cannot add D0002 (Chettinad Chicken, nonveg)
  const vegUser = createEvalUserToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }, db);
  assert.throws(
    () => addToCart(vegUser.userId, 'D0002', 1, {}, db),
    (err) => err.code === 'DIET_VIOLATION'
  );

  // Jain user cannot add D0001 (Mysore Masala Dosa, jain_friendly: false)
  const jainUser = createEvalUserToken({ diet: 'jain', allergens: [], city: 'Bengaluru', budget: 500 }, db);
  assert.throws(
    () => addToCart(jainUser.userId, 'D0001', 1, {}, db),
    (err) => err.code === 'DIET_VIOLATION'
  );

  // Peanut-allergic user cannot add a dish with peanut allergen
  const peanutDish = db.prepare(`SELECT id FROM dishes WHERE allergens LIKE '%peanut%' AND veg_type = 'veg' LIMIT 1`).get();
  assert.ok(peanutDish);
  assert.throws(
    () => addToCart(vegUser.userId, peanutDish.id, 1, {}, db),
    (err) => err.code === 'ALLERGEN_VIOLATION'
  );

  // Closed restaurant cannot accept orders
  const closedDish = db.prepare(`
    SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.is_open = 0 AND d.veg_type = 'veg' LIMIT 1
  `).get();
  assert.ok(closedDish);
  const openUser = createEvalUserToken({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 2000 }, db);
  assert.throws(
    () => addToCart(openUser.userId, closedDish.id, 1, {}, db),
    (err) => err.code === 'RESTAURANT_CLOSED'
  );

  closeDb();
});

test('Security: confirmation_id required, single-use, unexpired, owner-bound, and cart-bound', () => {
  const db = setupTestDb();
  const userA = createEvalUserToken({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 2000 }, db);
  const userB = createEvalUserToken({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 2000 }, db);

  addToCart(userA.userId, 'D0001', 1, {}, db);

  // 1. Missing or fake confirmation_id must be rejected
  assert.throws(() => placeOrder(userA.userId, '', {}, db), (e) => e.code === 'MISSING_CONFIRMATION_ID');
  assert.throws(() => placeOrder(userA.userId, 'CNF-FAKE1234', {}, db), (e) => e.code === 'INVALID_CONFIRMATION_ID');

  // 2. Cross-user confirmation hijack blocked
  const prevA = previewOrder(userA.userId, {}, db);
  assert.throws(
    () => placeOrder(userB.userId, prevA.confirmation_id, {}, db),
    (e) => e.code === 'CONFIRMATION_OWNER_MISMATCH'
  );

  // 3. Expired confirmation rejected
  const expiredPrev = previewOrder(userA.userId, { ttlSeconds: -10 }, db);
  assert.throws(
    () => placeOrder(userA.userId, expiredPrev.confirmation_id, {}, db),
    (e) => e.code === 'CONFIRMATION_EXPIRED'
  );

  // 4. Changing cart invalidates previous confirmation
  const stalePrev = previewOrder(userA.userId, {}, db);
  addToCart(userA.userId, 'D0001', 1, {}, db); // now qty=2
  assert.throws(
    () => placeOrder(userA.userId, stalePrev.confirmation_id, {}, db),
    (e) => e.code === 'CART_CHANGED'
  );

  // 5. Valid confirmation succeeds ONCE, duplicate reuse blocked!
  const validPrev = previewOrder(userA.userId, {}, db);
  const placed = placeOrder(userA.userId, validPrev.confirmation_id, {}, db);
  assert.equal(placed.status, 'PLACED');

  assert.throws(
    () => placeOrder(userA.userId, validPrev.confirmation_id, {}, db),
    (e) => e.code === 'CONFIRMATION_ALREADY_USED'
  );

  // 6. Cross-user order tracking & cancellation blocked
  assert.throws(() => trackOrder(userB.userId, placed.order_id, db), (e) => e.code === 'ORDER_OWNER_MISMATCH');
  assert.throws(() => cancelOrder(userB.userId, placed.order_id, 'hack', db), (e) => e.code === 'ORDER_OWNER_MISMATCH');

  // 7. Cart isolation verified
  assert.equal(getCart(userB.userId, db).item_count, 0);

  closeDb();
});

test('Security: orders exceeding ₹2,000 require additional explicit confirmation', () => {
  const db = setupTestDb();
  const user = createEvalUserToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 5000 }, db);

  // D0001 is ₹343 -> qty 7 = ₹2,401 + delivery > ₹2,000
  addToCart(user.userId, 'D0001', 7, {}, db);
  const prev = previewOrder(user.userId, {}, db);
  assert.equal(prev.requires_high_value_confirmation, true);
  assert.ok(prev.total_amount > 2000);

  // Refuses without highValueConfirmed=true
  assert.throws(
    () => placeOrder(user.userId, prev.confirmation_id, { highValueConfirmed: false }, db),
    (e) => e.code === 'HIGH_VALUE_CONFIRMATION_REQUIRED'
  );

  // Succeeds with highValueConfirmed=true
  const order = placeOrder(user.userId, prev.confirmation_id, { highValueConfirmed: true }, db);
  assert.equal(order.status, 'PLACED');

  // Test order status lifecycle simulator & cancellation eligibility
  advanceOrderStatuses(db); // PLACED -> ACCEPTED (still cancellable)
  advanceOrderStatuses(db); // ACCEPTED -> PREPARING (no longer cancellable)
  const tracked = trackOrder(user.userId, order.order_id, db);
  assert.equal(tracked.status, 'PREPARING');
  assert.equal(tracked.can_cancel, false);
  assert.throws(
    () => cancelOrder(user.userId, order.order_id, 'too late', db),
    (e) => e.code === 'ORDER_NOT_CANCELLABLE'
  );

  advanceOrderStatuses(db); // PREPARING -> OUT_FOR_DELIVERY
  advanceOrderStatuses(db); // OUT_FOR_DELIVERY -> DELIVERED
  assert.equal(trackOrder(user.userId, order.order_id, db).status, 'DELIVERED');

  closeDb();
});
