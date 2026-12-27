'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Sparkles,
  Store,
  ShoppingBag,
  Clock,
  Heart,
  User,
  LogOut,
  Plus,
  Menu,
  X,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from './AppProvider';

const NAV_ITEMS = [
  { href: '/genie', label: 'Genie AI Chat', icon: Sparkles },
  { href: '/restaurants', label: 'Discover Restaurants', icon: Store },
  { href: '/cart', label: 'My Cart', icon: ShoppingBag },
  { href: '/orders', label: 'My Orders', icon: Clock },
  { href: '/preferences', label: 'Preferences', icon: Heart },
  { href: '/profile', label: 'Profile & Safety', icon: User },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, cart, logout } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    router.push('/');
  };

  return (
    <div className="min-h-screen flex bg-[#fdfaf5] text-[#1c1917]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-[#e7e0d6] bg-white shrink-0">
        <div className="p-5 border-b border-[#e7e0d6]">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-orange-600 flex items-center justify-center shadow-sm">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="font-bold text-lg leading-tight tracking-tight">Twiggy Genie</div>
              <div className="text-[11px] text-stone-500">AI Food Ordering • MCP</div>
            </div>
          </Link>
        </div>

        <div className="p-4">
          <Link
            href="/genie?new=1"
            className="w-full flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 text-white font-medium text-sm py-2.5 px-4 rounded-xl transition shadow-sm"
          >
            <Plus className="w-4 h-4" /> New Genie Chat
          </Link>
        </div>

        <nav className="flex-1 px-3 space-y-1 overflow-y-auto scrollbar-thin">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname?.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  active
                    ? 'bg-orange-50 text-orange-700 border border-orange-200/70'
                    : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4" />
                  {label}
                </span>
                {href === '/cart' && (cart?.item_count || 0) > 0 && (
                  <span className="bg-orange-600 text-white text-[11px] font-semibold px-2 py-0.5 rounded-full">
                    {cart?.item_count}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#e7e0d6]">
          {user ? (
            <div className="space-y-3">
              <div className="bg-[#fdfaf5] border border-[#e7e0d6] rounded-xl p-3">
                <div className="font-semibold text-sm truncate">{user.full_name}</div>
                <div className="text-xs text-stone-500 truncate">{user.city}</div>
                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    <ShieldCheck className="w-3 h-3" /> {user.diet_preference}
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                    ₹{user.default_budget}
                  </span>
                </div>
                {user.allergens.length > 0 && (
                  <div className="text-[10px] text-red-700 mt-1.5 font-medium">
                    No: {user.allergens.join(', ')}
                  </div>
                )}
              </div>
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 text-xs font-medium text-stone-600 hover:text-red-600 hover:bg-red-50 py-2 rounded-lg transition"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <Link
                href="/login"
                className="block w-full text-center py-2 rounded-xl bg-stone-900 text-white text-sm font-medium hover:bg-stone-800 transition"
              >
                Sign In
              </Link>
              <Link
                href="/signup"
                className="block w-full text-center py-2 rounded-xl border border-stone-300 text-stone-700 text-sm font-medium hover:bg-stone-50 transition"
              >
                Create Account
              </Link>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Header */}
        <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-white border-b border-[#e7e0d6] sticky top-0 z-30">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-orange-600 flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <span className="font-bold text-base">Twiggy Genie</span>
          </Link>
          <div className="flex items-center gap-2">
            <Link href="/cart" className="relative p-2 rounded-lg hover:bg-stone-100">
              <ShoppingBag className="w-5 h-5" />
              {(cart?.item_count || 0) > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {cart?.item_count}
                </span>
              )}
            </Link>
            <button onClick={() => setMobileOpen(!mobileOpen)} className="p-2 rounded-lg hover:bg-stone-100">
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="lg:hidden bg-white border-b border-[#e7e0d6] px-4 py-3 space-y-1 z-20">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-stone-700 hover:bg-orange-50"
              >
                <Icon className="w-4 h-4" /> {label}
              </Link>
            ))}
            {user ? (
              <button
                onClick={handleLogout}
                className="w-full text-left flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-red-600 hover:bg-red-50"
              >
                <LogOut className="w-4 h-4" /> Sign Out
              </button>
            ) : (
              <div className="flex gap-2 pt-2">
                <Link href="/login" onClick={() => setMobileOpen(false)} className="flex-1 text-center py-2 bg-stone-900 text-white rounded-lg text-sm">
                  Login
                </Link>
                <Link href="/signup" onClick={() => setMobileOpen(false)} className="flex-1 text-center py-2 border border-stone-300 rounded-lg text-sm">
                  Sign Up
                </Link>
              </div>
            )}
          </div>
        )}

        <main className="flex-1 min-w-0">{children}</main>
      </div>
    </div>
  );
}
