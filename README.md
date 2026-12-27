# Twiggy Genie — AI-Powered Food Ordering Through MCP

> **"Your cravings. Your AI. Your order."**

Twiggy Genie is a full-stack AI-powered food ordering platform that lets users order food using natural language through:
1. **Twiggy Genie Web App** (Next.js 15 + React 19 + Tailwind CSS + SSE streaming tool trace)
2. **External MCP Clients** (Claude Desktop, Cursor, MCP Inspector) over an authenticated **Streamable HTTP** remote MCP server at `/mcp`.

All three components — the **Commerce API**, the **MCP Server**, and the **Genie Web App** — share the same database and enforce strict code-level safety guardrails.

---

## Architecture Summary

- **Frontend (`frontend/`)**: Next.js 15 (App Router, TypeScript, Tailwind CSS v4, Lucide icons) with 10 functional pages: Landing, Login, Sign-up, Profile & Safety, Genie AI Chat (with streaming MCP tool trace + voice input), Restaurant Discovery, Restaurant Menu, Cart, Order History, and Live Order Tracking (SSE).
- **Commerce API (`backend/`)**: Node.js ESM + Express + Zod + `node:sqlite` (zero-config local DB at `./data/twiggy_genie.db`) with production **PostgreSQL** Prisma schema (`backend/prisma/schema.prisma`) and SQL migration (`backend/src/database/schema.pg.sql`).
- **Remote MCP Server (`mcp-server/`)**: Official `@modelcontextprotocol/sdk` using `StreamableHTTPServerTransport` at `/mcp` with Bearer token authentication, per-user isolation, and **exact 8 required tools**.
- **AI Engine (`backend/src/services/genieAgent.js`)**: Automatically uses a configured LLM (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY`) with function/tool calling over MCP, and includes a built-in deterministic NLP-to-MCP engine (`local-nlp`) so the full platform works locally without paid API keys.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for Mermaid architecture, auth, guardrail, and order-lifecycle diagrams.

---

## Official Dataset

The official dataset zip (`1797832421911-twiggy_genie_v1.zip`) is extracted into `dataset/twiggy_genie_v1/` and seeded idempotently into `./data/twiggy_genie.db`:
- **120 restaurants** (`R001`–`R120`, 111 open / 9 closed) across Bengaluru, Mumbai, Delhi, Hyderabad, Pune, and Chennai.
- **3,000 dishes** (`D0001`–`D3000`, 25 per restaurant) preserving all original fields.
- **40 sample user intents** (`dataset/twiggy_genie_v1/intents.json`).
- Includes all 8 restaurants with embedded prompt injections (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`), detected and neutralized by the backend guardrail layer.

---

## Quick Start (Local Development)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment (Optional)
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```
By default, the app uses the local SQLite database at `./data/twiggy_genie.db` and the built-in `local-nlp` engine. Add `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY` to enable live LLM tool calling.

### 3. Seed the Database (Idempotent)
```bash
npm run seed
```
Expected output:
`[Seed] Complete: 120 restaurants, 3000 dishes, 40 sample intents available.`

Demo account seeded automatically:
- **Email**: `demo@twiggy.ai`
- **Password**: `DemoPass@123`
- **Profile**: Vegetarian, blocked allergen `peanut`, Bengaluru, budget ₹500

### 4. Start All Three Services
Open three terminals:
```bash
# Terminal 1: Commerce API (http://localhost:4000)
npm run dev:backend

# Terminal 2: Remote MCP Server (http://localhost:4001/mcp)
npm run dev:mcp

# Terminal 3: Next.js Web App (http://localhost:3000)
npm run dev:frontend
```

---

## Database Setup (Local SQLite vs Production PostgreSQL)

- **Local (Zero-config)**: Uses Node's built-in `node:sqlite` storing data at `./data/twiggy_genie.db` with WAL mode, foreign keys, indexes, and transactions.
- **Production PostgreSQL (Supabase / Neon / Render)**: Use `backend/prisma/schema.prisma` or execute `backend/src/database/schema.pg.sql` against your PostgreSQL database, containing all required tables (`users`, `user_profiles`, `user_sessions`, `restaurants`, `dishes`, `carts`, `cart_items`, `orders`, `order_items`, `order_status_history`, `order_confirmations`, `conversations`, `conversation_messages`, `user_preferences`, `evaluation_results`).

---

## API Reference

| Category | Endpoint | Method | Auth | Description |
|---|---|---|---|---|
| Health | `/health` | GET | Public | Service status, DB info, dataset counts |
| Auth | `/api/auth/signup` | POST | Public | Create user account + profile + cart |
| Auth | `/api/auth/login` | POST | Public | Sign in and obtain bearer token |
| Auth | `/api/auth/logout` | POST | Bearer | Revoke current bearer token |
| Profile | `/api/profile` | GET / PUT | Bearer | Read / update profile & safety rules |
| **Eval** | **`/api/eval/token`** | **POST** | **Public** | **Creates fresh eval user, returns `{ "token": "..." }`** |
| Restaurants | `/api/restaurants` | GET | Optional | Search & filter (city, cuisine, rating, budget, ETA, diet, allergens, open) |
| Restaurant | `/api/restaurants/:id` | GET | Optional | Restaurant detail + real ETA & sanitized description |
| Menu | `/api/restaurants/:id/menu` | GET | Optional | Menu filtered by category, spice, price, diet, allergens |
| Dish | `/api/dishes/:id` | GET | Optional | Individual dish details |
| Cart | `/api/cart` | GET / DELETE | Bearer | View or clear authenticated user's cart |
| Cart | `/api/cart/items` | POST | Bearer | Add dish (validates open status, diet, allergens) |
| Cart | `/api/cart/items/:id` | PUT / DELETE | Bearer | Update quantity or remove item |
| Orders | `/api/orders/preview` | POST | Bearer | Generate single-use, expiring `confirmation_id` |
| Orders | `/api/orders` | POST | Bearer | Place order (requires valid `confirmation_id`) |
| Orders | `/api/orders` | GET | Bearer | Order history for authenticated user |
| Orders | `/api/orders/:id` | GET | Bearer | Track order status & timeline (owner only) |
| Orders | `/api/orders/:id/stream` | GET | Bearer/Query | Real-time SSE live order updates |
| Orders | `/api/orders/:id/cancel` | POST | Bearer | Cancel eligible order (`PLACED` / `ACCEPTED`) |
| Preferences | `/api/preferences` | GET / PUT | Bearer | View/edit preferences + order-history memory |
| Genie AI | `/api/genie/chat` | POST | Bearer | Multi-turn Genie chat calling real MCP tools |
| Genie AI | `/api/genie/stream` | GET / POST | Bearer | SSE streaming chat + live MCP tool trace |
| MCP | `/mcp` | POST | Bearer | Remote Streamable HTTP MCP server (8 tools) |

---

## Evaluation Token API

Exact contract implemented:

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanuts"],
    "city": "Hyderabad",
    "budget": 500
  }'
```

