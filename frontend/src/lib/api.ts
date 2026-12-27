export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
export const MCP_URL =
  process.env.NEXT_PUBLIC_MCP_URL || 'http://localhost:4001/mcp';

const TOKEN_KEY = 'twiggy_genie_token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export interface UserProfile {
  id: string;
  email: string;
  role: string;
  full_name: string;
  delivery_address: string;
  city: string;
  diet_preference: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  default_budget: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  category: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  is_available: boolean;
  eta_minutes?: number;
  delivery_fee?: number;
  safe_for_user?: boolean;
  safety_warnings?: string[];
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  description_flagged_untrusted?: boolean;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km?: number;
  delivery_fee?: number;
  eta_minutes?: number;
  min_price?: number;
  max_price?: number;
  matching_dish_count?: number;
  available_dishes?: Dish[];
}

export interface CartItem {
  id: string;
  dish_id: string;
  name: string;
  category: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
  prep_minutes: number;
  is_available: boolean;
}

export interface Cart {
  cart_id: string;
  version: number;
  restaurant: Restaurant | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  distance_km: number;
  eta_minutes: number;
  dietary_validation: { passed: boolean; user_diet: string; issues: string[] };
  allergen_validation: { passed: boolean; blocked_allergens: string[]; issues: string[] };
  availability_validation: { passed: boolean; issues: string[] };
  budget_validation: {
    user_budget: number;
    within_budget: boolean;
    requires_high_value_confirmation: boolean;
    high_value_threshold: number;
    message: string | null;
  };
}

export interface ToolTraceEntry {
  tool_name: string;
  input_summary?: Record<string, unknown>;
  status: 'running' | 'success' | 'error';
  duration_ms?: number;
  result_summary?: string;
  error?: string;
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  expires_in_seconds: number;
  total_amount: number;
  eta_minutes: number;
  requires_high_value_confirmation: boolean;
  cart_summary: {
    restaurant: Restaurant;
    items: CartItem[];
    subtotal: number;
    delivery_fee: number;
    total_amount: number;
    eta_minutes: number;
  };
  applied_checks: {
    dietary: { passed: boolean; user_diet: string };
    allergens: { passed: boolean; blocked_allergens: string[] };
    budget: { within_budget: boolean; user_budget: number };
  };
}

export interface OrderRecord {
  order_id: string;
  status: string;
  restaurant?: { id: string; name: string; cuisine: string; city: string };
  restaurant_name?: string;
  restaurant_cuisine?: string;
  items: Array<{ dish_id: string; dish_name: string; quantity: number; unit_price: number; line_total: number }>;
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  eta_minutes: number;
  distance_km: number;
  delivery_address: string;
  can_cancel: boolean;
  timeline?: Array<{ status: string; note: string; created_at: string }>;
  created_at: string;
  updated_at: string;
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    (err as any).status = res.status;
    (err as any).code = data.code;
    throw err;
  }
  return data as T;
}

export async function streamGenieChat(
  message: string,
  conversationId: string | null,
  onEvent: (event: any) => void
) {
  const token = getStoredToken();
  const res = await fetch(`${API_URL}/api/genie/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message, conversation_id: conversationId }),
  });

  if (!res.ok || !res.body) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `Stream failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() || '';
    for (const chunk of lines) {
      const dataLine = chunk
        .split('\n')
        .find((l) => l.startsWith('data:'));
      if (!dataLine) continue;
      const jsonStr = dataLine.slice(5).trim();
      if (!jsonStr) continue;
      try {
        onEvent(JSON.parse(jsonStr));
      } catch {
        // ignore malformed chunk
      }
    }
  }
}
