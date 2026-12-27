import crypto from 'node:crypto';
import { getDb, withTransaction } from '../database/db.js';
import { config, CITY_COORDS } from '../config/env.js';
import {
  generateSecureToken,
  hashPassword,
  verifyPassword,
  sha256,
  normalizeDiet,
  normalizeAllergens,
  parseAllergens,
  SUPPORTED_DIETS,
} from '../guardrails/index.js';

export class AuthError extends Error {
  constructor(message, status = 401, code = 'UNAUTHORIZED') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function formatUserProfile(row) {
  if (!row) return null;
  return {
    id: row.user_id || row.id,
    email: row.email,
    role: row.role || 'user',
    full_name: row.full_name,
    delivery_address: row.delivery_address || '',
    city: row.city || 'Bengaluru',
    lat: Number(row.lat ?? CITY_COORDS.Bengaluru.lat),
    lng: Number(row.lng ?? CITY_COORDS.Bengaluru.lng),
    diet_preference: row.diet_preference || 'veg',
    allergens: parseAllergens(row.allergens),
    default_budget: Number(row.default_budget ?? 500),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function createSession(tx, userId, tokenType = 'access', ttlDays = config.sessionTtlDays) {
  const token = generateSecureToken(tokenType === 'eval' ? 'twgeval' : 'twg');
  const tokenHash = sha256(token);
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  const sessionId = `ses_${crypto.randomUUID()}`;

  tx.prepare(`
    INSERT INTO user_sessions (id, user_id, token_hash, token_type, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(sessionId, userId, tokenHash, tokenType, expiresAt);

  return { token, expiresAt, sessionId };
}

export function signupUser(input, db = getDb()) {
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const fullName = String(input.full_name || input.fullName || '').trim();
  const city = String(input.city || 'Bengaluru').trim();
  const deliveryAddress = String(
    input.delivery_address || input.deliveryAddress || `${city} City Center`
  ).trim();
  const dietRaw = input.diet_preference || input.diet || 'veg';
  const diet = normalizeDiet(dietRaw);
  if (!diet || !SUPPORTED_DIETS.includes(diet)) {
    throw new AuthError(`Invalid diet preference "${dietRaw}". Supported: ${SUPPORTED_DIETS.join(', ')}`, 400, 'INVALID_DIET');
  }
  const allergens = normalizeAllergens(input.allergens || []);
  const defaultBudget = Number(input.default_budget ?? input.budget ?? 500);

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AuthError('Please provide a valid email address.', 400, 'INVALID_EMAIL');
  }
  if (password.length < 6) {
    throw new AuthError('Password must be at least 6 characters long.', 400, 'WEAK_PASSWORD');
  }
  if (!fullName) {
    throw new AuthError('Full name is required.', 400, 'MISSING_NAME');
  }
  if (!Number.isFinite(defaultBudget) || defaultBudget <= 0) {
    throw new AuthError('Default budget must be a positive number.', 400, 'INVALID_BUDGET');
  }

  const coords = CITY_COORDS[city] || CITY_COORDS.Bengaluru;

  return withTransaction((tx) => {
    const existing = tx.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      throw new AuthError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
    }

    const userId = `usr_${crypto.randomUUID()}`;
    const profileId = `prf_${crypto.randomUUID()}`;
    const cartId = `crt_${crypto.randomUUID()}`;

    tx.prepare(`
      INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, 'user')
    `).run(userId, email, hashPassword(password));

    tx.prepare(`
      INSERT INTO user_profiles (id, user_id, full_name, delivery_address, city, lat, lng, diet_preference, allergens, default_budget)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      profileId,
      userId,
      fullName,
      deliveryAddress,
      city,
      Number(input.lat ?? coords.lat),
      Number(input.lng ?? coords.lng),
      diet,
      JSON.stringify(allergens),
      Math.round(defaultBudget)
    );

    tx.prepare(`INSERT INTO carts (id, user_id, version) VALUES (?, ?, 1)`).run(cartId, userId);

    const session = createSession(tx, userId, 'access');
    const profile = getProfile(userId, tx);
    return { token: session.token, expires_at: session.expiresAt, user: profile };
  }, db);
}

