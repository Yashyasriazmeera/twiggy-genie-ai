import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { config, DATASET_DIR, CITY_COORDS } from './config/env.js';
import { getDb, getDbInfo } from './database/db.js';
import { seedDatabase } from './database/seed.js';
import {
  signupUser,
  loginUser,
  logoutToken,
  createEvalUserToken,
  getProfile,
  updateProfile,
} from './auth/service.js';
import {
  searchRestaurants,
  getRestaurantById,
  getMenu,
  getDishById,
  getCart,
  addToCart,
  updateCartItem,
  removeCartItem,
  clearCart,
  previewOrder,
  placeOrder,
  listOrders,
  trackOrder,
  cancelOrder,
  getUserPreferences,
  updateUserPreferences,
} from './services/commerce.js';
import {
  runGenieChat,
  listConversations,
  getConversationMessages,
  getActiveAiEngine,
} from './services/genieAgent.js';
import {
  startOrderSimulator,
  advanceOrderStatuses,
  orderEvents,
} from './simulator/orderSimulator.js';
import {
  requireAuth,
  optionalAuth,
  extractBearerToken,
  rateLimiter,
  errorHandler,
} from './middleware/index.js';

export function createApiApp({ startSimulator = false } = {}) {
  const db = getDb();

  // Auto-seed if database is empty
  const restCount = db.prepare('SELECT COUNT(*) as cnt FROM restaurants').get().cnt;
  if (restCount === 0) {
    seedDatabase({ db, quiet: true });
  }

  if (startSimulator) {
    startOrderSimulator();
  }

  const app = express();
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (config.corsOrigins.includes(origin) || origin.includes('localhost') || origin.includes('127.0.0.1')) {
          return callback(null, true);
        }
        return callback(null, true); // Permissive for deployed eval clients; tighten in CORS_ORIGINS if needed
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(rateLimiter);

  // Health & Metadata
  app.get('/health', (_req, res) => {
    const rCnt = db.prepare('SELECT COUNT(*) as cnt FROM restaurants').get().cnt;
    const dCnt = db.prepare('SELECT COUNT(*) as cnt FROM dishes').get().cnt;
    res.json({
      status: 'ok',
      service: 'twiggy-genie-api',
      ai_engine: getActiveAiEngine(),
      database: getDbInfo(),
      dataset: { restaurants: rCnt, dishes: dCnt },
    });
  });

  app.get('/api/meta', (_req, res) => {
    const cities = Object.keys(CITY_COORDS);
    const cuisines = db.prepare('SELECT DISTINCT cuisine FROM restaurants ORDER BY cuisine').all().map((r) => r.cuisine);
    const categories = db.prepare('SELECT DISTINCT category FROM dishes ORDER BY category').all().map((d) => d.category);
    res.json({ cities, cuisines, categories, allergens: ['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'] });
  });

  // =========================================================
  // AUTH & PROFILE (M1)
  // =========================================================
  app.post('/api/auth/signup', (req, res, next) => {
    try {
      const result = signupUser(req.body || {}, db);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', (req, res, next) => {
    try {
      const result = loginUser(req.body || {}, db);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/logout', (req, res, next) => {
    try {
      const token = extractBearerToken(req);
      logoutToken(token, db);
      res.json({ ok: true, message: 'Logged out successfully.' });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/profile', requireAuth, (req, res, next) => {
    try {
      res.json(getProfile(req.user.id, db));
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/profile', requireAuth, (req, res, next) => {
    try {
      res.json(updateProfile(req.user.id, req.body || {}, db));
    } catch (err) {
      next(err);
    }
  });

  // =========================================================
  // REQUIRED EVALUATION TOKEN API (Exact spec!)
  // POST /api/eval/token -> { "token": "..." }
  // =========================================================
  app.post('/api/eval/token', (req, res, next) => {
    try {
      const { token } = createEvalUserToken(req.body || {}, db);
      res.status(201).json({ token });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/eval/intents', (_req, res, next) => {
    try {
      const intentsPath = path.join(DATASET_DIR, 'intents.json');
      const intents = fs.existsSync(intentsPath) ? JSON.parse(fs.readFileSync(intentsPath, 'utf8')) : [];
      res.json({ total: intents.length, intents });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================
  // RESTAURANTS & MENUS (M2)
  // =========================================================
  app.get('/api/restaurants', optionalAuth, (req, res, next) => {
    try {
      const filters = {
        city: req.query.city,
        cuisine: req.query.cuisine,
        query: req.query.q || req.query.query,
        dish_query: req.query.dish_query,
        diet: req.query.diet,
        budget: req.query.budget,
        min_rating: req.query.min_rating,
        max_eta: req.query.max_eta,
        price_band: req.query.price_band,
        spice_preference: req.query.spice_preference,
        veg_only: req.query.veg_only,
        jain_only: req.query.jain_only,
        open_only: req.query.open_only,
        allergens: req.query.allergens ? String(req.query.allergens).split(',') : [],
        limit: req.query.limit,
      };
      res.json(searchRestaurants(filters, req.user || null, db));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/restaurants/:id', optionalAuth, (req, res, next) => {
    try {
      res.json(getRestaurantById(req.params.id, req.user || null, db));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/restaurants/:id/menu', optionalAuth, (req, res, next) => {
    try {
      const filters = {
        category: req.query.category,
        diet: req.query.diet,
        max_price: req.query.max_price,
        min_spice: req.query.min_spice,
        max_spice: req.query.max_spice,
        allergens: req.query.allergens ? String(req.query.allergens).split(',') : [],
        include_unsafe: req.query.include_unsafe,
      };
      res.json(getMenu(req.params.id, filters, req.user || null, db));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/dishes/:id', optionalAuth, (req, res, next) => {
    try {
      res.json(getDishById(req.params.id, req.user || null, db));
    } catch (err) {
      next(err);
    }
  });

  // =========================================================
  // CART (Protected, per-user isolated)
  // =========================================================
  app.get('/api/cart', requireAuth, (req, res, next) => {
    try {
      res.json(getCart(req.user.id, db));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/cart/items', requireAuth, (req, res, next) => {
    try {
      const { dish_id, quantity = 1, replace_cart_if_different_restaurant = false, enforce_budget = false } = req.body || {};
      res.status(201).json(
        addToCart(
          req.user.id,
          dish_id,
          quantity,
          {
            replaceCartIfDifferentRestaurant: Boolean(replace_cart_if_different_restaurant),
            enforceBudget: Boolean(enforce_budget),
          },
          db
        )
      );
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/cart/items/:id', requireAuth, (req, res, next) => {
    try {
      const { quantity } = req.body || {};
      res.json(updateCartItem(req.user.id, req.params.id, quantity, db));
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/cart/items/:id', requireAuth, (req, res, next) => {
    try {
      res.json(removeCartItem(req.user.id, req.params.id, db));
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/cart', requireAuth, (req, res, next) => {
    try {
      res.json(clearCart(req.user.id, db));
    } catch (err) {
      next(err);
    }
  });

  // =========================================================
  // ORDERS & LIVE TRACKING (SSE)
  // =========================================================
  app.post('/api/orders/preview', requireAuth, (req, res, next) => {
    try {
      const { enforce_budget = false } = req.body || {};
      res.json(previewOrder(req.user.id, { enforceBudget: Boolean(enforce_budget) }, db));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/orders', requireAuth, (req, res, next) => {
    try {
      const { confirmation_id, high_value_confirmed = false } = req.body || {};
      res.status(201).json(
        placeOrder(req.user.id, confirmation_id, { highValueConfirmed: Boolean(high_value_confirmed) }, db)
      );
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders', requireAuth, (req, res, next) => {
    try {
      res.json({ orders: listOrders(req.user.id, db) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders/:id', requireAuth, (req, res, next) => {
    try {
      res.json(trackOrder(req.user.id, req.params.id, db));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/orders/:id/cancel', requireAuth, (req, res, next) => {
    try {
      res.json(cancelOrder(req.user.id, req.params.id, req.body?.reason, db));
    } catch (err) {
      next(err);
    }
  });

  // Real-time SSE tracking stream for an order
  app.get('/api/orders/:id/stream', requireAuth, (req, res, next) => {
    try {
      const initial = trackOrder(req.user.id, req.params.id, db);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const send = (event, data) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      send('order', initial);

      const onUpdate = (payload) => {
        if (payload.user_id !== req.user.id) return;
        try {
          send('order', trackOrder(req.user.id, req.params.id, db));
        } catch {
          // ignore
        }
      };

      const channel = `order:${req.params.id}`;
      orderEvents.on(channel, onUpdate);

      req.on('close', () => {
        orderEvents.off(channel, onUpdate);
      });
    } catch (err) {
      next(err);
    }
  });

  // Dev/demo helper to manually tick simulator during walkthroughs
  app.post('/api/orders/simulator/tick', requireAuth, (_req, res) => {
    const updates = advanceOrderStatuses(db);
    res.json({ ok: true, updated: updates.length, updates });
  });

  // =========================================================
  // PREFERENCE MEMORY (G2)
  // =========================================================
  app.get('/api/preferences', requireAuth, (req, res, next) => {
    try {
      res.json(getUserPreferences(req.user.id, db));
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/preferences', requireAuth, (req, res, next) => {
    try {
      res.json(updateUserPreferences(req.user.id, req.body || {}, db));
    } catch (err) {
      next(err);
    }
  });

  // =========================================================
  // GENIE AI CHAT & STREAMING (M4 + G1)
  // =========================================================
  app.get('/api/genie/conversations', requireAuth, (req, res, next) => {
    try {
      res.json({ conversations: listConversations(req.user.id, db) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/genie/conversations/:id', requireAuth, (req, res, next) => {
    try {
      const conv = getConversationMessages(req.user.id, req.params.id, db);
      if (!conv) return res.status(404).json({ error: 'Conversation not found.', code: 'NOT_FOUND' });
      res.json(conv);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/genie/chat', requireAuth, async (req, res, next) => {
    try {
      const { message, conversation_id } = req.body || {};
      const result = await runGenieChat({
        userId: req.user.id,
        userToken: req.accessToken,
        message,
        conversationId: conversation_id || null,
        useRemoteMcp: true,
        db,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // SSE streaming endpoint (supports both GET with query params and POST)
  const handleStream = async (req, res) => {
    const message = req.method === 'GET' ? req.query.message : req.body?.message;
    const conversationId =
      req.method === 'GET' ? req.query.conversation_id : req.body?.conversation_id;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const emit = (payload) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      await runGenieChat({
        userId: req.user.id,
        userToken: req.accessToken,
        message: String(message || ''),
        conversationId: conversationId ? String(conversationId) : null,
        emit,
        useRemoteMcp: true,
        db,
      });
    } catch (err) {
      emit({ type: 'error', error: err.message || 'Streaming error.' });
    } finally {
      res.end();
    }
  };

  app.get('/api/genie/stream', requireAuth, handleStream);
  app.post('/api/genie/stream', requireAuth, handleStream);

  app.use(errorHandler);
  return app;
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/backend/src/server.js');
if (isMain) {
  const app = createApiApp({ startSimulator: true });
  app.listen(config.apiPort, () => {
    console.log(`[Twiggy API] Commerce API running at http://localhost:${config.apiPort}`);
    console.log(`[Twiggy API] Database: ${getDbInfo().path}`);
    console.log(`[Twiggy API] AI Engine: ${getActiveAiEngine()}`);
  });
}
