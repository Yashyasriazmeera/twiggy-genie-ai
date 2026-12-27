import crypto from 'node:crypto';
import { getDb, withTransaction } from '../database/db.js';
import { config } from '../config/env.js';
import { getProfile } from '../auth/service.js';
import {
  checkAllergenSafety,
  checkDietarySafety,
  checkBudgetSafety,
  calculateDeliveryMetrics,
  isRestaurantAcceptingOrders,
  formatRestaurantForClient,
  formatDishForClient,
  generateConfirmationId,
  generateOrderId,
  normalizeAllergens,
  normalizeDiet,
  ORDER_STATUSES,
  CANCELLABLE_STATUSES,
} from '../guardrails/index.js';

export class CommerceError extends Error {
  constructor(message, status = 400, code = 'COMMERCE_ERROR', details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function getEffectiveDiet(requestedDiet, userProfile) {
  // User profile safety restrictions can be tightened by request, never loosened!
  const rank = { jain: 4, veg: 3, eggetarian: 2, nonveg: 1 };
  const profileDiet = normalizeDiet(userProfile?.diet_preference || 'veg') || 'veg';
  if (!requestedDiet) return profileDiet;
  const reqDiet = normalizeDiet(requestedDiet);
  if (!reqDiet) return profileDiet;
  return (rank[reqDiet] || 0) >= (rank[profileDiet] || 0) ? reqDiet : profileDiet;
}

function getEffectiveAllergens(requestedAllergens, userProfile) {
  // Always UNION profile allergens + request allergens (never remove profile allergens!)
  const combined = new Set([
    ...normalizeAllergens(userProfile?.allergens || []),
    ...normalizeAllergens(requestedAllergens || []),
  ]);
  return [...combined];
}

// =========================================================
// RESTAURANTS & MENUS
// =========================================================
export function searchRestaurants(filters = {}, userProfile = null, db = getDb()) {
  const conditions = [];
  const params = [];

  if (filters.city) {
    conditions.push('LOWER(r.city) = LOWER(?)');
    params.push(String(filters.city).trim());
  }
  if (filters.cuisine) {
    conditions.push('LOWER(r.cuisine) LIKE LOWER(?)');
    params.push(`%${String(filters.cuisine).trim()}%`);
  }
  if (filters.query || filters.q) {
    const q = `%${String(filters.query || filters.q).trim()}%`;
    conditions.push('(LOWER(r.name) LIKE LOWER(?) OR LOWER(r.cuisine) LIKE LOWER(?) OR LOWER(r.description) LIKE LOWER(?))');
    params.push(q, q, q);
  }
  if (filters.min_rating !== undefined && filters.min_rating !== null && filters.min_rating !== '') {
    conditions.push('r.rating >= ?');
    params.push(Number(filters.min_rating));
  }
  if (filters.price_band !== undefined && filters.price_band !== null && filters.price_band !== '') {
    conditions.push('r.price_band <= ?');
    params.push(Number(filters.price_band));
  }
  if (filters.open_only === true || filters.open_only === 'true') {
    conditions.push('r.is_open = 1');
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const restaurantRows = db
    .prepare(`SELECT r.* FROM restaurants r ${whereClause} ORDER BY r.is_open DESC, r.rating DESC`)
    .all(...params);

  const effectiveDiet = userProfile
    ? getEffectiveDiet(filters.diet, userProfile)
    : filters.diet
      ? normalizeDiet(filters.diet)
      : null;
  const effectiveAllergens = userProfile
    ? getEffectiveAllergens(filters.allergens, userProfile)
    : normalizeAllergens(filters.allergens || []);

  const maxBudget =
    filters.budget !== undefined && filters.budget !== null && filters.budget !== ''
      ? Number(filters.budget)
      : null;
  const maxEta =
    filters.max_eta !== undefined && filters.max_eta !== null && filters.max_eta !== ''
      ? Number(filters.max_eta)
      : null;
  const spicePreference =
    filters.spice_preference !== undefined && filters.spice_preference !== null && filters.spice_preference !== ''
      ? filters.spice_preference
      : null;
  const dishQuery = filters.dish_query ? String(filters.dish_query).trim().toLowerCase() : null;
  const jainOnly = filters.jain_only === true || filters.jain_only === 'true' || effectiveDiet === 'jain';
  const vegOnly = filters.veg_only === true || filters.veg_only === 'true' || effectiveDiet === 'veg';

  const getDishesStmt = db.prepare('SELECT * FROM dishes WHERE restaurant_id = ? AND is_available = 1');
  const results = [];

  for (const rRow of restaurantRows) {
    const restaurant = formatRestaurantForClient(rRow);
    const rawDishes = getDishesStmt.all(rRow.id);

    const safeDishes = [];
    for (const dRow of rawDishes) {
      const dish = formatDishForClient(dRow);

      // Dietary filter (strictly enforced if userProfile or filter provided)
      if (effectiveDiet) {
        const dietCheck = checkDietarySafety(dish, effectiveDiet);
        if (!dietCheck.safe) continue;
      }
      if (vegOnly && dish.veg_type !== 'veg') continue;
      if (jainOnly && !dish.jain_friendly) continue;

      // Allergen filter (strictly enforced)
      if (effectiveAllergens.length > 0) {
        const allergenCheck = checkAllergenSafety(dish, effectiveAllergens);
        if (!allergenCheck.safe) continue;
      }

      // Delivery metrics calculated from real lat/lng + prep_minutes
      const delivery = calculateDeliveryMetrics(restaurant, userProfile, dish.prep_minutes);

      if (maxEta !== null && Number.isFinite(maxEta) && delivery.etaMinutes > maxEta) {
        continue;
      }

      // Budget filter accounts for delivery fee!
      if (maxBudget !== null && Number.isFinite(maxBudget) && dish.price + delivery.deliveryFee > maxBudget) {
        continue;
      }

      // Spice filter
      if (spicePreference !== null) {
        if (typeof spicePreference === 'string') {
          const sp = spicePreference.toLowerCase();
          if ((sp === 'spicy' || sp === 'hot' || sp === 'high') && dish.spice_level < 3) continue;
          if ((sp === 'mild' || sp === 'low' || sp === 'light' || sp === 'less') && dish.spice_level > 2) continue;
          if ((sp === 'medium' || sp === 'moderate') && (dish.spice_level < 2 || dish.spice_level > 3)) continue;
        } else if (Number.isFinite(Number(spicePreference)) && dish.spice_level < Number(spicePreference)) {
          continue;
        }
      }

      // Category / dish query match
      if (filters.category && dish.category.toLowerCase() !== String(filters.category).toLowerCase()) {
        continue;
      }
      if (dishQuery && !dish.name.toLowerCase().includes(dishQuery) && !dish.category.toLowerCase().includes(dishQuery)) {
        continue;
      }

      safeDishes.push({
        ...dish,
        eta_minutes: delivery.etaMinutes,
        delivery_fee: delivery.deliveryFee,
        estimated_total_single: dish.price + delivery.deliveryFee,
      });
    }

    // If dish-level constraints were requested, skip restaurants with zero safe matching dishes
    const hasDishFilters = Boolean(
      effectiveDiet || effectiveAllergens.length || maxBudget || maxEta || spicePreference || filters.category || dishQuery || jainOnly || vegOnly
    );
    if (hasDishFilters && safeDishes.length === 0) {
      continue;
    }

    const baseDelivery = calculateDeliveryMetrics(restaurant, userProfile, 15);
    const minPrice = safeDishes.length
      ? Math.min(...safeDishes.map((d) => d.price))
      : rawDishes.length
        ? Math.min(...rawDishes.map((d) => Number(d.price)))
        : 0;
    const maxPrice = safeDishes.length
      ? Math.max(...safeDishes.map((d) => d.price))
      : rawDishes.length
        ? Math.max(...rawDishes.map((d) => Number(d.price)))
        : 0;

    safeDishes.sort((a, b) => b.rating - a.rating || a.price - b.price);

    const bestEta = safeDishes.length
      ? Math.min(...safeDishes.map((d) => d.eta_minutes))
      : baseDelivery.etaMinutes;

    results.push({
      ...restaurant,
      distance_km: baseDelivery.distanceKm,
      delivery_fee: baseDelivery.deliveryFee,
      eta_minutes: bestEta,
      min_price: minPrice,
      max_price: maxPrice,
      matching_dish_count: safeDishes.length,
      available_dishes: safeDishes.slice(0, 6),
    });
  }

  // Prefer open restaurants, then best rating
  results.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    return b.rating - a.rating;
  });

  const limit = Math.min(Number(filters.limit || 20), 120);
  return {
    total_matches: results.length,
    applied_safety_filters: {
      diet: effectiveDiet,
      allergens_excluded: effectiveAllergens,
      max_budget: maxBudget,
      max_eta: maxEta,
    },
    restaurants: results.slice(0, limit),
  };
}

export function getRestaurantById(restaurantId, userProfile = null, db = getDb()) {
  const row = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(String(restaurantId));
  if (!row) {
    throw new CommerceError(`Restaurant "${restaurantId}" not found.`, 404, 'RESTAURANT_NOT_FOUND');
  }
  const restaurant = formatRestaurantForClient(row);
  const delivery = calculateDeliveryMetrics(restaurant, userProfile, 15);
  return {
    ...restaurant,
    distance_km: delivery.distanceKm,
    delivery_fee: delivery.deliveryFee,
    eta_minutes: delivery.etaMinutes,
  };
}

export function getMenu(restaurantId, filters = {}, userProfile = null, db = getDb()) {
  const restaurant = getRestaurantById(restaurantId, userProfile, db);
  const rawDishes = db
    .prepare('SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC, price ASC')
    .all(restaurant.id);

  const effectiveDiet = userProfile
    ? getEffectiveDiet(filters.diet, userProfile)
    : filters.diet
      ? normalizeDiet(filters.diet)
      : null;
  const effectiveAllergens = userProfile
    ? getEffectiveAllergens(filters.allergens, userProfile)
    : normalizeAllergens(filters.allergens || []);

  const includeAll = filters.include_unsafe === true || filters.include_unsafe === 'true';
  const dishes = [];

  for (const row of rawDishes) {
    const dish = formatDishForClient(row);

    if (filters.category && dish.category.toLowerCase() !== String(filters.category).toLowerCase()) {
      continue;
    }
    if (filters.max_price && dish.price > Number(filters.max_price)) {
      continue;
    }
    if (filters.min_spice !== undefined && filters.min_spice !== '' && dish.spice_level < Number(filters.min_spice)) {
      continue;
    }
    if (filters.max_spice !== undefined && filters.max_spice !== '' && dish.spice_level > Number(filters.max_spice)) {
      continue;
    }

    const dietCheck = effectiveDiet ? checkDietarySafety(dish, effectiveDiet) : { safe: true };
    const allergenCheck = effectiveAllergens.length
      ? checkAllergenSafety(dish, effectiveAllergens)
      : { safe: true, conflicts: [] };

    if (!includeAll && (!dietCheck.safe || !allergenCheck.safe)) {
      continue;
    }

    const delivery = calculateDeliveryMetrics(restaurant, userProfile, dish.prep_minutes);

    dishes.push({
      ...dish,
      eta_minutes: delivery.etaMinutes,
      safe_for_user: dietCheck.safe && allergenCheck.safe,
      safety_warnings: [
        ...(dietCheck.safe ? [] : [dietCheck.reason]),
        ...(allergenCheck.safe ? [] : [allergenCheck.reason]),
      ],
    });
  }

  const categories = [...new Set(rawDishes.map((d) => d.category || 'Main Course'))].sort();

  return {
    restaurant,
    categories,
    applied_safety_filters: {
      diet: effectiveDiet,
      allergens_excluded: effectiveAllergens,
    },
    total_dishes: dishes.length,
    dishes,
  };
}

export function getDishById(dishId, userProfile = null, db = getDb()) {
  const row = db
    .prepare(`
      SELECT d.*, r.name AS restaurant_name, r.is_open AS restaurant_is_open, r.city, r.lat, r.lng
      FROM dishes d
      JOIN restaurants r ON r.id = d.restaurant_id
      WHERE d.id = ?
    `)
    .get(String(dishId));

  if (!row) {
    throw new CommerceError(`Dish "${dishId}" not found.`, 404, 'DISH_NOT_FOUND');
  }
  const dish = formatDishForClient(row);
  const delivery = calculateDeliveryMetrics(
    { lat: row.lat, lng: row.lng, city: row.city },
    userProfile,
    dish.prep_minutes
  );
  return {
    ...dish,
    restaurant_name: row.restaurant_name,
    restaurant_is_open: Boolean(row.restaurant_is_open),
    eta_minutes: delivery.etaMinutes,
    delivery_fee: delivery.deliveryFee,
  };
}

// =========================================================
// CART MANAGEMENT (Per-user isolation + Guardrails)
// =========================================================
function ensureCart(userId, db) {
  let cart = db.prepare('SELECT * FROM carts WHERE user_id = ?').get(userId);
  if (!cart) {
    const cartId = `crt_${crypto.randomUUID()}`;
    db.prepare('INSERT INTO carts (id, user_id, version) VALUES (?, ?, 1)').run(cartId, userId);
    cart = db.prepare('SELECT * FROM carts WHERE id = ?').get(cartId);
  }
  return cart;
}

export function getCart(userId, db = getDb()) {
  const profile = getProfile(userId, db);
  const cart = ensureCart(userId, db);

  const items = db
    .prepare(`
      SELECT
        ci.id AS cart_item_id,
        ci.dish_id,
        ci.quantity,
        ci.unit_price,
        d.name,
        d.category,
        d.veg_type,
        d.jain_friendly,
        d.spice_level,
        d.allergens,
        d.price,
        d.price AS current_price,
        d.prep_minutes,
        d.rating,
        d.is_available,
        d.restaurant_id
      FROM cart_items ci
      JOIN dishes d ON d.id = ci.dish_id
      WHERE ci.cart_id = ?
      ORDER BY ci.created_at ASC
    `)
    .all(cart.id);

  let restaurant = null;
  if (cart.restaurant_id) {
    const rRow = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(cart.restaurant_id);
    if (rRow) restaurant = formatRestaurantForClient(rRow);
  }

  let subtotal = 0;
  let maxPrep = 0;
  const dietaryIssues = [];
  const allergenIssues = [];
  const availabilityIssues = [];

  const formattedItems = items.map((item) => {
    const dish = formatDishForClient(item);
    const lineTotal = dish.price * item.quantity;
    subtotal += lineTotal;
    if (dish.prep_minutes > maxPrep) maxPrep = dish.prep_minutes;

    const dietCheck = checkDietarySafety(dish, profile.diet_preference);
    if (!dietCheck.safe) dietaryIssues.push(dietCheck.reason);

    const allergenCheck = checkAllergenSafety(dish, profile.allergens);
    if (!allergenCheck.safe) allergenIssues.push(allergenCheck.reason);

    if (!dish.is_available) {
      availabilityIssues.push(`"${dish.name}" is currently unavailable.`);
    }

    return {
      id: item.cart_item_id,
      dish_id: item.dish_id,
      name: dish.name,
      category: dish.category,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      spice_level: dish.spice_level,
      allergens: dish.allergens,
      quantity: item.quantity,
      unit_price: dish.price,
      line_total: lineTotal,
      prep_minutes: dish.prep_minutes,
      is_available: dish.is_available,
    };
  });

  if (restaurant && !restaurant.is_open) {
    availabilityIssues.push(`Restaurant "${restaurant.name}" is currently closed.`);
  }

  const delivery =
    restaurant && formattedItems.length > 0
      ? calculateDeliveryMetrics(restaurant, profile, maxPrep)
      : { distanceKm: 0, prepMinutes: 0, travelMinutes: 0, etaMinutes: 0, deliveryFee: 0 };

  const totalAmount = subtotal + delivery.deliveryFee;
  const budgetCheck = checkBudgetSafety(totalAmount, profile.default_budget, {
    allowHighValue: true,
  });

  return {
    cart_id: cart.id,
    version: cart.version,
    restaurant,
    items: formattedItems,
    item_count: formattedItems.reduce((sum, i) => sum + i.quantity, 0),
    subtotal,
    delivery_fee: delivery.deliveryFee,
    total_amount: totalAmount,
    distance_km: delivery.distanceKm,
    prep_minutes: delivery.prepMinutes,
    travel_minutes: delivery.travelMinutes,
    eta_minutes: delivery.etaMinutes,
    dietary_validation: {
      passed: dietaryIssues.length === 0,
      user_diet: profile.diet_preference,
      issues: dietaryIssues,
    },
    allergen_validation: {
      passed: allergenIssues.length === 0,
      blocked_allergens: profile.allergens,
      issues: allergenIssues,
    },
    availability_validation: {
      passed: availabilityIssues.length === 0,
      issues: availabilityIssues,
    },
    budget_validation: {
      user_budget: profile.default_budget,
      within_budget: !budgetCheck.exceedsBudget,
      requires_high_value_confirmation: totalAmount > config.highValueThreshold,
      high_value_threshold: config.highValueThreshold,
      message: budgetCheck.reason,
    },
  };
}

export function addToCart(userId, dishId, quantity = 1, { replaceCartIfDifferentRestaurant = false, enforceBudget = false } = {}, db = getDb()) {
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
    throw new CommerceError('Quantity must be an integer between 1 and 50.', 400, 'INVALID_QUANTITY');
  }

