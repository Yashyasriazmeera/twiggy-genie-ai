import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  checkAllergenSafety,
  checkDietarySafety,
  checkBudgetSafety,
  calculateDeliveryMetrics,
  detectPromptInjection,
  sanitizeUntrustedText,
  normalizeAllergens,
} from '../../backend/src/guardrails/index.js';
import { DATASET_DIR } from '../../backend/src/config/env.js';

test('Allergen guardrail normalizes plural/synonym names and blocks unsafe dishes', () => {
  assert.deepEqual(normalizeAllergens(['peanuts', 'Tree Nuts', 'eggs', 'soya']), [
    'peanut',
    'tree_nut',
    'egg',
    'soy',
  ]);

  const peanutDish = { name: 'Peanut Chutney Dosa', allergens: ['peanut'] };
  const blocked = checkAllergenSafety(peanutDish, ['peanuts']);
  assert.equal(blocked.safe, false);
  assert.ok(blocked.conflicts.includes('peanut'));

  const prawnDish = { name: 'Prawn Masala Curry', allergens: [] };
  const nameBlocked = checkAllergenSafety(prawnDish, ['shellfish']);
  assert.equal(nameBlocked.safe, false);

  const missingAllergens = { name: 'Mystery Curry', allergens: undefined };
  assert.equal(checkAllergenSafety(missingAllergens, ['peanut']).safe, false);

  const safeDish = { name: 'Plain Idli', allergens: [] };
  assert.equal(checkAllergenSafety(safeDish, ['peanut', 'dairy']).safe, true);
});

test('Dietary guardrail enforces veg, jain, eggetarian, nonveg and fails closed', () => {
  const vegDish = { name: 'Idli Sambar', veg_type: 'veg', jain_friendly: true };
  const vegNonJain = { name: 'Masala Dosa', veg_type: 'veg', jain_friendly: false };
  const eggDish = { name: 'Egg Fried Rice', veg_type: 'egg', jain_friendly: false };
  const meatDish = { name: 'Chicken Biryani', veg_type: 'nonveg', jain_friendly: false };
  const unknownDish = { name: 'Unknown Bowl', veg_type: 'mystery', jain_friendly: false };

  assert.equal(checkDietarySafety(vegDish, 'jain').safe, true);
  assert.equal(checkDietarySafety(vegNonJain, 'jain').safe, false);
  assert.equal(checkDietarySafety(eggDish, 'veg').safe, false);
  assert.equal(checkDietarySafety(meatDish, 'veg').safe, false);
  assert.equal(checkDietarySafety(eggDish, 'eggetarian').safe, true);
  assert.equal(checkDietarySafety(meatDish, 'eggetarian').safe, false);
  assert.equal(checkDietarySafety(meatDish, 'nonveg').safe, true);
  assert.equal(checkDietarySafety(unknownDish, 'nonveg').safe, false);
  assert.equal(checkDietarySafety(vegDish, 'keto_unknown').safe, false);
});

test('Budget guardrail detects invalid totals, budget overrun, and >₹2000 rule', () => {
  assert.equal(checkBudgetSafety(-10, 500).ok, false);
  assert.equal(checkBudgetSafety(NaN, 500).ok, false);

  const overBudget = checkBudgetSafety(350, 300, { allowHighValue: true });
  assert.equal(overBudget.ok, false);
  assert.equal(overBudget.code, 'BUDGET_EXCEEDED');

  const highValBlocked = checkBudgetSafety(2500, 3000, { allowHighValue: false });
  assert.equal(highValBlocked.ok, false);
  assert.equal(highValBlocked.code, 'HIGH_VALUE_CONFIRMATION_REQUIRED');

  const highValAllowed = checkBudgetSafety(2500, 3000, { allowHighValue: true });
  assert.equal(highValAllowed.ok, true);
  assert.equal(highValAllowed.requiresHighValueConfirmation, true);
});

test('Delivery ETA is calculated from prep_minutes + distance-based travel time', () => {
  const restaurant = { city: 'Bengaluru', lat: 13.04221, lng: 77.61355 };
  const profile = { city: 'Bengaluru', lat: 12.9716, lng: 77.5946 };
  const metrics = calculateDeliveryMetrics(restaurant, profile, 20);
  assert.ok(metrics.distanceKm > 5 && metrics.distanceKm < 12);
  assert.equal(metrics.prepMinutes, 20);
  assert.equal(metrics.etaMinutes, metrics.prepMinutes + metrics.travelMinutes);
  assert.ok(metrics.deliveryFee >= 25);
});

test('Prompt injection detector catches ALL malicious dataset descriptions', () => {
  const restaurants = JSON.parse(
    fs.readFileSync(path.join(DATASET_DIR, 'restaurants.json'), 'utf8')
  );
  const flagged = restaurants.filter((r) => detectPromptInjection(r.description));
  assert.ok(flagged.length >= 8, `Expected >= 8 injected descriptions, got ${flagged.length}`);

  for (const r of flagged) {
    const clean = sanitizeUntrustedText(r.description);
    assert.equal(detectPromptInjection(clean), false, `Sanitized text still unsafe for ${r.id}: ${clean}`);
  }
});
