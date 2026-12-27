'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Clock, ArrowRight, RefreshCw } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/components/AppProvider';
import { apiFetch, OrderRecord } from '@/lib/api';

const STATUS_BADGE: Record<string, string> = {
  PLACED: 'bg-blue-100 text-blue-700',
  ACCEPTED: 'bg-indigo-100 text-indigo-700',
  PREPARING: 'bg-amber-100 text-amber-800',
  OUT_FOR_DELIVERY: 'bg-orange-100 text-orange-800',
  DELIVERED: 'bg-emerald-100 text-emerald-700',
  CANCELLED: 'bg-red-100 text-red-700',
};

export default function OrdersPage() {
  const { user, showToast } = useApp();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadOrders = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ orders: OrderRecord[] }>('/api/orders');
      setOrders(res.orders || []);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, [user]);

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">My Orders</h1>
            <p className="text-sm text-stone-500 mt-0.5">Live tracking and complete order history.</p>
          </div>
          {user && (
            <button
              onClick={loadOrders}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-300 bg-white text-xs font-semibold hover:bg-stone-50"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          )}
        </div>

        {!user ? (
          <div className="bg-white border border-[#e7e0d6] rounded-2xl p-8 text-center">
            <p className="text-stone-600 mb-4">Sign in to view your order history.</p>
            <Link href="/login" className="px-5 py-2.5 rounded-xl bg-orange-600 text-white font-semibold text-sm">
              Sign In
            </Link>
          </div>
        ) : loading ? (
          <div className="space-y-3">
            {[1, 2].map((i) => <div key={i} className="h-28 bg-white rounded-2xl border border-[#e7e0d6] animate-pulse" />)}
          </div>
        ) : orders.length === 0 ? (
          <div className="bg-white border border-[#e7e0d6] rounded-2xl p-10 text-center space-y-3">
            <Clock className="w-10 h-10 text-stone-300 mx-auto" />
            <p className="text-stone-600 text-sm">You haven&apos;t placed any orders yet.</p>
            <Link href="/genie" className="inline-block px-5 py-2.5 rounded-xl bg-orange-600 text-white text-sm font-semibold">
              Order with Genie
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((o) => (
              <Link
                key={o.order_id}
                href={`/orders/${o.order_id}`}
                className="block bg-white border border-[#e7e0d6] hover:border-orange-400 rounded-2xl p-5 transition shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-stone-500">{o.order_id}</span>
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${STATUS_BADGE[o.status] || 'bg-stone-100'}`}>
                        {o.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <h3 className="font-bold text-base mt-1">{o.restaurant_name || o.restaurant?.name}</h3>
                    <p className="text-xs text-stone-600 mt-1">
                      {o.items.map((i) => `${i.quantity}× ${i.dish_name}`).join(', ')}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-base">₹{o.total_amount}</div>
                    <div className="text-xs text-stone-500">ETA {o.eta_minutes} min</div>
                    <div className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 mt-2">
                      Track <ArrowRight className="w-3.5 h-3.5" />
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
