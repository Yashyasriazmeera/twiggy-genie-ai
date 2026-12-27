import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');
export const DATASET_DIR = path.join(ROOT_DIR, 'dataset', 'twiggy_genie_v1');
export const DATA_DIR = path.join(ROOT_DIR, 'data');

// Lightweight .env loader (no external dependency required for tests/scripts)
function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadDotEnv();

export const CITY_COORDS = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
};

export function resolveSqlitePath() {
  const url = process.env.DATABASE_URL || '';
  if (url.startsWith('file:')) {
    const rawPath = url.slice(5);
    return path.isAbsolute(rawPath) ? rawPath : path.resolve(ROOT_DIR, rawPath);
  }
  if (process.env.SQLITE_PATH) {
    return path.isAbsolute(process.env.SQLITE_PATH)
      ? process.env.SQLITE_PATH
      : path.resolve(ROOT_DIR, process.env.SQLITE_PATH);
  }
  return path.join(DATA_DIR, 'twiggy_genie.db');
}

export const config = {
  apiPort: Number(process.env.API_PORT || 4000),
  mcpPort: Number(process.env.MCP_PORT || 4001),
  apiBaseUrl: process.env.API_BASE_URL || `http://localhost:${process.env.API_PORT || 4000}`,
  mcpBaseUrl: process.env.MCP_BASE_URL || `http://localhost:${process.env.MCP_PORT || 4001}`,
  databaseUrl: process.env.DATABASE_URL || `file:./data/twiggy_genie.db`,
  jwtSecret: process.env.JWT_SECRET || 'dev-twiggy-genie-secret-change-in-production',
  confirmationTtlSeconds: Number(process.env.CONFIRMATION_TTL_SECONDS || 300),
  sessionTtlDays: Number(process.env.SESSION_TTL_DAYS || 7),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  orderSimulatorIntervalMs: Number(process.env.ORDER_SIMULATOR_INTERVAL_MS || 15000),
  orderSimulatorEnabled: process.env.ORDER_SIMULATOR_ENABLED !== 'false',
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 60000),
  rateLimitMaxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS || 200),
  highValueThreshold: 2000,
  ai: {
    provider: process.env.AI_PROVIDER || 'auto',
    geminiApiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    groqApiKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
    openrouterModel: process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini',
  },
};