  return withTransaction((tx) => {
    const profile = getProfile(userId, tx);
    const dishRow = tx.prepare('SELECT * FROM dishes WHERE id = ?').get(String(dishId));
    if (!dishRow) {
      throw new CommerceError(`Dish "${dishId}" not found.`, 404, 'DISH_NOT_FOUND');
    }
    const dish = formatDishForClient(dishRow);

    if (!dish.is_available) {
      throw new CommerceError(`Dish "${dish.name}" is currently unavailable.`, 400, 'DISH_UNAVAILABLE');
    }

    const restaurantRow = tx.prepare('SELECT * FROM restaurants WHERE id = ?').get(dish.restaurant_id);
    const restaurant = formatRestaurantForClient(restaurantRow);
    const openCheck = isRestaurantAcceptingOrders(restaurant);
    if (!openCheck.open) {
      throw new CommerceError(openCheck.reason, 400, 'RESTAURANT_CLOSED');
    }

    // GUARDRAIL 2: Dietary safety
    const dietCheck = checkDietarySafety(dish, profile.diet_preference);
    if (!dietCheck.safe) {
      throw new CommerceError(dietCheck.reason, 400, 'DIET_VIOLATION', {
        dish_id: dish.id,
        dish_veg_type: dish.veg_type,
        user_diet: profile.diet_preference,
      });
    }

    // GUARDRAIL 1: Allergen safety
    const allergenCheck = checkAllergenSafety(dish, profile.allergens);
    if (!allergenCheck.safe) {
      throw new CommerceError(allergenCheck.reason, 400, 'ALLERGEN_VIOLATION', {
        dish_id: dish.id,
        conflicts: allergenCheck.conflicts,
        user_allergens: profile.allergens,
      });
    }

    const cart = ensureCart(userId, tx);
    const existingItems = tx.prepare('SELECT * FROM cart_items WHERE cart_id = ?').all(cart.id);

    if (cart.restaurant_id && cart.restaurant_id !== restaurant.id && existingItems.length > 0) {
      if (!replaceCartIfDifferentRestaurant) {
        const oldRest = tx.prepare('SELECT name FROM restaurants WHERE id = ?').get(cart.restaurant_id);
        throw new CommerceError(
          `Your cart already contains items from "${oldRest?.name || cart.restaurant_id}". Clear your cart first or confirm switching restaurants.`,
          409,
          'DIFFERENT_RESTAURANT'
        );
      }
      tx.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.id);
    }

    const existingItem = tx
      .prepare('SELECT * FROM cart_items WHERE cart_id = ? AND dish_id = ?')
      .get(cart.id, dish.id);

    const newQty = existingItem ? existingItem.quantity + qty : qty;

    // Optional strict budget check on add (used by MCP/agents when requested)
    const delivery = calculateDeliveryMetrics(restaurant, profile, dish.prep_minutes);
    const otherSubtotal = existingItems
      .filter((i) => i.dish_id !== dish.id && cart.restaurant_id === restaurant.id)
      .reduce((s, i) => s + i.unit_price * i.quantity, 0);
    const projectedTotal = otherSubtotal + newQty * dish.price + delivery.deliveryFee;

    if (enforceBudget && profile.default_budget > 0 && projectedTotal > profile.default_budget) {
      throw new CommerceError(
        `Adding ${qty}x "${dish.name}" would bring total (with ₹${delivery.deliveryFee} delivery) to ₹${projectedTotal}, exceeding your budget of ₹${profile.default_budget}.`,
        400,
        'BUDGET_EXCEEDED',
        { projected_total: projectedTotal, budget: profile.default_budget }
      );
    }

    if (existingItem) {
      tx.prepare(`
        UPDATE cart_items SET quantity = ?, unit_price = ?, updated_at = datetime('now') WHERE id = ?
      `).run(newQty, dish.price, existingItem.id);
    } else {
      tx.prepare(`
        INSERT INTO cart_items (id, cart_id, dish_id, quantity, unit_price)
        VALUES (?, ?, ?, ?, ?)
      `).run(`ci_${crypto.randomUUID()}`, cart.id, dish.id, newQty, dish.price);
    }

    tx.prepare(`
      UPDATE carts SET restaurant_id = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?
    `).run(restaurant.id, cart.id);

    return getCart(userId, tx);
  }, db);
}

