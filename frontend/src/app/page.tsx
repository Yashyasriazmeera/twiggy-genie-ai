'use client';

import Link from 'next/link';
import {
  Sparkles,
  ShieldCheck,
  Terminal,
  Zap,
  ArrowRight,
  CheckCircle2,
  UtensilsCrossed,
  Clock,
} from 'lucide-react';
import { useApp } from '@/components/AppProvider';

export default function LandingPage() {
  const { user } = useApp();

  return (
    <div className="min-h-screen bg-[#fdfaf5] text-[#1c1917]">
      {/* Header */}
      <header className="max-w-6xl mx-auto px-6 py-5 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-orange-500 to-orange-600 flex items-center justify-center shadow-sm">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-bold text-xl tracking-tight leading-none">Twiggy Genie</div>
            <div className="text-[11px] text-stone-500 mt-0.5">Powered by Remote MCP</div>
          </div>
        </Link>
        <div className="flex items-center gap-3">
          <Link href="/restaurants" className="hidden sm:inline-block text-sm font-medium text-stone-700 hover:text-orange-600 transition">
            Explore Menu
          </Link>
          {user ? (
            <Link
              href="/genie"
              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-semibold transition shadow-sm"
            >
              Open Genie Chat
            </Link>
          ) : (
            <>
              <Link href="/login" className="text-sm font-medium text-stone-700 hover:text-orange-600 px-3 py-2">
                Sign In
              </Link>
              <Link
                href="/signup"
                className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-orange-600 text-white text-sm font-semibold transition"
              >
                Get Started
              </Link>
            </>
          )}
        </div>
      </header>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-6 pt-12 pb-16 grid lg:grid-cols-2 gap-12 items-center">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-orange-100 text-orange-800 text-xs font-semibold mb-6">
            <Zap className="w-3.5 h-3.5" /> 120 Restaurants • 3,000 Dishes • 8 Live MCP Tools
          </div>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.08]">
            Your cravings.
            <br />
            <span className="text-orange-600">Your AI.</span> Your order.
          </h1>
          <p className="text-stone-600 text-lg mt-5 leading-relaxed max-w-xl">
            Order delicious food in natural language (English or Hinglish) through Twiggy Genie
            or connect Claude Desktop, Cursor, and MCP Inspector straight to our authenticated remote MCP server.
          </p>
          <div className="flex flex-wrap gap-3 mt-8">
            <Link
              href={user ? '/genie' : '/signup'}
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-base shadow-md transition"
            >
              Start Ordering with Genie <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/restaurants"
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-white border border-[#e7e0d6] hover:border-orange-300 text-stone-800 font-semibold text-base transition"
            >
              Browse 120 Restaurants
            </Link>
          </div>
          <div className="mt-6 text-xs text-stone-500">
            Demo login available: <code className="bg-stone-200/70 px-1.5 py-0.5 rounded">demo@twiggy.ai</code> / <code className="bg-stone-200/70 px-1.5 py-0.5 rounded">DemoPass@123</code>
          </div>
        </div>

        {/* Live Chat Preview Card */}
        <div className="bg-white border border-[#e7e0d6] rounded-3xl p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between border-b border-[#e7e0d6] pb-3">
            <div className="flex items-center gap-2">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              <span className="text-sm font-semibold">Genie Live Tool Trace</span>
            </div>
            <span className="text-[11px] font-mono bg-stone-100 text-stone-600 px-2 py-0.5 rounded">/mcp</span>
          </div>

          <div className="flex justify-end">
            <div className="bg-stone-900 text-white text-sm rounded-2xl rounded-tr-sm px-4 py-2.5 max-w-[85%]">
              Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian.
            </div>
          </div>

          <div className="space-y-1.5 text-xs bg-[#fdfaf5] border border-[#e7e0d6] rounded-xl p-3 font-mono">
            <div className="flex items-center gap-2 text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" /> search_restaurants → 6 safe matches (veg, no peanut)
            </div>
            <div className="flex items-center gap-2 text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" /> add_to_cart → Guardrails passed
            </div>
            <div className="flex items-center gap-2 text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" /> preview_order → CNF-9F3A... • ETA 24 min
            </div>
          </div>

          <div className="bg-orange-50 border border-orange-200 rounded-2xl rounded-tl-sm p-4 text-sm space-y-1.5">
            <div className="font-semibold text-orange-950">Order Preview Ready</div>
            <div className="text-stone-700 text-xs">1× Spicy Veg Meal + Delivery • Total <strong>₹271</strong> • ETA <strong>24 mins</strong></div>
            <div className="text-orange-700 font-semibold text-xs pt-1">Would you like me to place this order?</div>
          </div>
        </div>
      </section>

      {/* Feature Cards */}
      <section className="max-w-6xl mx-auto px-6 pb-20 grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {[
          {
            icon: ShieldCheck,
            title: 'Code-Level Guardrails',
            desc: 'Allergens, veg/Jain/egg safety, ₹2,000 double confirmation, and prompt-injection defense enforced inside backend code.',
          },
          {
            icon: Terminal,
            title: 'Remote MCP Server',
            desc: 'Official MCP SDK Streamable HTTP endpoint at /mcp with bearer auth and all 8 typed commerce tools.',
          },
          {
            icon: UtensilsCrossed,
            title: 'Official Dataset',
            desc: 'All 120 restaurants and 3,000 dishes across 6 cities seeded with preserved IDs (R001–R120, D0001–D3000).',
          },
          {
            icon: Clock,
            title: 'Real ETA & Tracking',
            desc: 'Haversine distance travel time + prep minutes, automated order status simulator, and live SSE timeline.',
          },
        ].map(({ icon: Icon, title, desc }) => (
          <div key={title} className="bg-white border border-[#e7e0d6] rounded-2xl p-5 hover:border-orange-300 transition">
            <div className="w-10 h-10 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center mb-4">
              <Icon className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-base mb-1.5">{title}</h3>
            <p className="text-sm text-stone-600 leading-relaxed">{desc}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
