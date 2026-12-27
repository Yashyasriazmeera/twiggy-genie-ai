'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Save, ShieldCheck, KeyRound, Copy } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/components/AppProvider';
import { apiFetch, getStoredToken, MCP_URL } from '@/lib/api';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
const ALLERGENS = ['peanut', 'dairy', 'gluten', 'soy', 'shellfish', 'egg', 'tree_nut'];

export default function ProfilePage() {
  const { user, refreshProfile, refreshCart, showToast } = useApp();
  const [form, setForm] = useState({
    full_name: '',
    delivery_address: '',
    city: 'Bengaluru',
    diet_preference: 'veg',
    allergens: [] as string[],
    default_budget: 500,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setForm({
        full_name: user.full_name,
        delivery_address: user.delivery_address,
        city: user.city,
        diet_preference: user.diet_preference,
        allergens: user.allergens,
        default_budget: user.default_budget,
      });
    }
  }, [user]);

  const toggleAllergen = (a: string) => {
    setForm((prev) => ({
      ...prev,
      allergens: prev.allergens.includes(a)
        ? prev.allergens.filter((x) => x !== a)
        : [...prev.allergens, a],
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/profile', { method: 'PUT', body: JSON.stringify(form) });
      await refreshProfile();
      await refreshCart();
      showToast('Profile and safety guardrails updated!', 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const copyMcpConfig = () => {
    const token = getStoredToken() || 'YOUR_TOKEN';
    const snippet = JSON.stringify(
      {
        mcpServers: {
          'twiggy-genie': {
            url: MCP_URL,
            headers: { Authorization: `Bearer ${token}` },
          },
        },
      },
      null,
      2
    );
    navigator.clipboard?.writeText(snippet);
    showToast('MCP client config copied to clipboard!', 'success');
  };

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Profile & Safety Guardrails</h1>
          <p className="text-sm text-stone-500 mt-1">
            These restrictions are strictly enforced in backend code for both web and MCP orders.
          </p>
        </div>

        {!user ? (
          <div className="bg-white border border-[#e7e0d6] rounded-2xl p-8 text-center">
            <p className="text-stone-600 mb-4">Please sign in to view and edit your profile.</p>
            <Link href="/login" className="px-5 py-2.5 rounded-xl bg-orange-600 text-white font-semibold text-sm">
              Sign In
            </Link>
          </div>
        ) : (
          <>
            <form onSubmit={handleSave} className="bg-white border border-[#e7e0d6] rounded-2xl p-6 space-y-5">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Full Name</label>
                  <input
                    value={form.full_name}
                    onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">City</label>
                  <select
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm bg-white"
                  >
                    {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Delivery Address</label>
                <input
                  value={form.delivery_address}
                  onChange={(e) => setForm({ ...form, delivery_address: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Diet Preference</label>
                  <select
                    value={form.diet_preference}
                    onChange={(e) => setForm({ ...form, diet_preference: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm bg-white"
                  >
                    <option value="veg">Vegetarian</option>
                    <option value="jain">Jain (verified only)</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="nonveg">Non-Vegetarian</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Default Food Budget (₹)</label>
                  <input
                    type="number"
                    min={50}
                    value={form.default_budget}
                    onChange={(e) => setForm({ ...form, default_budget: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-2">
                  Blocked Allergens (Strictly Enforced)
                </label>
                <div className="flex flex-wrap gap-2">
                  {ALLERGENS.map((a) => {
                    const active = form.allergens.includes(a);
                    return (
                      <button
                        type="button"
                        key={a}
                        onClick={() => toggleAllergen(a)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                          active
                            ? 'bg-red-600 text-white border-red-600'
                            : 'bg-white text-stone-700 border-stone-300 hover:border-red-300'
                        }`}
                      >
                        {active ? '✕ ' : ''}{a.replace('_', ' ')}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-sm transition disabled:opacity-50"
              >
                <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Safety Profile'}
              </button>
            </form>

            {/* MCP Connection Card */}
            <div className="bg-stone-900 text-stone-100 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-orange-400" />
                  <h2 className="font-bold text-base">Connect External MCP Client</h2>
                </div>
                <button
                  onClick={copyMcpConfig}
                  className="inline-flex items-center gap-1.5 text-xs bg-stone-800 hover:bg-stone-700 px-3 py-1.5 rounded-lg"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy Config
                </button>
              </div>
              <p className="text-xs text-stone-400">
                Use your remote Streamable HTTP MCP server with Claude Desktop, Cursor, or MCP Inspector:
              </p>
              <code className="block bg-black/40 text-orange-300 text-xs px-3 py-2 rounded-lg font-mono break-all">
                {MCP_URL}
              </code>
              <div className="flex items-center gap-1.5 text-xs text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" /> Authenticated with your personal Bearer token — isolated to your account.
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