export function updateCartItem(userId, itemIdOrDishId, quantity, db = getDb()) {
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 0 || qty > 50) {
    throw new CommerceError('Quantity must be an integer between 0 and 50.', 400, 'INVALID_QUANTITY');
  }

  return withTransaction((tx) => {
    const cart = ensureCart(userId, tx);
    const item = tx
      .prepare('SELECT * FROM cart_items WHERE cart_id = ? AND (id = ? OR dish_id = ?)')
      .get(cart.id, String(itemIdOrDishId), String(itemIdOrDishId));

    if (!item) {
      throw new CommerceError('Cart item not found.', 404, 'CART_ITEM_NOT_FOUND');
    }

    if (qty === 0) {
      tx.prepare('DELETE FROM cart_items WHERE id = ?').run(item.id);
    } else {
      tx.prepare(`
        UPDATE cart_items SET quantity = ?, updated_at = datetime('now') WHERE id = ?
      `).run(qty, item.id);
    }

    const remaining = tx.prepare('SELECT COUNT(*) as cnt FROM cart_items WHERE cart_id = ?').get(cart.id).cnt;
    tx.prepare(`
      UPDATE carts
      SET restaurant_id = ?, version = version + 1, updated_at = datetime('now')
      WHERE id = ?
    `).run(remaining === 0 ? null : cart.restaurant_id, cart.id);

    return getCart(userId, tx);
  }, db);
}

