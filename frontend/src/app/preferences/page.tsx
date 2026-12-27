'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Heart, Save, Sparkles, History } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/components/AppProvider';
import { apiFetch } from '@/lib/api';

const CUISINES = ['South Indian', 'North Indian', 'Chinese', 'Biryani', 'Street Food', 'Healthy', 'Desserts', 'Seafood'];

export default function PreferencesPage() {
  const { user, showToast } = useApp();
  const [data, setData] = useState<any>(null);
  const [favCuisines, setFavCuisines] = useState<string[]>([]);
  const [spiceLevel, setSpiceLevel] = useState(3);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    apiFetch('/api/preferences').then((res) => {
      setData(res);
      setFavCuisines(res.saved_preferences?.favorite_cuisines || []);
      setSpiceLevel(res.saved_preferences?.preferred_spice_level ?? 3);
      setNotes(res.saved_preferences?.custom_notes || '');
    });
  }, [user]);

  const toggleCuisine = (c: string) => {
    setFavCuisines((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await apiFetch('/api/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          favorite_cuisines: favCuisines,
          preferred_spice_level: spiceLevel,
          custom_notes: notes,
        }),
      });
      setData(updated);
      showToast('Taste preferences saved!', 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Heart className="w-6 h-6 text-orange-600" /> Preference Memory
          </h1>
          <p className="text-sm text-stone-500 mt-1">
            Genie remembers your usual orders and taste preferences — without ever overriding your current diet or allergen safety rules.
          </p>
        </div>

        {!user ? (
          <div className="bg-white border border-[#e7e0d6] rounded-2xl p-8 text-center">
            <p className="text-stone-600 mb-4">Sign in to manage preferences and view order memory.</p>
            <Link href="/login" className="px-5 py-2.5 rounded-xl bg-orange-600 text-white font-semibold text-sm">
              Sign In
            </Link>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-white border border-[#e7e0d6] rounded-2xl p-6 space-y-5">
              <h2 className="font-bold text-base">Saved Taste Preferences</h2>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-2">Favorite Cuisines</label>
                <div className="flex flex-wrap gap-2">
                  {CUISINES.map((c) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => toggleCuisine(c)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                        favCuisines.includes(c)
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-white text-stone-700 border-stone-300 hover:border-orange-300'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-2">
                  Preferred Spice Level: {spiceLevel}/5
                </label>
                <input
                  type="range"
                  min={0}
                  max={5}
                  value={spiceLevel}
                  onChange={(e) => setSpiceLevel(Number(e.target.value))}
                  className="w-full accent-orange-600"
                />
                <div className="flex justify-between text-[11px] text-stone-400">
                  <span>Mild</span>
                  <span>Medium</span>
                  <span>Fiery</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Food Notes</label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Prefer crisp dosas, less oil, light dinners..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                />
              </div>

              <button
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-sm disabled:opacity-50"
              >
                <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Preferences'}
              </button>
            </div>

            <div className="bg-white border border-[#e7e0d6] rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-orange-600" />
                <h2 className="font-bold text-base">Memory from Order History</h2>
              </div>

              {!data || data.order_memory?.total_orders === 0 ? (
                <div className="text-sm text-stone-500 bg-[#fdfaf5] border border-[#e7e0d6] rounded-xl p-4">
                  No completed orders yet. Place your first order and Genie will remember your usual restaurants and dishes!
                </div>
              ) : (
                <div className="space-y-4 text-sm">
                  <div>
                    <div className="text-xs font-semibold uppercase text-stone-500 mb-2">Usual Restaurants</div>
                    <div className="space-y-2">
                      {data.order_memory.usual_restaurants.map((r: any) => (
                        <div key={r.id} className="flex justify-between items-center bg-[#fdfaf5] px-3 py-2 rounded-lg border border-[#e7e0d6]">
                          <span className="font-medium">{r.name}</span>
                          <span className="text-xs text-stone-500">{r.count}× ordered</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold uppercase text-stone-500 mb-2">Usual Dishes</div>
                    <div className="space-y-2">
                      {data.order_memory.usual_dishes.map((d: any) => (
                        <div key={d.dish_id} className="flex justify-between items-center bg-[#fdfaf5] px-3 py-2 rounded-lg border border-[#e7e0d6]">
                          <span className="font-medium">{d.dish_name}</span>
                          <span className="text-xs text-stone-500">{d.count}×</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <Link
                    href="/genie"
                    className="inline-flex items-center gap-1.5 text-orange-600 font-semibold text-xs hover:underline"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Ask Genie: "Order my usual"
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
