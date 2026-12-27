import { config } from '../config/env.js';
import { authenticateToken, AuthError } from '../auth/service.js';
import { CommerceError } from '../services/commerce.js';

export function extractBearerToken(req) {
  const header = req.headers.authorization || req.headers.Authorization;
  if (typeof header === 'string' && header.trim()) {
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (match) return match[1].trim();
    return header.trim();
  }
  // Support query token specifically for EventSource SSE streams (browsers cannot send custom headers on EventSource)
  if (typeof req.query?.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

export function requireAuth(req, res, next) {
  try {
    const token = extractBearerToken(req);
    const user = authenticateToken(token);
    req.user = user;
    req.accessToken = token;
    next();
  } catch (err) {
    const status = err instanceof AuthError ? err.status : 401;
    res.status(status).json({
      error: err.message || 'Authentication required.',
      code: err.code || 'UNAUTHORIZED',
    });
  }
}

export function optionalAuth(req, _res, next) {
  try {
    const token = extractBearerToken(req);
    if (token) {
      req.user = authenticateToken(token);
      req.accessToken = token;
    }
  } catch {
    req.user = null;
  }
  next();
}

// Simple in-memory sliding-window rate limiter per IP
const rateBuckets = new Map();

export function rateLimiter(req, res, next) {
  // Skip health check and localhost automated eval bursts if explicitly configured high
  if (req.path === '/health' || req.path === '/api/health') return next();
  const key = req.ip || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = config.rateLimitWindowMs;
  const max = config.rateLimitMaxRequests;

  let entry = rateBuckets.get(key);
  if (!entry || now - entry.start > windowMs) {
    entry = { start: now, count: 0 };
    rateBuckets.set(key, entry);
  }
  entry.count += 1;

  res.setHeader('X-RateLimit-Limit', String(max));
  res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));

  if (entry.count > max) {
    return res.status(429).json({
      error: 'Too many requests. Please slow down and try again shortly.',
      code: 'RATE_LIMITED',
    });
  }
  next();
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof AuthError || err instanceof CommerceError) {
    return res.status(err.status || 400).json({
      error: err.message,
      code: err.code || 'REQUEST_ERROR',
      ...(err.details ? { details: err.details } : {}),
    });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.', code: 'INVALID_JSON' });
  }
  console.error('[API Error]', err);
  res.status(500).json({
    error: 'Internal server error.',
    code: 'INTERNAL_ERROR',
  });
}
