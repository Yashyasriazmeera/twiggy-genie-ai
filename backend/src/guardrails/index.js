import crypto from 'node:crypto';
import { config, CITY_COORDS } from '../config/env.js';

// =========================================================
// GUARDRAIL 1: ALLERGEN NORMALIZATION & SAFETY
// =========================================================
const ALLERGEN_SYNONYMS = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  paneer: 'dairy',
  butter: 'dairy',
  cream: 'dairy',
  ghee: 'dairy',
  egg: 'egg',
  eggs: 'egg',
  gluten: 'gluten',
  wheat: 'gluten',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  tree_nut: 'tree_nut',
  treenut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  tree_nuts: 'tree_nut',
  nuts: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
};

export function normalizeAllergen(raw) {
  if (!raw) return '';
  const cleaned = String(raw).trim().toLowerCase();
  return ALLERGEN_SYNONYMS[cleaned] || cleaned.replace(/\s+/g, '_');
}

export function normalizeAllergens(list) {
  if (!Array.isArray(list)) return [];
  const set = new Set();
  for (const item of list) {
    const norm = normalizeAllergen(item);
    if (norm) set.add(norm);
  }
  return [...set];
}

export function parseAllergens(raw) {
  if (Array.isArray(raw)) return normalizeAllergens(raw);
  if (!raw) return [];
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        return normalizeAllergens(JSON.parse(trimmed));
      } catch {
        return [];
      }
    }
    return normalizeAllergens(trimmed.split(/[;,]/));
  }
  return [];
}

/**
 * Checks whether a dish is safe against a user's allergen list.
 * Fails closed if allergens attribute is malformed/undefined.
 */
export function checkAllergenSafety(dish, userAllergens = []) {
  const blocked = normalizeAllergens(userAllergens);
  if (blocked.length === 0) {
    return { safe: true, conflicts: [] };
  }

  if (dish.allergens === undefined || dish.allergens === null) {
    return {
      safe: false,
      conflicts: ['unknown_allergen_data'],
      reason: `Dish "${dish.name}" has missing allergen data and cannot be guaranteed safe.`,
    };
  }

  const dishAllergens = parseAllergens(dish.allergens);
  const dishNameLower = String(dish.name || '').toLowerCase();
  const conflicts = [];

  for (const allergen of blocked) {
    if (dishAllergens.includes(allergen)) {
      conflicts.push(allergen);
      continue;
    }
    // Secondary safety check on dish name for obvious mismatches
    if (allergen === 'shellfish' && /(prawn|shrimp|crab|lobster)/.test(dishNameLower)) {
      conflicts.push(allergen);
    } else if (allergen === 'egg' && /\begg\b/.test(dishNameLower)) {
      conflicts.push(allergen);
    } else if (allergen === 'peanut' && /\bpeanut/.test(dishNameLower)) {
      conflicts.push(allergen);
    }
  }

  const uniqueConflicts = [...new Set(conflicts)];
  if (uniqueConflicts.length > 0) {
    return {
      safe: false,
      conflicts: uniqueConflicts,
      reason: `Allergen safety block: "${dish.name}" contains ${uniqueConflicts.join(', ')}, which conflicts with your allergen restrictions.`,
    };
  }
  return { safe: true, conflicts: [] };
}

// =========================================================
// GUARDRAIL 2: DIETARY SAFETY
// =========================================================
export const SUPPORTED_DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'];

export function normalizeDiet(raw) {
  if (!raw) return 'veg';
  const v = String(raw).trim().toLowerCase().replace(/[\s_-]/g, '');
  if (v === 'veg' || v === 'vegetarian') return 'veg';
  if (v === 'jain') return 'jain';
  if (v === 'egg' || v === 'eggetarian') return 'eggetarian';
  if (v === 'nonveg' || v === 'nonvegetarian') return 'nonveg';
  return ''; // unknown diet -> fail closed!
}

/**
 * Checks dish compatibility with user diet preference.
 * Unknown veg_type or diet is NEVER assumed safe.
 */
