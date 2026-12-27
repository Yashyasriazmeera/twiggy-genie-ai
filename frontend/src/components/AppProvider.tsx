'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  apiFetch,
  getStoredToken,
  setStoredToken,
  UserProfile,
  Cart,
} from '@/lib/api';

interface AppContextValue {
  user: UserProfile | null;
  cart: Cart | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (payload: any) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshCart: () => Promise<void>;
  addToCart: (dishId: string, quantity?: number, replace?: boolean) => Promise<Cart>;
  updateCartQty: (itemId: string, quantity: number) => Promise<Cart>;
  removeCartItem: (itemId: string) => Promise<Cart>;
  clearCart: () => Promise<void>;
  setCartDirect: (c: Cart | null) => void;
  toast: { message: string; type: 'success' | 'error' | 'info' } | null;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const refreshProfile = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      return;
    }
    const profile = await apiFetch<UserProfile>('/api/profile');
    setUser(profile);
  }, []);

  const refreshCart = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setCart(null);
      return;
    }
    const data = await apiFetch<Cart>('/api/cart');
    setCart(data);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        if (getStoredToken()) {
          await refreshProfile();
          await refreshCart();
        }
      } catch {
        setStoredToken(null);
        setUser(null);
        setCart(null);
      } finally {
        setLoading(false);
      }
    })();
  }, [refreshProfile, refreshCart]);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(res.token);
    setUser(res.user);
    await refreshCart();
    showToast(`Welcome back, ${res.user.full_name}!`, 'success');
  };

  const signup = async (payload: any) => {
    const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setStoredToken(res.token);
    setUser(res.user);
    await refreshCart();
    showToast('Account created! Welcome to Twiggy Genie.', 'success');
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setStoredToken(null);
    setUser(null);
    setCart(null);
    showToast('Signed out successfully.', 'info');
  };

  const addToCart = async (dishId: string, quantity = 1, replace = false) => {
    const updated = await apiFetch<Cart>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({
        dish_id: dishId,
        quantity,
        replace_cart_if_different_restaurant: replace,
      }),
    });
    setCart(updated);
    showToast('Added to cart!', 'success');
    return updated;
  };

  const updateCartQty = async (itemId: string, quantity: number) => {
    const updated = await apiFetch<Cart>(`/api/cart/items/${itemId}`, {
      method: 'PUT',
      body: JSON.stringify({ quantity }),
    });
    setCart(updated);
    return updated;
  };

  const removeCartItem = async (itemId: string) => {
    const updated = await apiFetch<Cart>(`/api/cart/items/${itemId}`, {
      method: 'DELETE',
    });
    setCart(updated);
    showToast('Removed from cart.', 'info');
    return updated;
  };

  const clearCart = async () => {
    const updated = await apiFetch<Cart>('/api/cart', { method: 'DELETE' });
    setCart(updated);
  };

  return (
    <AppContext.Provider
      value={{
        user,
        cart,
        loading,
        login,
        signup,
        logout,
        refreshProfile,
        refreshCart,
        addToCart,
        updateCartQty,
        removeCartItem,
        clearCart,
        setCartDirect: setCart,
        toast,
        showToast,
      }}
    >
      {children}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 rounded-xl px-4 py-3 text-sm font-medium shadow-lg transition-all ${
            toast.type === 'error'
              ? 'bg-red-600 text-white'
              : toast.type === 'success'
                ? 'bg-emerald-600 text-white'
                : 'bg-stone-900 text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