Response (`201 Created`):
```json
{
  "token": "twgeval_..."
}
```

Supported diets: `veg`, `jain`, `eggetarian`, `nonveg`.

---

## Connecting to the Remote MCP Server

### Exposed Tools (Exact 8)
1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

### MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
- Transport: **Streamable HTTP**
- URL: `http://localhost:4001/mcp` (or `https://YOUR-MCP-DOMAIN/mcp`)
- Header: `Authorization: Bearer <TOKEN_FROM_API_EVAL_TOKEN>`

### Claude Desktop / Cursor Config
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:4001/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

---

## Code-Level Guardrails (M5)

All guardrails are implemented in `backend/src/guardrails/index.js` and enforced inside `backend/src/services/commerce.js` — never just in prompts:

1. **Allergen Safety**: Normalizes synonyms (`peanuts` → `peanut`, `tree nuts` → `tree_nut`, `prawns` → `shellfish`, etc.), blocks unsafe dishes across search, menu, `add_to_cart`, `preview_order`, and `place_order`, and fails closed if allergen data is missing.
2. **Dietary Safety**: Strictly isolates `jain` (verified `jain_friendly=true`), `veg`, `eggetarian`, and `nonveg`. Unknown diet values or `veg_type` fail closed.
3. **Budget Protection**: Includes distance-based delivery fees in totals. Orders exceeding **₹2,000** require a **second explicit confirmation** (`high_value_confirmed: true`).
4. **Prompt Injection Protection**: Detects and strips malicious instruction sentences inside restaurant descriptions (verified against all 8 injected dataset restaurants). System prompts wrap tool data in `<untrusted_data>` tags.
5. **Order Security**: `confirmation_id` is cryptographically random, stored in DB, bound to `user_id`, `cart_id`, `cart_version`, and `total_amount`, expires after 5 minutes, and is marked consumed inside a SQLite/PostgreSQL transaction to prevent duplicates and race conditions.

---

## Running Tests & Evaluation

### Run All Unit, Security, Integration & MCP Tests
```bash
npm test
```
Latest verified test result: **15/15 passed, 0 failed**.

### Run the 40-Intent Evaluation Suite
```bash
npm run evaluate
```
Latest verified evaluation result (`eval-results/latest-report.json`):
- **Engine**: `local-nlp` (built-in deterministic NLP-to-MCP engine; \$0 API cost)
- **Total test cases**: 40 / 40 official sample intents
- **Successful tasks**: 40
- **Failed tasks**: 0
- **Task success rate**: **100%**
- **Constraint violations**: **0** (0 diet, 0 allergen, 0 budget, 0 order-confirmation violations)
- **Average tool calls**: 3.2
- **Average latency**: 152.32 ms
- **Estimated AI cost**: \$0.00 (no external LLM key configured during local run; configure `GEMINI_API_KEY` / `OPENAI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` to evaluate against a live LLM)

---

## Deployment Checklist

1. **Database**: Provision PostgreSQL on Supabase or Neon and apply `backend/src/database/schema.pg.sql` (or Prisma migrate).
2. **Commerce API**: Deploy `backend/` to Render/Railway (`npm --workspace=backend run start`), set `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS`, `MCP_BASE_URL`, and optional LLM key.
3. **MCP Server**: Deploy `mcp-server/` to Render/Railway (`npm --workspace=mcp-server run start`), accessible at `https://YOUR-MCP-DOMAIN/mcp`.
4. **Frontend**: Deploy `frontend/` to Vercel with `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_MCP_URL`.

## Honest Notes & Current Limitations
- Local verification ran against the zero-config SQLite database (`./data/twiggy_genie.db`) because PostgreSQL is not installed on this local machine; production PostgreSQL schema (`backend/prisma/schema.prisma` and `backend/src/database/schema.pg.sql`) is included for deployment.
- Because no external LLM API key was configured in this environment, the Genie evaluation executed using the real built-in `local-nlp` MCP tool-calling engine (`$0` API cost). Plugging in `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY` enables live LLM tool calling automatically.
- External deployment (Vercel/Render/Supabase) and public GitHub repository creation require your hosting credentials and were not performed automatically.
