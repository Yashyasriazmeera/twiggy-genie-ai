import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { DATASET_DIR, CITY_COORDS } from '../config/env.js';
import { getDb, withTransaction } from './db.js';

export function inferDishCategory(dishName, restaurantCuisine) {
  const n = String(dishName || '').toLowerCase();
  if (/(cake|brownie|ice cream|kulfi|gulab jamun|halwa|payasam|kheer|rabri|pastry|waffle|dessert|falooda|rasmalai|laddu|jamun|pudding|tart|mousse|tiramisu|donut)/.test(n)) {
    return 'Desserts';
  }
  if (/(lassi|chai|coffee|shake|juice|mojito|soda|tea|cooler|smoothie|buttermilk|drink)/.test(n)) {
    return 'Beverages';
  }
  if (/(biryani|pulao|fried rice|rice|khichdi|jeera rice|curd rice|lemon rice)/.test(n)) {
    return 'Biryani & Rice';
  }
  if (/(dosa|idli|uttapam|vada|upma|pongal|appam|paratha|naan|roti|kulcha|bhatura|poori|chapati)/.test(n)) {
    return 'Dosas & Breads';
  }
  if (/(chaat|pani puri|bhel|samosa|pav bhaji|vada pav|tikki|kathi|roll|momos|pakora|puff|kachori|dhokla|sev puri)/.test(n)) {
    return 'Street Food & Snacks';
  }
  if (/(salad|bowl|quinoa|sprout|grilled|soup|oats|smoothie)/.test(n)) {
    return 'Healthy';
  }
  if (/(tikka|manchurian|chilli|65|kebab|wings|spring roll|fries|nuggets|starter|cutlet|tempura|satay)/.test(n)) {
    return 'Starters';
  }
  if (/(noodle|chowmein|hakka|ramen|pad thai)/.test(n)) {
    return 'Noodles';
  }
  if (restaurantCuisine === 'Desserts') return 'Desserts';
  if (restaurantCuisine === 'Healthy') return 'Healthy';
  if (restaurantCuisine === 'Street Food') return 'Street Food & Snacks';
  return 'Main Course';
}

function hashPasswordSync(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function seedDatabase({ db = getDb(), quiet = false } = {}) {
  const restaurantsPath = path.join(DATASET_DIR, 'restaurants.json');
  const dishesPath = path.join(DATASET_DIR, 'dishes.json');
  const intentsPath = path.join(DATASET_DIR, 'intents.json');

  if (!fs.existsSync(restaurantsPath) || !fs.existsSync(dishesPath)) {
    throw new Error(
      `Dataset files not found at ${DATASET_DIR}. Ensure 1797832421911-twiggy_genie_v1.zip is extracted.`
    );
  }

  const restaurants = JSON.parse(fs.readFileSync(restaurantsPath, 'utf8'));
  const dishes = JSON.parse(fs.readFileSync(dishesPath, 'utf8'));
  const intents = fs.existsSync(intentsPath) ? JSON.parse(fs.readFileSync(intentsPath, 'utf8')) : [];

  const restaurantCuisineMap = new Map(restaurants.map((r) => [r.id, r.cuisine]));

  const summary = withTransaction((tx) => {
    const upsertRestaurant = tx.prepare(`
      INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        city = excluded.city,
        cuisine = excluded.cuisine,
        description = excluded.description,
        lat = excluded.lat,
        lng = excluded.lng,
        rating = excluded.rating,
        open_hours = excluded.open_hours,
        is_open = excluded.is_open,
        price_band = excluded.price_band,
        updated_at = datetime('now')
    `);

    for (const r of restaurants) {
      upsertRestaurant.run(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        Number(r.lat),
        Number(r.lng),
        Number(r.rating),
        r.open_hours,
        r.is_open ? 1 : 0,
        Number(r.price_band)
      );
    }

    const upsertDish = tx.prepare(`
      INSERT INTO dishes (id, restaurant_id, name, category, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating, is_available, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        restaurant_id = excluded.restaurant_id,
        name = excluded.name,
        category = excluded.category,
        veg_type = excluded.veg_type,
        jain_friendly = excluded.jain_friendly,
        spice_level = excluded.spice_level,
        allergens = excluded.allergens,
        price = excluded.price,
        prep_minutes = excluded.prep_minutes,
        rating = excluded.rating,
        updated_at = datetime('now')
    `);

    for (const d of dishes) {
      const cuisine = restaurantCuisineMap.get(d.restaurant_id) || 'Main Course';
      const category = inferDishCategory(d.name, cuisine);
      upsertDish.run(
        d.id,
        d.restaurant_id,
        d.name,
        category,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        Number(d.spice_level ?? 0),
        JSON.stringify(Array.isArray(d.allergens) ? d.allergens : []),
        Number(d.price),
        Number(d.prep_minutes),
        Number(d.rating)
      );
    }

    // Seed one demo account idempotently for immediate walkthroughs
    const demoEmail = 'demo@twiggy.ai';
    const existingDemo = tx.prepare('SELECT id FROM users WHERE email = ?').get(demoEmail);
    if (!existingDemo) {
      const demoUserId = 'user-demo-twiggy';
      const demoCoords = CITY_COORDS.Bengaluru;
      tx.prepare(`
        INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, 'user')
      `).run(demoUserId, demoEmail, hashPasswordSync('DemoPass@123'));
      tx.prepare(`
        INSERT INTO user_profiles (id, user_id, full_name, delivery_address, city, lat, lng, diet_preference, allergens, default_budget)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        'prof-demo-twiggy',
        demoUserId,
        'Aarav Mehta',
        '100 Feet Road, Indiranagar, Bengaluru',
        'Bengaluru',
        demoCoords.lat,
        demoCoords.lng,
        'veg',
        JSON.stringify(['peanut']),
        500
      );
      tx.prepare(`INSERT INTO carts (id, user_id, version) VALUES (?, ?, 1)`).run(
        'cart-demo-twiggy',
        demoUserId
      );
      tx.prepare(`
        INSERT OR IGNORE INTO user_preferences (id, user_id, pref_key, pref_value)
        VALUES (?, ?, 'favorite_cuisines', ?)
      `).run('pref-demo-cuisines', demoUserId, JSON.stringify(['South Indian', 'Biryani']));
      tx.prepare(`
        INSERT OR IGNORE INTO user_preferences (id, user_id, pref_key, pref_value)
        VALUES (?, ?, 'preferred_spice_level', ?)
      `).run('pref-demo-spice', demoUserId, JSON.stringify(3));
    }

    const rCount = tx.prepare('SELECT COUNT(*) as cnt FROM restaurants').get().cnt;
    const dCount = tx.prepare('SELECT COUNT(*) as cnt FROM dishes').get().cnt;
    return { restaurantsCount: rCount, dishesCount: dCount, intentsCount: intents.length };
  }, db);

  if (!quiet) {
    console.log(
      `[Seed] Complete: ${summary.restaurantsCount} restaurants, ${summary.dishesCount} dishes, ${summary.intentsCount} sample intents available.`
    );
  }
  return summary;
}

// Run when invoked directly via `node src/database/seed.js`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedDatabase();
}