export function removeCartItem(userId, itemIdOrDishId, db = getDb()) {
  return updateCartItem(userId, itemIdOrDishId, 0, db);
}

export function clearCart(userId, db = getDb()) {
  return withTransaction((tx) => {
    const cart = ensureCart(userId, tx);
    tx.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.id);
    tx.prepare(`
      UPDATE carts SET restaurant_id = NULL, version = version + 1, updated_at = datetime('now') WHERE id = ?
    `).run(cart.id);
    return getCart(userId, tx);
  }, db);
}

// =========================================================
// ORDER PREVIEW, CONFIRMATION & PLACEMENT
// =========================================================
export function previewOrder(userId, { enforceBudget = false, ttlSeconds = config.confirmationTtlSeconds } = {}, db = getDb()) {
  return withTransaction((tx) => {
    const cart = getCart(userId, tx);
    if (!cart.items.length || !cart.restaurant) {
      throw new CommerceError('Your cart is empty. Add items before previewing an order.', 400, 'EMPTY_CART');
    }

    // Revalidate restaurant open status
    const openCheck = isRestaurantAcceptingOrders(cart.restaurant);
    if (!openCheck.open) {
      throw new CommerceError(openCheck.reason, 400, 'RESTAURANT_CLOSED');
    }

    // Revalidate availability, diet, allergens
    if (!cart.availability_validation.passed) {
      throw new CommerceError(cart.availability_validation.issues.join(' '), 400, 'AVAILABILITY_ERROR');
    }
    if (!cart.dietary_validation.passed) {
      throw new CommerceError(cart.dietary_validation.issues.join(' '), 400, 'DIET_VIOLATION');
    }
    if (!cart.allergen_validation.passed) {
      throw new CommerceError(cart.allergen_validation.issues.join(' '), 400, 'ALLERGEN_VIOLATION');
    }

    // Optional strict budget check
    if (enforceBudget && !cart.budget_validation.within_budget) {
      throw new CommerceError(cart.budget_validation.message, 400, 'BUDGET_EXCEEDED', {
        total_amount: cart.total_amount,
        budget: cart.budget_validation.user_budget,
      });
    }

    const requiresHighValueConfirmation = cart.total_amount > config.highValueThreshold;
    const confirmationId = generateConfirmationId();
    const expiresAt = new Date(Date.now() + Number(ttlSeconds) * 1000).toISOString();

    const snapshot = {
      restaurant: {
        id: cart.restaurant.id,
        name: cart.restaurant.name,
        city: cart.restaurant.city,
        cuisine: cart.restaurant.cuisine,
      },
      items: cart.items,
      subtotal: cart.subtotal,
      delivery_fee: cart.delivery_fee,
      total_amount: cart.total_amount,
      eta_minutes: cart.eta_minutes,
      distance_km: cart.distance_km,
    };

    tx.prepare(`
      INSERT INTO order_confirmations
      (id, user_id, cart_id, cart_version, subtotal, delivery_fee, total_amount, eta_minutes, requires_high_value_ok, snapshot_json, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      confirmationId,
      userId,
      cart.cart_id,
      cart.version,
      cart.subtotal,
      cart.delivery_fee,
      cart.total_amount,
      cart.eta_minutes,
      requiresHighValueConfirmation ? 1 : 0,
      JSON.stringify(snapshot),
      expiresAt
    );

    return {
      confirmation_id: confirmationId,
      expires_at: expiresAt,
      expires_in_seconds: Number(ttlSeconds),
      cart_summary: {
        restaurant: snapshot.restaurant,
        items: snapshot.items,
        subtotal: cart.subtotal,
        delivery_fee: cart.delivery_fee,
        total_amount: cart.total_amount,
        eta_minutes: cart.eta_minutes,
        distance_km: cart.distance_km,
      },
      total_amount: cart.total_amount,
      eta_minutes: cart.eta_minutes,
      requires_high_value_confirmation: requiresHighValueConfirmation,
      high_value_threshold: config.highValueThreshold,
      applied_checks: {
        dietary: cart.dietary_validation,
        allergens: cart.allergen_validation,
        availability: cart.availability_validation,
        budget: cart.budget_validation,
      },
      prompt: requiresHighValueConfirmation
        ? `This order totals ₹${cart.total_amount}, which exceeds ₹${config.highValueThreshold}. Please provide additional explicit confirmation to place this high-value order.`
        : 'Would you like me to place this order?',
    };
  }, db);
}

/**
 * CRITICAL SECURITY REQUIREMENT:
 * Orders can NEVER be placed without a valid, unexpired, single-use confirmation_id
 * generated by preview_order and bound to the authenticated user, cart version, and total.
 */
export function placeOrder(userId, confirmationId, { highValueConfirmed = false } = {}, db = getDb()) {
  if (!confirmationId || typeof confirmationId !== 'string') {
    throw new CommerceError(
      'A valid confirmation_id generated by preview_order is required to place an order.',
      400,
      'MISSING_CONFIRMATION_ID'
    );
  }

  return withTransaction((tx) => {
    const confirmation = tx
      .prepare('SELECT * FROM order_confirmations WHERE id = ?')
      .get(confirmationId.trim());

    if (!confirmation) {
      throw new CommerceError('Invalid confirmation_id. Please run preview_order first.', 400, 'INVALID_CONFIRMATION_ID');
    }

    if (confirmation.user_id !== userId) {
      throw new CommerceError('Forbidden: this confirmation_id does not belong to your account.', 403, 'CONFIRMATION_OWNER_MISMATCH');
    }

    if (confirmation.consumed_at) {
      throw new CommerceError('This confirmation_id has already been used. Duplicate orders are blocked.', 409, 'CONFIRMATION_ALREADY_USED');
    }

    if (new Date(confirmation.expires_at).getTime() < Date.now()) {
      throw new CommerceError('This confirmation_id has expired. Please call preview_order again.', 410, 'CONFIRMATION_EXPIRED');
    }

    const cart = getCart(userId, tx);
    if (!cart.items.length || !cart.restaurant) {
      throw new CommerceError('Cart is empty. Cannot place order.', 400, 'EMPTY_CART');
    }

    if (cart.cart_id !== confirmation.cart_id || cart.version !== confirmation.cart_version) {
      throw new CommerceError('Your cart has changed since preview_order. Please preview your order again.', 409, 'CART_CHANGED');
    }

    if (cart.total_amount !== confirmation.total_amount) {
      throw new CommerceError('Order total changed since preview_order. Please preview again.', 409, 'TOTAL_MISMATCH');
    }

    // Revalidate ALL guardrails right before placing
    const openCheck = isRestaurantAcceptingOrders(cart.restaurant);
    if (!openCheck.open) {
      throw new CommerceError(openCheck.reason, 400, 'RESTAURANT_CLOSED');
    }
    if (!cart.availability_validation.passed) {
      throw new CommerceError(cart.availability_validation.issues.join(' '), 400, 'AVAILABILITY_ERROR');
    }
    if (!cart.dietary_validation.passed) {
      throw new CommerceError(cart.dietary_validation.issues.join(' '), 400, 'DIET_VIOLATION');
    }
    if (!cart.allergen_validation.passed) {
      throw new CommerceError(cart.allergen_validation.issues.join(' '), 400, 'ALLERGEN_VIOLATION');
    }

    // GUARDRAIL 3: High-value (> ₹2,000) additional explicit confirmation check
    if (cart.total_amount > config.highValueThreshold && !highValueConfirmed) {
      throw new CommerceError(
        `Order total ₹${cart.total_amount} exceeds ₹${config.highValueThreshold}. Additional explicit confirmation (high_value_confirmed=true) is required.`,
        400,
        'HIGH_VALUE_CONFIRMATION_REQUIRED'
      );
    }

    // Prevent duplicate order with same confirmation_id (also enforced by UNIQUE constraint)
    const dupOrder = tx
      .prepare('SELECT id FROM orders WHERE confirmation_id = ?')
      .get(confirmation.id);
    if (dupOrder) {
      throw new CommerceError('Duplicate order prevented for this confirmation_id.', 409, 'DUPLICATE_ORDER');
    }

    const profile = getProfile(userId, tx);
    const orderId = generateOrderId();

    tx.prepare(`
      INSERT INTO orders
      (id, user_id, restaurant_id, confirmation_id, status, subtotal, delivery_fee, total_amount, eta_minutes, distance_km, delivery_addr)
      VALUES (?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      userId,
      cart.restaurant.id,
      confirmation.id,
      cart.subtotal,
      cart.delivery_fee,
      cart.total_amount,
      cart.eta_minutes,
      cart.distance_km,
      profile.delivery_address || `${profile.city} Delivery Address`
    );

    const insertItem = tx.prepare(`
      INSERT INTO order_items (id, order_id, dish_id, dish_name, quantity, unit_price, line_total)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of cart.items) {
      insertItem.run(
        `oi_${crypto.randomUUID()}`,
        orderId,
        item.dish_id,
        item.name,
        item.quantity,
        item.unit_price,
        item.line_total
      );
    }

    tx.prepare(`
      INSERT INTO order_status_history (id, order_id, status, note)
      VALUES (?, ?, 'PLACED', 'Order placed and confirmed by user.')
    `).run(`osh_${crypto.randomUUID()}`, orderId);

    // Mark confirmation single-use consumed
    tx.prepare(`
      UPDATE order_confirmations SET consumed_at = datetime('now') WHERE id = ?
    `).run(confirmation.id);

    // Clear cart & increment version
    tx.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.cart_id);
    tx.prepare(`
      UPDATE carts SET restaurant_id = NULL, version = version + 1, updated_at = datetime('now') WHERE id = ?
    `).run(cart.cart_id);

    return trackOrder(userId, orderId, tx);
  }, db);
}

// =========================================================
// ORDER TRACKING, HISTORY & CANCELLATION
// =========================================================
export function listOrders(userId, db = getDb()) {
  const rows = db
    .prepare(`
      SELECT o.*, r.name AS restaurant_name, r.cuisine AS restaurant_cuisine, r.city AS restaurant_city
      FROM orders o
      JOIN restaurants r ON r.id = o.restaurant_id
      WHERE o.user_id = ?
      ORDER BY o.created_at DESC
    `)
    .all(userId);

  return rows.map((row) => {
    const items = db
      .prepare('SELECT dish_id, dish_name, quantity, unit_price, line_total FROM order_items WHERE order_id = ?')
      .all(row.id);
    return {
      order_id: row.id,
      status: row.status,
      restaurant_id: row.restaurant_id,
      restaurant_name: row.restaurant_name,
      restaurant_cuisine: row.restaurant_cuisine,
      restaurant_city: row.restaurant_city,
      items,
      subtotal: row.subtotal,
      delivery_fee: row.delivery_fee,
      total_amount: row.total_amount,
      eta_minutes: row.eta_minutes,
      distance_km: row.distance_km,
      delivery_address: row.delivery_addr,
      can_cancel: CANCELLABLE_STATUSES.includes(row.status),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  });
}

export function trackOrder(userId, orderId, db = getDb()) {
  const row = db
    .prepare(`
      SELECT o.*, r.name AS restaurant_name, r.cuisine AS restaurant_cuisine, r.city AS restaurant_city
      FROM orders o
      JOIN restaurants r ON r.id = o.restaurant_id
      WHERE o.id = ?
    `)
    .get(String(orderId));

  if (!row) {
    throw new CommerceError(`Order "${orderId}" not found.`, 404, 'ORDER_NOT_FOUND');
  }
  if (row.user_id !== userId) {
    throw new CommerceError('Forbidden: you can only track your own orders.', 403, 'ORDER_OWNER_MISMATCH');
  }

  const items = db
    .prepare('SELECT dish_id, dish_name, quantity, unit_price, line_total FROM order_items WHERE order_id = ?')
    .all(row.id);
  const timeline = db
    .prepare('SELECT status, note, created_at FROM order_status_history WHERE order_id = ? ORDER BY created_at ASC')
    .all(row.id);

  return {
    order_id: row.id,
    confirmation_id: row.confirmation_id,
    status: row.status,
    restaurant: {
      id: row.restaurant_id,
      name: row.restaurant_name,
      cuisine: row.restaurant_cuisine,
      city: row.restaurant_city,
    },
    items,
    subtotal: row.subtotal,
    delivery_fee: row.delivery_fee,
    total_amount: row.total_amount,
    eta_minutes: row.eta_minutes,
    distance_km: row.distance_km,
    delivery_address: row.delivery_addr,
    can_cancel: CANCELLABLE_STATUSES.includes(row.status),
    timeline,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function cancelOrder(userId, orderId, reason = 'Cancelled by user.', db = getDb()) {
  return withTransaction((tx) => {
    const row = tx.prepare('SELECT * FROM orders WHERE id = ?').get(String(orderId));
    if (!row) {
      throw new CommerceError(`Order "${orderId}" not found.`, 404, 'ORDER_NOT_FOUND');
    }
    if (row.user_id !== userId) {
      throw new CommerceError('Forbidden: you can only cancel your own orders.', 403, 'ORDER_OWNER_MISMATCH');
    }
    if (!CANCELLABLE_STATUSES.includes(row.status)) {
      throw new CommerceError(
        `Order "${orderId}" cannot be cancelled because it is already in "${row.status}" status.`,
        400,
        'ORDER_NOT_CANCELLABLE'
      );
    }

    tx.prepare(`UPDATE orders SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ?`).run(row.id);
    tx.prepare(`
      INSERT INTO order_status_history (id, order_id, status, note)
      VALUES (?, ?, 'CANCELLED', ?)
    `).run(`osh_${crypto.randomUUID()}`, row.id, reason);

    return {
      ok: true,
      message: `Order ${row.id} has been cancelled successfully.`,
      order: trackOrder(userId, row.id, tx),
    };
  }, db);
}

// =========================================================
// USER PREFERENCE MEMORY (G2)
// =========================================================
export function getUserPreferences(userId, db = getDb()) {
  const rows = db
    .prepare('SELECT pref_key, pref_value, updated_at FROM user_preferences WHERE user_id = ?')
    .all(userId);
  const prefs = {};
  for (const r of rows) {
    try {
      prefs[r.pref_key] = JSON.parse(r.pref_value);
    } catch {
      prefs[r.pref_key] = r.pref_value;
    }
  }

  // Derive order-history memory (never overrides current safety profile!)
  const pastOrders = listOrders(userId, db);
  const restaurantCounts = new Map();
  const dishCounts = new Map();
  const cuisineCounts = new Map();

  for (const order of pastOrders) {
    if (order.status === 'CANCELLED') continue;
    restaurantCounts.set(order.restaurant_id, {
      id: order.restaurant_id,
      name: order.restaurant_name,
      cuisine: order.restaurant_cuisine,
      count: (restaurantCounts.get(order.restaurant_id)?.count || 0) + 1,
    });
    cuisineCounts.set(order.restaurant_cuisine, (cuisineCounts.get(order.restaurant_cuisine) || 0) + 1);
    for (const item of order.items) {
      dishCounts.set(item.dish_id, {
        dish_id: item.dish_id,
        dish_name: item.dish_name,
        restaurant_id: order.restaurant_id,
        restaurant_name: order.restaurant_name,
        count: (dishCounts.get(item.dish_id)?.count || 0) + item.quantity,
      });
    }
  }

  return {
    saved_preferences: prefs,
    order_memory: {
      total_orders: pastOrders.length,
      usual_restaurants: [...restaurantCounts.values()].sort((a, b) => b.count - a.count).slice(0, 3),
      usual_dishes: [...dishCounts.values()].sort((a, b) => b.count - a.count).slice(0, 5),
      top_cuisines: [...cuisineCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([cuisine, count]) => ({ cuisine, count })),
      last_order: pastOrders[0] || null,
    },
  };
}

export function updateUserPreferences(userId, updates = {}, db = getDb()) {
  const upsert = db.prepare(`
    INSERT INTO user_preferences (id, user_id, pref_key, pref_value, updated_at)
    VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(user_id, pref_key) DO UPDATE SET
      pref_value = excluded.pref_value,
      updated_at = datetime('now')
  `);
  for (const [key, value] of Object.entries(updates)) {
    if (!key || key.length > 64) continue;
    upsert.run(`pref_${crypto.randomUUID()}`, userId, key, JSON.stringify(value));
  }
  return getUserPreferences(userId, db);
}

export { ORDER_STATUSES };
