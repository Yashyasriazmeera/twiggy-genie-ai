'use client';

import React from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { CartPanel } from '@/components/CartPanel';
import { useApp } from '@/components/AppProvider';

export default function CartPage() {
  const { cart, clearCart } = useApp();

  return (
    <AppShell>
      <div className="max-w-2xl mx-auto p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">Your Cart</h1>
            <p className="text-sm text-stone-500 mt-0.5">Review items, safety checks, and generate your order confirmation.</p>
          </div>
          {cart && cart.items.length > 0 && (
            <button
              onClick={clearCart}
              className="text-xs font-semibold text-red-600 hover:underline"
            >
              Clear Cart
            </button>
          )}
        </div>

        <CartPanel />

        <div className="text-center pt-2">
          <Link href="/restaurants" className="text-xs font-semibold text-orange-600 hover:underline">
            ← Continue browsing restaurants
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
