'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ShoppingBag,
  Minus,
  Plus,
  Trash2,
  Clock,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import { useApp } from './AppProvider';
import { apiFetch, OrderPreview } from '@/lib/api';

export function CartPanel({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const { user, cart, updateCartQty, removeCartItem, refreshCart, showToast } = useApp();
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [highValueStepOne, setHighValueStepOne] = useState(false);
  const [busy, setBusy] = useState(false);

  const handlePreview = async () => {
    setBusy(true);
    try {
      const data = await apiFetch<OrderPreview>('/api/orders/preview', { method: 'POST' });
      setPreview(data);
      setHighValueStepOne(false);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!preview) return;
    if (preview.requires_high_value_confirmation && !highValueStepOne) {
      setHighValueStepOne(true);
      return;
    }
    setBusy(true);
    try {
      const order = await apiFetch<{ order_id: string }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          confirmation_id: preview.confirmation_id,
          high_value_confirmed: Boolean(preview.requires_high_value_confirmation && highValueStepOne),
        }),
      });
      setPreview(null);
      setHighValueStepOne(false);
      await refreshCart();
      showToast(`Order ${order.order_id} placed!`, 'success');
      router.push(`/orders/${order.order_id}`);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <div className="bg-white border border-[#e7e0d6] rounded-2xl p-6 text-center">
        <ShoppingBag className="w-8 h-8 mx-auto text-stone-400 mb-2" />
        <p className="text-sm text-stone-600">Sign in to manage your cart and place orders.</p>
      </div>
    );
  }

  return (
    <div className={`bg-white border border-[#e7e0d6] rounded-2xl flex flex-col ${compact ? 'h-full' : ''}`}>
      <div className="px-4 py-3.5 border-b border-[#e7e0d6] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-orange-600" />
          <h3 className="font-semibold text-sm">Live Cart</h3>
        </div>
        {(cart?.item_count || 0) > 0 && (
          <span className="text-xs font-semibold bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">
            {cart?.item_count} item{cart?.item_count === 1 ? '' : 's'}
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 scrollbar-thin">
        {!cart || cart.items.length === 0 ? (
          <div className="text-center py-8 text-stone-400">
            <ShoppingBag className="w-10 h-10 mx-auto mb-2 opacity-40" />
            <p className="text-sm">Your cart is empty.</p>
            <p className="text-xs mt-1">Ask Genie to add a safe meal!</p>
          </div>
        ) : (
          <>
            {cart.restaurant && (
              <div className="bg-[#fdfaf5] border border-[#e7e0d6] rounded-xl p-3">
                <div className="font-semibold text-sm">{cart.restaurant.name}</div>
                <div className="flex items-center gap-2 text-xs text-stone-500 mt-0.5">
                  <span>{cart.restaurant.cuisine}</span>
                  <span>•</span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3" /> {cart.eta_minutes} min ETA
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              {cart.items.map((item) => (
                <div key={item.id} className="border border-[#e7e0d6] rounded-xl p-3">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{item.name}</div>
                      <div className="flex items-center gap-1.5 mt-1">
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                            item.veg_type === 'veg'
                              ? 'bg-emerald-100 text-emerald-700'
                              : item.veg_type === 'egg'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {item.veg_type}
                        </span>
                        {item.jain_friendly && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-lime-100 text-lime-800">
                            Jain
                          </span>
                        )}
                        <span className="text-[11px] text-stone-500">₹{item.unit_price}</span>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setPreview(null);
                        removeCartItem(item.id);
                      }}
                      className="text-stone-400 hover:text-red-600 p-1"
                      title="Remove item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between mt-2.5">
                    <div className="inline-flex items-center border border-stone-200 rounded-lg overflow-hidden">
                      <button
                        onClick={() => {
                          setPreview(null);
                          updateCartQty(item.id, item.quantity - 1);
                        }}
                        className="p-1.5 hover:bg-stone-100"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="px-2.5 text-xs font-semibold">{item.quantity}</span>
                      <button
                        onClick={() => {
                          setPreview(null);
                          updateCartQty(item.id, item.quantity + 1);
                        }}
                        className="p-1.5 hover:bg-stone-100"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                    <span className="text-sm font-semibold">₹{item.line_total}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Safety Guardrail Badges */}
            <div className="rounded-xl bg-[#fdfaf5] border border-[#e7e0d6] p-3 space-y-1.5 text-xs">
              <div className="flex items-center gap-1.5 text-emerald-700 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                Diet ({cart.dietary_validation.user_diet}):{' '}
                {cart.dietary_validation.passed ? 'Safe' : 'Issue'}
              </div>
              <div className="flex items-center gap-1.5 text-emerald-700 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Allergens ({cart.allergen_validation.blocked_allergens.join(', ') || 'none'}):{' '}
                {cart.allergen_validation.passed ? 'Cleared' : 'Blocked'}
              </div>
              {cart.budget_validation.requires_high_value_confirmation && (
                <div className="flex items-start gap-1.5 text-amber-800 font-medium bg-amber-50 p-2 rounded-lg mt-1">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  Order exceeds ₹2,000 — requires double confirmation.
                </div>
              )}
              {!cart.budget_validation.within_budget && !cart.budget_validation.requires_high_value_confirmation && (
                <div className="flex items-start gap-1.5 text-orange-800 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  Above your ₹{cart.budget_validation.user_budget} default budget.
                </div>
              )}
            </div>

            {/* Preview Box */}
            {preview && (
              <div className="rounded-xl border-2 border-orange-500 bg-orange-50 p-3 space-y-2 text-xs">
                <div className="font-bold text-orange-900">Ready to Confirm Order</div>
                <div className="text-orange-800">
                  Confirmation ID: <code className="font-mono font-semibold">{preview.confirmation_id}</code>
                </div>
                <div className="text-orange-800">
                  ETA: {preview.eta_minutes} min • Total: <strong>₹{preview.total_amount}</strong>
                </div>
                {preview.requires_high_value_confirmation && (
                  <div className="text-red-700 font-semibold">
                    {highValueStepOne
                      ? 'Step 2/2: Click again to explicitly confirm order above ₹2,000.'
                      : 'Step 1/2: High-value order (>₹2,000). Extra confirmation required.'}
                  </div>
                )}
                <button
                  onClick={handlePlaceOrder}
                  disabled={busy}
                  className="w-full py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-semibold transition disabled:opacity-50"
                >
                  {busy
                    ? 'Placing...'
                    : preview.requires_high_value_confirmation && !highValueStepOne
                      ? 'Yes, Proceed to Final Confirmation'
                      : `Confirm & Place Order (₹${preview.total_amount})`}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {cart && cart.items.length > 0 && (
        <div className="p-4 border-t border-[#e7e0d6] space-y-2 bg-[#fdfaf5] rounded-b-2xl">
          <div className="flex justify-between text-xs text-stone-600">
            <span>Subtotal</span>
            <span>₹{cart.subtotal}</span>
          </div>
          <div className="flex justify-between text-xs text-stone-600">
            <span>Delivery ({cart.distance_km} km)</span>
            <span>₹{cart.delivery_fee}</span>
          </div>
          <div className="flex justify-between text-sm font-bold pt-1 border-t border-[#e7e0d6]">
            <span>Total</span>
            <span>₹{cart.total_amount}</span>
          </div>
          {!preview && (
            <button
              onClick={handlePreview}
              disabled={busy}
              className="w-full mt-2 flex items-center justify-center gap-1.5 bg-stone-900 hover:bg-orange-600 text-white text-sm font-semibold py-2.5 rounded-xl transition disabled:opacity-50"
            >
              Preview Order <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
