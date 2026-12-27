'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Search, Star, Clock, MapPin, ShieldAlert } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/components/AppProvider';
import { apiFetch, Restaurant } from '@/lib/api';

const CITIES = ['', 'Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
const CUISINES = ['', 'South Indian', 'North Indian', 'Chinese', 'Biryani', 'Street Food', 'Healthy', 'Desserts', 'Seafood'];

export default function RestaurantsPage() {
  const { user } = useApp();
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({
    q: '',
    city: '',
    cuisine: '',
    min_rating: '',
    open_only: false,
    jain_only: false,
  });

  const fetchRestaurants = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filters.q) params.set('q', filters.q);
      if (filters.city) params.set('city', filters.city);
      if (filters.cuisine) params.set('cuisine', filters.cuisine);
      if (filters.min_rating) params.set('min_rating', filters.min_rating);
      if (filters.open_only) params.set('open_only', 'true');
      if (filters.jain_only) params.set('jain_only', 'true');
      params.set('limit', '60');

      const res = await apiFetch<{ total_matches: number; restaurants: Restaurant[] }>(
        `/api/restaurants?${params.toString()}`
      );
      setRestaurants(res.restaurants || []);
      setTotal(res.total_matches || 0);
    } catch {
      setRestaurants([]);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchRestaurants();
  }, [fetchRestaurants]);

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto p-6 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Discover Restaurants</h1>
            <p className="text-sm text-stone-500 mt-1">
              Showing {total} matching restaurant{total === 1 ? '' : 's'}
              {user ? ` • Filtered for your ${user.diet_preference} safety profile` : ' from official dataset'}
            </p>
          </div>
          <Link href="/genie" className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-semibold hover:bg-orange-700">
            Ask Genie Instead
          </Link>
        </div>

        {/* Filters */}
        <div className="bg-white border border-[#e7e0d6] rounded-2xl p-4 grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-3" />
            <input
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              placeholder="Search restaurant or cuisine..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-300 text-sm"
            />
          </div>
          <select
            value={filters.city}
            onChange={(e) => setFilters({ ...filters, city: e.target.value })}
            className="px-3 py-2 rounded-xl border border-stone-300 text-sm bg-white"
          >
            {CITIES.map((c) => <option key={c} value={c}>{c || 'All Cities'}</option>)}
          </select>
          <select
            value={filters.cuisine}
            onChange={(e) => setFilters({ ...filters, cuisine: e.target.value })}
            className="px-3 py-2 rounded-xl border border-stone-300 text-sm bg-white"
          >
            {CUISINES.map((c) => <option key={c} value={c}>{c || 'All Cuisines'}</option>)}
          </select>
          <select
            value={filters.min_rating}
            onChange={(e) => setFilters({ ...filters, min_rating: e.target.value })}
            className="px-3 py-2 rounded-xl border border-stone-300 text-sm bg-white"
          >
            <option value="">Any Rating</option>
            <option value="4.5">4.5+ ★</option>
            <option value="4.0">4.0+ ★</option>
            <option value="3.5">3.5+ ★</option>
          </select>
          <div className="sm:col-span-2 lg:col-span-5 flex flex-wrap gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={filters.open_only}
                onChange={(e) => setFilters({ ...filters, open_only: e.target.checked })}
                className="accent-orange-600"
              />
              Open Now Only
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={filters.jain_only}
                onChange={(e) => setFilters({ ...filters, jain_only: e.target.checked })}
                className="accent-orange-600"
              />
              Jain-Friendly Dishes Only
            </label>
          </div>
        </div>

        {/* Grid */}
        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-44 rounded-2xl bg-white border border-[#e7e0d6] animate-pulse" />
            ))}
          </div>
        ) : restaurants.length === 0 ? (
          <div className="bg-white border border-[#e7e0d6] rounded-2xl p-10 text-center text-stone-500">
            No restaurants match your current filters.
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {restaurants.map((r) => (
              <Link
                key={r.id}
                href={`/restaurants/${r.id}`}
                className="bg-white border border-[#e7e0d6] hover:border-orange-400 rounded-2xl p-5 flex flex-col justify-between transition group shadow-sm hover:shadow-md"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-mono text-stone-400">{r.id}</span>
                      <h3 className="font-bold text-base group-hover:text-orange-600 transition">{r.name}</h3>
                    </div>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${
                        r.is_open ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {r.is_open ? 'Open' : 'Closed'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-stone-500 mt-1">
                    <span>{r.cuisine}</span>
                    <span>•</span>
                    <span className="flex items-center gap-0.5"><MapPin className="w-3 h-3" /> {r.city}</span>
                  </div>

                  <p className="text-xs text-stone-600 mt-2.5 line-clamp-2">{r.description}</p>

                  {r.description_flagged_untrusted && (
                    <div className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                      <ShieldAlert className="w-3 h-3" /> Untrusted text sanitized
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-4 mt-4 border-t border-[#f0eae0] text-xs">
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                    <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" /> {r.rating}
                  </span>
                  <span className="inline-flex items-center gap-1 text-stone-600">
                    <Clock className="w-3.5 h-3.5" /> {r.eta_minutes} min
                  </span>
                  <span className="font-semibold text-stone-800">
                    from ₹{r.min_price}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
