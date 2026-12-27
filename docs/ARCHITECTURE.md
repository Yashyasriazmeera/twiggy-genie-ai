# Twiggy Genie — Architecture Documentation

## 1. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Clients["Clients"]
        Web["Genie Web App<br/>(Next.js 15 / React 19)"]
        Ext["External AI Clients<br/>(Claude Desktop / Cursor / MCP Inspector)"]
    end

    subgraph Services["Backend Services"]
        API["Twiggy Commerce API<br/>(Express :4000 / REST + SSE)"]
        Agent["Genie AI Agent<br/>(LLM or Local-NLP Tool Caller)"]
        MCP["Twiggy MCP Server<br/>(Streamable HTTP /mcp :4001)"]
        Sim["Order Status Simulator<br/>(EventEmitter + Interval)"]
    end

    subgraph Core["Shared Core Layer"]
        Guard["Code-Level Guardrails<br/>(Allergen, Diet, Budget, Injection, Confirmation)"]
        Comm["Commerce & Auth Services"]
        DB[("Database<br/>SQLite local / PostgreSQL prod")]
    end

    Web -->|"REST + Bearer + SSE"| API
    Ext -->|"Streamable HTTP JSON-RPC + Bearer"| MCP
    API --> Agent
    Agent -->|"POST /mcp (Bearer)"| MCP
    API --> Comm
    MCP --> Comm
    Sim --> DB
    Sim -->|"SSE order events"| API
    Comm --> Guard
    Guard --> DB
```

---

## 2. Authentication & Per-User Isolation Flow

```mermaid
sequenceDiagram
    participant Client
    participant API as Commerce API
    participant Auth as Auth Service
    participant DB as Database
    participant MCP as MCP Server (/mcp)

    Client->>API: POST /api/eval/token { diet, allergens, city, budget }
    API->>Auth: createEvalUserToken()
    Auth->>DB: INSERT users, user_profiles, carts, user_sessions (SHA-256 token hash)
    Auth-->>Client: 201 { "token": "twgeval_..." }

    Client->>MCP: POST /mcp (Authorization: Bearer twgeval_...)
    MCP->>Auth: authenticateToken(token)
    Auth->>DB: Lookup token_hash, check revoked_at & expires_at
    Auth-->>MCP: Authenticated UserProfile
    MCP->>MCP: Create scoped McpServer bound to user.id
    MCP-->>Client: Isolated tool result
```

Every token is stored only as a SHA-256 hash in `user_sessions`. Every cart, confirmation, conversation, preference, and order query checks `user_id = authenticatedUser.id`.

---

## 3. Order Confirmation & Security Flow

```mermaid
sequenceDiagram
    participant User
    participant Genie as Genie AI / MCP Client
    participant MCP as MCP Server
    participant DB as Database (Transaction)

    User->>Genie: "Order spicy veg under ₹300, no peanuts"
    Genie->>MCP: search_restaurants(city, spice, budget, open_only=true)
    MCP-->>Genie: Safe open restaurants & dishes (sanitized descriptions)
    Genie->>MCP: get_menu(restaurant_id)
    MCP-->>Genie: Safe filtered dishes
    Genie->>MCP: add_to_cart(dish_id, quantity)
    MCP-->>Genie: Cart updated (diet, allergen & open-status verified)
    Genie->>MCP: preview_order()
    MCP->>DB: INSERT order_confirmations (TTL=300s, cart_version, total_amount)
    MCP-->>Genie: { confirmation_id, total_amount, eta_minutes, requires_high_value_confirmation }
    Genie-->>User: Displays full cart preview + asks "Would you like me to place this order?"

    alt Total > ₹2,000
        User->>Genie: "Yes"
        Genie-->>User: Second confirmation required (>₹2,000)
        User->>Genie: "Yes, confirm high-value order"
    else Total <= ₹2,000
        User->>Genie: "Yes"
    end

    Genie->>MCP: place_order(confirmation_id, high_value_confirmed)
    MCP->>DB: BEGIN IMMEDIATE -> Verify owner, expiry, single-use, cart_version, total, guardrails
    DB->>DB: INSERT orders, order_items, order_status_history; mark consumed_at; clear cart
    DB-->>MCP: COMMIT
    MCP-->>Genie: { order_id, status: "PLACED", eta_minutes }
```

---

## 4. Order Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PLACED: place_order (valid confirmation_id)
    PLACED --> ACCEPTED: Order Simulator
    ACCEPTED --> PREPARING: Order Simulator
    PREPARING --> OUT_FOR_DELIVERY: Order Simulator
    OUT_FOR_DELIVERY --> DELIVERED: Order Simulator
    PLACED --> CANCELLED: cancel_order (owner only)
    ACCEPTED --> CANCELLED: cancel_order (owner only)
    DELIVERED --> [*]
    CANCELLED --> [*]
```

Cancellation is strictly rejected once an order reaches `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, or `CANCELLED`.

---

## 5. Delivery ETA Calculation

ETA is never fabricated:

```text
distanceKm    = Haversine(restaurant.lat, restaurant.lng, user.lat, user.lng)
travelMinutes = max(4, round(distanceKm * 3 + 2))   // ~20 km/h urban speed + handover
etaMinutes    = max(5, dish.prep_minutes) + travelMinutes
```

Delivery fees scale deterministically by distance:
- `<= 3 km`: ₹25
- `3–6 km`: ₹35
- `6–10 km`: ₹45
- `> 10 km`: ₹60

---

## 6. Guardrail Enforcement Layers

| Guardrail | Module | Enforced At |
|---|---|---|
| Allergen Safety | `checkAllergenSafety` | Search, Menu, `add_to_cart`, `preview_order`, `place_order` |
| Dietary Safety | `checkDietarySafety` | Search, Menu, `add_to_cart`, `preview_order`, `place_order` |
| Budget & >₹2,000 Rule | `checkBudgetSafety` | Search, Cart, `preview_order`, `place_order`, Genie confirmation state |
| Prompt Injection Defense | `detectPromptInjection` / `sanitizeUntrustedText` | All restaurant formatting, Genie agent, `<untrusted_data>` prompt fencing |
| Confirmation & Isolation | `previewOrder` / `placeOrder` | Transactional DB validation, SHA-256 sessions, owner checks |

---

## 7. Evaluation Architecture (M6)

```mermaid
flowchart LR
    Intents["intents.json<br/>(40 official intents)"] --> Eval["scripts/evaluate/run-eval.mjs"]
    Eval -->|"POST /api/eval/token"| Token["Fresh Eval User + Bearer Token"]
    Token -->|"POST /api/genie/chat"| Genie["Genie Agent + Real MCP Tools"]
    Genie --> Check["Verify diet, allergens, budget,<br/>confirmation, injection, clarification"]
    Check --> DB[("evaluation_results table")]
    Check --> JSON["eval-results/latest-report.json"]
```
