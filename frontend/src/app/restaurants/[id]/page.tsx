'use client';

import React, { useEffect, useState, use } from 'react';
import Link from 'next/link';
import { ArrowLeft, Star, Clock, Flame, Plus, ShieldAlert } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { CartPanel } from '@/components/CartPanel';
import { useApp } from '@/components/AppProvider';
import { apiFetch, Restaurant, Dish } from '@/lib/api';

export default function RestaurantMenuPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user, addToCart, showToast } = useApp();
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [activeCategory, setActiveCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [addingId, setAddingId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (activeCategory) qs.set('category', activeCategory);
    apiFetch<{ restaurant: Restaurant; dishes: Dish[]; categories: string[] }>(
      `/api/restaurants/${id}/menu?${qs.toString()}`
    )
      .then((res) => {
        setRestaurant(res.restaurant);
        setDishes(res.dishes || []);
        setCategories(res.categories || []);
      })
      .catch((err) => showToast(err.message, 'error'))
      .finally(() => setLoading(false));
  }, [id, activeCategory, showToast]);

  const handleAdd = async (dish: Dish) => {
    if (!user) {
      showToast('Please sign in to add items to your cart.', 'info');
      return;
    }
    setAddingId(dish.id);
    try {
      await addToCart(dish.id, 1);
    } catch (err: any) {
      if (err.code === 'DIFFERENT_RESTAURANT') {
        const ok = window.confirm(`${err.message}\n\nReplace cart with items from ${restaurant?.name}?`);
        if (ok) {
          try {
            await addToCart(dish.id, 1, true);
          } catch (e: any) {
            showToast(e.message, 'error');
          }
        }
      } else {
        showToast(err.message, 'error');
      }
    } finally {
      setAddingId(null);
    }
  };

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto p-6 flex flex-col xl:flex-row gap-6">
        <div className="flex-1 min-w-0 space-y-5">
          <Link href="/restaurants" className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-orange-600">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Restaurants
          </Link>

          {loading && !restaurant ? (
            <div className="h-40 bg-white rounded-2xl border border-[#e7e0d6] animate-pulse" />
          ) : restaurant ? (
            <div className="bg-white border border-[#e7e0d6] rounded-2xl p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="text-xs font-mono text-stone-400">{restaurant.id}</span>
                  <h1 className="text-2xl font-bold">{restaurant.name}</h1>
                  <p className="text-sm text-stone-600 mt-1">{restaurant.description}</p>
                  {restaurant.description_flagged_untrusted && (
                    <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-100 px-2.5 py-1 rounded-full">
                      <ShieldAlert className="w-3.5 h-3.5" /> Prompt injection stripped from listing description
                    </div>
                  )}
                </div>
                <span
                  className={`text-xs font-bold uppercase px-3 py-1 rounded-full ${
                    restaurant.is_open ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'
                  }`}
                >
                  {restaurant.is_open ? 'Open Now' : 'Closed — Not accepting orders'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-stone-600 mt-4 pt-4 border-t border-[#f0eae0]">
                <span>{restaurant.cuisine} • {restaurant.city}</span>
                <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                  <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" /> {restaurant.rating}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> ETA ~{restaurant.eta_minutes} min ({restaurant.distance_km} km)
                </span>
                <span>Hours: {restaurant.open_hours}</span>
                <span>Delivery: ₹{restaurant.delivery_fee}</span>
              </div>
            </div>
          ) : null}

          {/* Categories */}
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setActiveCategory('')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                activeCategory === '' ? 'bg-stone-900 text-white border-stone-900' : 'bg-white border-stone-300 text-stone-700'
              }`}
            >
              All ({dishes.length})
            </button>
            {categories.map((c) => (
              <button
                key={c}
                onClick={() => setActiveCategory(c)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                  activeCategory === c ? 'bg-orange-600 text-white border-orange-600' : 'bg-white border-stone-300 text-stone-700'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          {/* Dishes */}
          <div className="grid md:grid-cols-2 gap-3.5">
            {dishes.map((dish) => (
              <div key={dish.id} className="bg-white border border-[#e7e0d6] rounded-2xl p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-mono text-stone-400">{dish.id}</span>
                      <h3 className="font-semibold text-sm">{dish.name}</h3>
                    </div>
                    <span className="font-bold text-sm shrink-0">₹{dish.price}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        dish.veg_type === 'veg'
                          ? 'bg-emerald-100 text-emerald-700'
                          : dish.veg_type === 'egg'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {dish.veg_type}
                    </span>
                    {dish.jain_friendly && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-lime-100 text-lime-800">
                        Jain
                      </span>
                    )}
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-medium px-2 py-0.5 rounded-full bg-stone-100 text-stone-700">
                      <Flame className="w-3 h-3 text-orange-500" /> Spice {dish.spice_level}/5
                    </span>
                    <span className="text-[10px] text-stone-500">{dish.prep_minutes}m prep</span>
                  </div>

                  {dish.allergens.length > 0 && (
                    <div className="text-[11px] text-amber-800 mt-2">
                      Allergens: {dish.allergens.join(', ')}
                    </div>
                  )}
                </div>

                <div className="mt-3 pt-3 border-t border-[#f0eae0] flex items-center justify-between">
                  <span className="text-xs text-stone-500">★ {dish.rating}</span>
                  <button
                    onClick={() => handleAdd(dish)}
                    disabled={!restaurant?.is_open || addingId === dish.id}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold transition disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" /> {addingId === dish.id ? 'Adding...' : 'Add'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <aside className="xl:w-80 shrink-0">
          <div className="xl:sticky xl:top-6">
            <CartPanel />
          </div>
        </aside>
      </div>
    </AppShell>
  );
}
