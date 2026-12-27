'use client';

import React, { useEffect, useState, use } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Clock, FastForward, XCircle } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/components/AppProvider';
import { apiFetch, API_URL, getStoredToken, OrderRecord } from '@/lib/api';

const LIFECYCLE = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export default function OrderTrackingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user, showToast } = useApp();
  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    apiFetch<OrderRecord>(`/api/orders/${id}`)
      .then(setOrder)
      .catch((err) => showToast(err.message, 'error'));

    // Connect real-time SSE stream for live order status updates
    const token = getStoredToken();
    if (!token) return;
    const es = new EventSource(`${API_URL}/api/orders/${id}/stream?token=${encodeURIComponent(token)}`);
    es.addEventListener('order', (event: MessageEvent) => {
      try {
        setOrder(JSON.parse(event.data));
      } catch {
        // ignore
      }
    });
    return () => es.close();
  }, [id, user, showToast]);

  const handleCancel = async () => {
    if (!window.confirm('Are you sure you want to cancel this order?')) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ order: OrderRecord; message: string }>(`/api/orders/${id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled from tracking page.' }),
      });
      setOrder(res.order);
      showToast(res.message, 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAdvanceDemo = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/orders/simulator/tick', { method: 'POST' });
      const updated = await apiFetch<OrderRecord>(`/api/orders/${id}`);
      setOrder(updated);
      showToast(`Order status: ${updated.status}`, 'info');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const activeIdx = order ? LIFECYCLE.indexOf(order.status) : -1;

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto p-6 space-y-6">
        <Link href="/orders" className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-orange-600">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to My Orders
        </Link>

        {!order ? (
          <div className="bg-white border border-[#e7e0d6] rounded-2xl p-8 text-center text-stone-500">
            Loading live order tracking...
          </div>
        ) : (
          <>
            <div className="bg-white border border-[#e7e0d6] rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="font-mono text-xs text-stone-400">{order.order_id}</span>
                  <h1 className="text-2xl font-bold mt-0.5">{order.restaurant?.name}</h1>
                  <p className="text-xs text-stone-500 mt-1">Delivering to: {order.delivery_address}</p>
                </div>
                <div className="text-right">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase px-3 py-1 rounded-full bg-orange-100 text-orange-800">
                    <Clock className="w-3.5 h-3.5" /> {order.status.replace(/_/g, ' ')}
                  </div>
                  <div className="text-xs text-stone-500 mt-1.5">ETA: {order.eta_minutes} mins ({order.distance_km} km)</div>
                </div>
              </div>

              {/* Status Timeline */}
              {order.status === 'CANCELLED' ? (
                <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm font-semibold">
                  <XCircle className="w-5 h-5" /> This order has been cancelled.
                </div>
              ) : (
                <div className="grid grid-cols-5 gap-2 pt-3">
                  {LIFECYCLE.map((step, i) => {
                    const done = activeIdx >= i;
                    return (
                      <div key={step} className="text-center space-y-1.5">
                        <div className={`h-2 rounded-full transition-all ${done ? 'bg-orange-600' : 'bg-stone-200'}`} />
                        <div className={`text-[10px] font-bold uppercase ${done ? 'text-orange-700' : 'text-stone-400'}`}>
                          {step.replace(/_/g, ' ')}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-wrap gap-2 pt-3 border-t border-[#f0eae0]">
                {order.can_cancel && (
                  <button
                    onClick={handleCancel}
                    disabled={busy}
                    className="px-4 py-2 rounded-xl border border-red-300 text-red-700 hover:bg-red-50 text-xs font-semibold disabled:opacity-50"
                  >
                    Cancel Order
                  </button>
                )}
                {order.status !== 'DELIVERED' && order.status !== 'CANCELLED' && (
                  <button
                    onClick={handleAdvanceDemo}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-orange-600 text-white text-xs font-semibold transition disabled:opacity-50"
                  >
                    <FastForward className="w-3.5 h-3.5" /> Advance Simulator Step
                  </button>
                )}
              </div>
            </div>

            {/* Items & History */}
            <div className="grid md:grid-cols-2 gap-4">
              <div className="bg-white border border-[#e7e0d6] rounded-2xl p-5 space-y-3">
                <h2 className="font-bold text-sm">Order Summary</h2>
                <div className="space-y-2 text-xs">
                  {order.items.map((item) => (
                    <div key={item.dish_id} className="flex justify-between">
                      <span>{item.quantity}× {item.dish_name}</span>
                      <span className="font-semibold">₹{item.line_total}</span>
                    </div>
                  ))}
                  <div className="border-t border-[#f0eae0] pt-2 flex justify-between text-stone-500">
                    <span>Subtotal</span><span>₹{order.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-stone-500">
                    <span>Delivery Fee</span><span>₹{order.delivery_fee}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm pt-1">
                    <span>Total</span><span>₹{order.total_amount}</span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-[#e7e0d6] rounded-2xl p-5 space-y-3">
                <h2 className="font-bold text-sm">Live Event History</h2>
                <div className="space-y-2.5">
                  {(order.timeline || []).map((ev, i) => (
                    <div key={i} className="flex items-start gap-2.5 text-xs">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                      <div>
                        <div className="font-semibold">{ev.status.replace(/_/g, ' ')}</div>
                        <div className="text-stone-500">{ev.note}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