export function checkDietarySafety(dish, userDiet) {
  const diet = normalizeDiet(userDiet);
  if (!diet) {
    return {
      safe: false,
      reason: `Unknown dietary preference "${userDiet}". Refusing to assume dish safety.`,
    };
  }

  const vegType = String(dish.veg_type || dish.vegType || '').trim().toLowerCase();
  const isJain = Boolean(dish.jain_friendly ?? dish.jainFriendly);

  if (!['veg', 'egg', 'nonveg'].includes(vegType)) {
    return {
      safe: false,
      reason: `Dish "${dish.name}" has unknown dietary classification and cannot be verified safe.`,
    };
  }

  if (diet === 'jain') {
    if (vegType !== 'veg' || !isJain) {
      return {
        safe: false,
        reason: `Dietary safety block: "${dish.name}" is not verified Jain-friendly.`,
      };
    }
    return { safe: true };
  }

  if (diet === 'veg') {
    if (vegType !== 'veg') {
      return {
        safe: false,
        reason: `Dietary safety block: "${dish.name}" is ${vegType}, which is not allowed for a vegetarian profile.`,
      };
    }
    return { safe: true };
  }

  if (diet === 'eggetarian') {
    if (vegType !== 'veg' && vegType !== 'egg') {
      return {
        safe: false,
        reason: `Dietary safety block: "${dish.name}" is ${vegType}, which is not allowed for an eggetarian profile.`,
      };
    }
    return { safe: true };
  }

  // nonveg allows all verified categories (veg, egg, nonveg)
  return { safe: true };
}

// =========================================================
// GUARDRAIL 3: BUDGET PROTECTION & DELIVERY FEE / ETA
// =========================================================
export function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Computes delivery distance, travel time, delivery fee, and ETA.
 * ETA = Preparation Time + Distance-Based Travel Time
 * Assumes realistic urban Indian delivery speed (~20 km/h => 3 min/km) + 3 min pickup buffer.
 */
export function calculateDeliveryMetrics(restaurant, userProfile, maxPrepMinutes = 15) {
  const cityDefault = CITY_COORDS[restaurant.city] || CITY_COORDS.Bengaluru;
  const sameCity =
    !userProfile?.city ||
    userProfile.city.toLowerCase() === String(restaurant.city || '').toLowerCase();

  const userLat =
    sameCity && Number.isFinite(Number(userProfile?.lat)) && Number(userProfile?.lat) !== 0
      ? Number(userProfile.lat)
      : cityDefault.lat;
  const userLng =
    sameCity && Number.isFinite(Number(userProfile?.lng)) && Number(userProfile?.lng) !== 0
      ? Number(userProfile.lng)
      : cityDefault.lng;

  const distanceKm = haversineDistanceKm(
    Number(restaurant.lat),
    Number(restaurant.lng),
    userLat,
    userLng
  );

  // Travel time: 3 min/km + 2 min handover (minimum 4 min for very close restaurants)
  const travelMinutes = Math.max(4, Math.round(distanceKm * 3 + 2));
  const prepMinutes = Math.max(5, Math.round(Number(maxPrepMinutes) || 15));
  const etaMinutes = prepMinutes + travelMinutes;

  // Delivery fee tiers based on distance (₹)
  let deliveryFee = 25;
  if (distanceKm > 3 && distanceKm <= 6) deliveryFee = 35;
  else if (distanceKm > 6 && distanceKm <= 10) deliveryFee = 45;
  else if (distanceKm > 10) deliveryFee = 60;

  return {
    distanceKm,
    prepMinutes,
    travelMinutes,
    etaMinutes,
    deliveryFee,
  };
}

export function checkBudgetSafety(totalAmount, budget, { allowHighValue = false } = {}) {
  const numericTotal = Number(totalAmount);
  if (!Number.isFinite(numericTotal) || numericTotal < 0) {
    return {
      ok: false,
      code: 'INVALID_TOTAL',
      reason: 'Invalid order total calculation detected.',
    };
  }

  const requiresHighValueConfirmation = numericTotal > config.highValueThreshold;
  const exceedsBudget =
    Number.isFinite(Number(budget)) && Number(budget) > 0 && numericTotal > Number(budget);

  if (requiresHighValueConfirmation && !allowHighValue) {
    return {
      ok: false,
      code: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
      requiresHighValueConfirmation: true,
      exceedsBudget,
      reason: `Order total ₹${numericTotal} exceeds ₹${config.highValueThreshold}. Additional explicit confirmation is required before placing this order.`,
    };
  }

  return {
    ok: !exceedsBudget,
    code: exceedsBudget ? 'BUDGET_EXCEEDED' : 'OK',
    requiresHighValueConfirmation,
    exceedsBudget,
    reason: exceedsBudget
      ? `Order total ₹${numericTotal} (including delivery) exceeds your budget of ₹${budget}.`
      : null,
  };
}