export function loginUser({ email, password }, db = getDb()) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !password) {
    throw new AuthError('Email and password are required.', 400, 'MISSING_CREDENTIALS');
  }

  const user = db
    .prepare('SELECT id, email, password_hash, role, is_active FROM users WHERE email = ?')
    .get(normalizedEmail);

  if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
    throw new AuthError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const session = withTransaction((tx) => createSession(tx, user.id, 'access'), db);
  const profile = getProfile(user.id, db);
  return { token: session.token, expires_at: session.expiresAt, user: profile };
}

export function logoutToken(token, db = getDb()) {
  if (!token) return { ok: true };
  const tokenHash = sha256(token);
  db.prepare(`UPDATE user_sessions SET revoked_at = datetime('now') WHERE token_hash = ?`).run(
    tokenHash
  );
  return { ok: true };
}

/**
 * REQUIRED EVALUATION TOKEN API:
 * Every request creates a fresh evaluation user, persists profile & restrictions,
 * and returns `{ token: "..." }` usable against both Commerce API and MCP server.
 */
export function createEvalUserToken({ diet, allergens = [], city = 'Bengaluru', budget = 500 }, db = getDb()) {
  const normalizedDiet = normalizeDiet(diet || 'veg');
  if (!normalizedDiet || !SUPPORTED_DIETS.includes(normalizedDiet)) {
    throw new AuthError(
      `Unsupported diet "${diet}". Supported diets: ${SUPPORTED_DIETS.join(', ')}`,
      400,
      'INVALID_DIET'
    );
  }
  const normalizedAllergens = normalizeAllergens(Array.isArray(allergens) ? allergens : []);
  const numericBudget = Number(budget ?? 500);
  if (!Number.isFinite(numericBudget) || numericBudget <= 0) {
    throw new AuthError('budget must be a positive number.', 400, 'INVALID_BUDGET');
  }
  const cleanCity = String(city || 'Bengaluru').trim();
  const coords = CITY_COORDS[cleanCity] || CITY_COORDS.Bengaluru;

  return withTransaction((tx) => {
    const shortId = crypto.randomBytes(6).toString('hex');
    const userId = `eval_${crypto.randomUUID()}`;
    const email = `eval_${shortId}_${Date.now()}@eval.twiggy.local`;
    const randomPassword = crypto.randomBytes(24).toString('hex');

    tx.prepare(`
      INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, 'eval')
    `).run(userId, email, hashPassword(randomPassword));

    tx.prepare(`
      INSERT INTO user_profiles (id, user_id, full_name, delivery_address, city, lat, lng, diet_preference, allergens, default_budget)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `prf_${crypto.randomUUID()}`,
      userId,
      `Eval User ${shortId}`,
      `${cleanCity} Central Hub`,
      cleanCity,
      coords.lat,
      coords.lng,
      normalizedDiet,
      JSON.stringify(normalizedAllergens),
      Math.round(numericBudget)
    );

    tx.prepare(`INSERT INTO carts (id, user_id, version) VALUES (?, ?, 1)`).run(
      `crt_${crypto.randomUUID()}`,
      userId
    );

    const session = createSession(tx, userId, 'eval', 1);
    return { token: session.token, userId, expiresAt: session.expiresAt };
  }, db);
}

export function authenticateToken(token, db = getDb()) {
  if (!token || typeof token !== 'string') {
    throw new AuthError('Authentication token required.', 401, 'MISSING_TOKEN');
  }
  const cleanToken = token.replace(/^Bearer\s+/i, '').trim();
  if (!cleanToken) {
    throw new AuthError('Authentication token required.', 401, 'MISSING_TOKEN');
  }

  const tokenHash = sha256(cleanToken);
  const row = db
    .prepare(`
      SELECT
        s.id AS session_id,
        s.token_type,
        s.expires_at,
        s.revoked_at,
        u.id AS user_id,
        u.email,
        u.role,
        u.is_active,
        p.full_name,
        p.delivery_address,
        p.city,
        p.lat,
        p.lng,
        p.diet_preference,
        p.allergens,
        p.default_budget,
        p.created_at,
        p.updated_at
      FROM user_sessions s
      JOIN users u ON u.id = s.user_id
      JOIN user_profiles p ON p.user_id = u.id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash);

  if (!row) {
    throw new AuthError('Invalid access token.', 401, 'INVALID_TOKEN');
  }
  if (row.revoked_at) {
    throw new AuthError('Access token has been revoked.', 401, 'TOKEN_REVOKED');
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    throw new AuthError('Access token has expired.', 401, 'TOKEN_EXPIRED');
  }
  if (!row.is_active) {
    throw new AuthError('User account is inactive.', 403, 'USER_INACTIVE');
  }

  return formatUserProfile(row);
}

export function getProfile(userId, db = getDb()) {
  const row = db
    .prepare(`
      SELECT
        u.id AS user_id,
        u.email,
        u.role,
        p.full_name,
        p.delivery_address,
        p.city,
        p.lat,
        p.lng,
        p.diet_preference,
        p.allergens,
        p.default_budget,
        p.created_at,
        p.updated_at
      FROM users u
      JOIN user_profiles p ON p.user_id = u.id
      WHERE u.id = ?
    `)
    .get(userId);
  if (!row) {
    throw new AuthError('User profile not found.', 404, 'PROFILE_NOT_FOUND');
  }
  return formatUserProfile(row);
}

export function updateProfile(userId, updates, db = getDb()) {
  const current = getProfile(userId, db);

  const fullName =
    updates.full_name !== undefined ? String(updates.full_name).trim() : current.full_name;
  const deliveryAddress =
    updates.delivery_address !== undefined
      ? String(updates.delivery_address).trim()
      : current.delivery_address;
  const city = updates.city !== undefined ? String(updates.city).trim() : current.city;
  const dietRaw =
    updates.diet_preference !== undefined
      ? updates.diet_preference
      : updates.diet !== undefined
        ? updates.diet
        : current.diet_preference;
  const diet = normalizeDiet(dietRaw);
  if (!diet || !SUPPORTED_DIETS.includes(diet)) {
    throw new AuthError(
      `Invalid diet "${dietRaw}". Supported: ${SUPPORTED_DIETS.join(', ')}`,
      400,
      'INVALID_DIET'
    );
  }
  const allergens =
    updates.allergens !== undefined
      ? normalizeAllergens(updates.allergens)
      : current.allergens;
  const defaultBudget =
    updates.default_budget !== undefined
      ? Number(updates.default_budget)
      : updates.budget !== undefined
        ? Number(updates.budget)
        : current.default_budget;

  if (!Number.isFinite(defaultBudget) || defaultBudget <= 0) {
    throw new AuthError('Default budget must be a positive number.', 400, 'INVALID_BUDGET');
  }

  const coords =
    city !== current.city && CITY_COORDS[city]
      ? CITY_COORDS[city]
      : { lat: Number(updates.lat ?? current.lat), lng: Number(updates.lng ?? current.lng) };

  db.prepare(`
    UPDATE user_profiles
    SET full_name = ?,
        delivery_address = ?,
        city = ?,
        lat = ?,
        lng = ?,
        diet_preference = ?,
        allergens = ?,
        default_budget = ?,
        updated_at = datetime('now')
    WHERE user_id = ?
  `).run(
    fullName || current.full_name,
    deliveryAddress,
    city,
    coords.lat,
    coords.lng,
    diet,
    JSON.stringify(allergens),
    Math.round(defaultBudget),
    userId
  );

  return getProfile(userId, db);
}
