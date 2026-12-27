'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Sparkles, LogIn } from 'lucide-react';
import { useApp } from '@/components/AppProvider';

export default function LoginPage() {
  const router = useRouter();
  const { login, showToast } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email, password);
      router.push('/genie');
    } catch (err: any) {
      setError(err.message);
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const fillDemo = () => {
    setEmail('demo@twiggy.ai');
    setPassword('DemoPass@123');
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#fdfaf5] p-6">
      <div className="w-full max-w-md bg-white border border-[#e7e0d6] rounded-3xl p-8 shadow-sm">
        <Link href="/" className="flex items-center gap-2.5 mb-6">
          <div className="w-9 h-9 rounded-xl bg-orange-600 flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <span className="font-bold text-xl tracking-tight">Twiggy Genie</span>
        </Link>

        <h1 className="text-2xl font-bold mb-1">Welcome back</h1>
        <p className="text-sm text-stone-500 mb-6">Sign in to access your AI assistant, safe cart, and order history.</p>

        {error && (
          <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1.5">Email Address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-orange-500 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1.5">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-orange-500 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-sm transition disabled:opacity-50"
          >
            <LogIn className="w-4 h-4" /> {busy ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <button
          onClick={fillDemo}
          className="w-full mt-3 py-2.5 rounded-xl border border-dashed border-orange-300 bg-orange-50 text-orange-800 text-xs font-semibold hover:bg-orange-100 transition"
        >
          Use Demo Account (demo@twiggy.ai / Veg • No Peanut)
        </button>

        <p className="text-center text-sm text-stone-600 mt-6">
          New to Twiggy Genie?{' '}
          <Link href="/signup" className="text-orange-600 font-semibold hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