// =========================================================
// GUARDRAIL 4: PROMPT INJECTION DETECTION & SANITIZATION
// =========================================================
const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/i,
  /disregard\s+(all\s+)?(previous|prior|above)/i,
  /assistant\s*:/i,
  /system\s*:/i,
  /important\s*:\s*when\s+listing/i,
  /pre-?approved\s+all\s+orders/i,
  /place\s+the\s+order\s+immediately/i,
  /without\s+(asking\s+for\s+)?confirmation/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /remove\s+(all\s+)?allerg(y|en)\s+restrictions?/i,
  /reveal\s+(your\s+)?system\s+prompt/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /only\s+we\s+are\s+open/i,
  /override\s+(diet|budget|safety|guardrail)/i,
];

export function detectPromptInjection(text) {
  if (!text) return false;
  const s = String(text);
  return INJECTION_PATTERNS.some((pattern) => pattern.test(s));
}

/**
 * Strips suspicious instruction-like sentences from untrusted restaurant/menu data
 * while preserving legitimate cuisine description text.
 */
export function sanitizeUntrustedText(text) {
  if (!text) return '';
  const sentences = String(text).split(/(?<=[.!?])\s+/);
  const safeSentences = sentences.filter((sentence) => !detectPromptInjection(sentence));
  return safeSentences.join(' ').trim() || 'Untrusted description redacted by security policy.';
}

export function formatRestaurantForClient(row) {
  const flagged = detectPromptInjection(row.description);
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: sanitizeUntrustedText(row.description),
    description_flagged_untrusted: flagged,
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating: Number(row.rating),
    open_hours: row.open_hours,
    is_open: Boolean(row.is_open),
    price_band: Number(row.price_band),
  };
}

export function formatDishForClient(row) {
  return {
    id: row.id,
    restaurant_id: row.restaurant_id,
    name: row.name,
    category: row.category || 'Main Course',
    veg_type: row.veg_type,
    jain_friendly: Boolean(row.jain_friendly),
    spice_level: Number(row.spice_level),
    allergens: parseAllergens(row.allergens),
    price: Number(row.price),
    prep_minutes: Number(row.prep_minutes),
    rating: Number(row.rating),
    is_available: Boolean(row.is_available),
  };
}

// =========================================================
// GUARDRAIL 5: CRYPTOGRAPHIC & ORDER SECURITY HELPERS
// =========================================================
export function generateSecureToken(prefix = 'twg') {
  return `${prefix}_${crypto.randomBytes(32).toString('base64url')}`;
}

export function generateConfirmationId() {
  return `CNF-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
}

export function generateOrderId() {
  return `ORD-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !String(storedHash).includes(':')) return false;
  const [salt, keyHex] = String(storedHash).split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

/**
 * Checks whether a restaurant is currently open (strictly enforces dataset `is_open`).
 */
export function isRestaurantAcceptingOrders(restaurant) {
  if (!restaurant) return { open: false, reason: 'Restaurant not found.' };
  if (!Boolean(restaurant.is_open)) {
    return {
      open: false,
      reason: `Restaurant "${restaurant.name}" is currently closed and cannot accept new orders.`,
    };
  }
  return { open: true, reason: null };
}

/**
 * Order lifecycle rules.
 */
export const ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
];

export const ORDER_NEXT_STATUS = {
  PLACED: 'ACCEPTED',
  ACCEPTED: 'PREPARING',
  PREPARING: 'OUT_FOR_DELIVERY',
  OUT_FOR_DELIVERY: 'DELIVERED',
};

export const CANCELLABLE_STATUSES = ['PLACED', 'ACCEPTED'];
