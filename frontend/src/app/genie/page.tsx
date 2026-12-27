'use client';

import React, { useEffect, useRef, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Send,
  Sparkles,
  Mic,
  MicOff,
  CheckCircle2,
  XCircle,
  Loader2,
  Wrench,
  MessageSquare,
  Volume2,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { CartPanel } from '@/components/CartPanel';
import { useApp } from '@/components/AppProvider';
import { apiFetch, streamGenieChat, ToolTraceEntry } from '@/lib/api';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tool_trace?: ToolTraceEntry[];
}

const EXAMPLE_PROMPTS = [
  'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts',
  'Get me a light jain lunch',
  'Order 10 paneer biryanis for the office',
  'Show my cart',
  'Where is my order?',
  'Order my usual',
];

function renderFormattedText(text: string) {
  // Clean safe markdown renderer (no raw HTML injection!)
  return text.split('\n').map((line, i) => {
    const isHeading = line.startsWith('### ');
    const isBullet = line.startsWith('- ');
    const isQuote = line.startsWith('> ');
    const clean = isHeading ? line.slice(4) : isBullet ? line.slice(2) : isQuote ? line.slice(2) : line;

    const parts = clean.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, j) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={j}>{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code key={j} className="bg-stone-200/70 text-stone-900 px-1.5 py-0.5 rounded font-mono text-[12px]">
            {part.slice(1, -1)}
          </code>
        );
      }
      return <span key={j}>{part}</span>;
    });

    if (isHeading) return <div key={i} className="font-bold text-base mt-2 mb-1">{parts}</div>;
    if (isQuote) return <div key={i} className="border-l-4 border-amber-500 bg-amber-50 px-3 py-2 rounded-r-lg my-1.5 text-amber-950 text-xs">{parts}</div>;
    if (isBullet) return <div key={i} className="flex gap-2 ml-1 my-0.5"><span className="text-orange-600">•</span><div>{parts}</div></div>;
    if (!clean.trim()) return <div key={i} className="h-2" />;
    return <div key={i} className="leading-relaxed">{parts}</div>;
  });
}

function GenieChatContent() {
  const searchParams = useSearchParams();
  const { user, setCartDirect, showToast } = useApp();
  const [conversations, setConversations] = useState<Array<{ id: string; title: string }>>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [liveTrace, setLiveTrace] = useState<ToolTraceEntry[]>([]);
  const [engineLabel, setEngineLabel] = useState('');
  const [listening, setListening] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveTrace]);

  useEffect(() => {
    if (!user) return;
    apiFetch<{ conversations: Array<{ id: string; title: string }> }>('/api/genie/conversations')
      .then((res) => setConversations(res.conversations || []))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (searchParams?.get('new') === '1') {
      setConversationId(null);
      setMessages([]);
      setLiveTrace([]);
    }
  }, [searchParams]);

  const loadConversation = async (id: string) => {
    try {
      const data = await apiFetch<{ id: string; messages: ChatMessage[] }>(`/api/genie/conversations/${id}`);
      setConversationId(data.id);
      setMessages(data.messages);
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const speakText = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.replace(/[#*`>]/g, ''));
    utterance.lang = 'en-IN';
    window.speechSynthesis.speak(utterance);
  };

  const toggleVoice = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showToast('Voice input is not supported in this browser. Try Chrome or Edge.', 'info');
      return;
    }
    if (listening) {
      setListening(false);
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    recognition.start();
  };

  const sendMessage = async (textToSend?: string) => {
    const text = (textToSend ?? input).trim();
    if (!text || streaming) return;
    if (!user) {
      showToast('Please sign in to chat with Twiggy Genie.', 'info');
      return;
    }

    setInput('');
    setStreaming(true);
    setLiveTrace([]);

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
    };
    const assistantId = `a_${Date.now()}`;
    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: 'assistant', content: '', tool_trace: [] }]);

    try {
      await streamGenieChat(text, conversationId, (event) => {
        if (event.type === 'tool_start') {
          setLiveTrace((prev) => [
            ...prev,
            { tool_name: event.tool_name, input_summary: event.input_summary, status: 'running' },
          ]);
        } else if (event.type === 'tool_end' || event.type === 'tool_error') {
          setLiveTrace((prev) => {
            const idx = prev.findIndex((t) => t.tool_name === event.tool_name && t.status === 'running');
            const updated: ToolTraceEntry = {
              tool_name: event.tool_name,
              input_summary: event.input_summary,
              status: event.status,
              duration_ms: event.duration_ms,
              result_summary: event.result_summary,
              error: event.error,
            };
            if (idx === -1) return [...prev, updated];
            const copy = [...prev];
            copy[idx] = updated;
            return copy;
          });
        } else if (event.type === 'token') {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + event.content } : m))
          );
        } else if (event.type === 'done') {
          setConversationId(event.conversation_id);
          setEngineLabel(event.engine || '');
          if (event.cart) setCartDirect(event.cart);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: event.reply || m.content, tool_trace: event.tool_trace || [] } : m
            )
          );
          setLiveTrace([]);
          apiFetch<{ conversations: Array<{ id: string; title: string }> }>('/api/genie/conversations')
            .then((res) => setConversations(res.conversations || []))
            .catch(() => {});
        } else if (event.type === 'error') {
          showToast(event.error, 'error');
        }
      });
    } catch (err: any) {
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, content: `Error: ${err.message}` } : m))
      );
      showToast(err.message, 'error');
    } finally {
      setStreaming(false);
    }
  };

  if (!user) {
    return (
      <div className="max-w-lg mx-auto mt-20 bg-white border border-[#e7e0d6] rounded-3xl p-10 text-center">
        <Sparkles className="w-10 h-10 text-orange-600 mx-auto mb-3" />
        <h2 className="text-xl font-bold mb-2">Sign in to meet Twiggy Genie</h2>
        <p className="text-sm text-stone-600 mb-6">
          Your dietary restrictions, allergens, budget, and conversation memory are securely linked to your account.
        </p>
        <div className="flex gap-3 justify-center">
          <Link href="/login" className="px-5 py-2.5 rounded-xl bg-orange-600 text-white text-sm font-semibold">
            Sign In
          </Link>
          <Link href="/signup" className="px-5 py-2.5 rounded-xl border border-stone-300 text-stone-700 text-sm font-semibold">
            Create Account
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-0px)] lg:h-screen flex flex-col xl:flex-row">
      {/* Main Chat Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Top Bar */}
        <div className="px-5 py-3.5 bg-white border-b border-[#e7e0d6] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-orange-100 text-orange-600 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="font-bold text-sm truncate">Twiggy Genie Assistant</h1>
              <p className="text-[11px] text-stone-500 truncate">
                Your cravings. Your AI. Your order. {engineLabel ? `• Engine: ${engineLabel}` : ''}
              </p>
            </div>
          </div>

          {conversations.length > 0 && (
            <select
              value={conversationId || ''}
              onChange={(e) => {
                if (!e.target.value) {
                  setConversationId(null);
                  setMessages([]);
                } else {
                  loadConversation(e.target.value);
                }
              }}
              className="text-xs border border-stone-300 rounded-lg px-2.5 py-1.5 bg-white max-w-[190px]"
            >
              <option value="">+ Recent Conversations</option>
              {conversations.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
          )}
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 scrollbar-thin">
          {messages.length === 0 && (
            <div className="max-w-2xl mx-auto py-8 text-center">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-orange-500 to-orange-600 flex items-center justify-center mx-auto shadow-md mb-4">
                <Sparkles className="w-7 h-7 text-white" />
              </div>
              <h2 className="text-2xl font-bold mb-2">What are you craving, {user.full_name.split(' ')[0]}?</h2>
              <p className="text-sm text-stone-600 mb-6">
                I automatically enforce your <strong>{user.diet_preference}</strong> diet
                {user.allergens.length > 0 ? `, block ${user.allergens.join(', ')}` : ''}, and verify every order via real MCP tools.
              </p>
              <div className="grid sm:grid-cols-2 gap-2.5 text-left">
                {EXAMPLE_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => sendMessage(prompt)}
                    className="bg-white border border-[#e7e0d6] hover:border-orange-400 hover:bg-orange-50/40 rounded-xl px-4 py-3 text-xs font-medium text-stone-700 transition flex items-start gap-2"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-orange-500 mt-0.5 shrink-0" />
                    <span>{prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-2xl w-full ${msg.role === 'user' ? 'flex justify-end' : 'space-y-2'}`}>
                {/* Tool Trace Card */}
                {msg.role === 'assistant' && msg.tool_trace && msg.tool_trace.length > 0 && (
                  <div className="bg-white border border-[#e7e0d6] rounded-xl p-3 space-y-1.5 text-xs">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-500 mb-1">
                      <Wrench className="w-3 h-3" /> MCP Tool Execution Trace ({msg.tool_trace.length})
                    </div>
                    {msg.tool_trace.map((t, idx) => (
                      <div key={idx} className="flex items-start gap-2 font-mono text-[11px] bg-[#fdfaf5] rounded-lg px-2.5 py-1.5">
                        {t.status === 'success' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                        ) : t.status === 'error' ? (
                          <XCircle className="w-3.5 h-3.5 text-red-600 mt-0.5 shrink-0" />
                        ) : (
                          <Loader2 className="w-3.5 h-3.5 text-orange-500 animate-spin mt-0.5 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <span className="font-semibold text-stone-800">{t.tool_name}</span>
                          {t.duration_ms !== undefined && (
                            <span className="text-stone-400 ml-1.5">({t.duration_ms}ms)</span>
                          )}
                          <div className="text-stone-600 font-sans text-[11px]">
                            {t.error ? t.error : t.result_summary}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div
                  className={`rounded-2xl px-4 py-3 text-sm ${
                    msg.role === 'user'
                      ? 'bg-stone-900 text-white rounded-tr-sm max-w-[85%]'
                      : 'bg-white border border-[#e7e0d6] text-stone-800 rounded-tl-sm shadow-sm'
                  }`}
                >
                  {msg.role === 'assistant' ? (
                    <>
                      {msg.content ? renderFormattedText(msg.content) : (
                        <span className="text-stone-400 animate-pulse-soft">Thinking & calling MCP tools...</span>
                      )}
                      {msg.content && (
                        <div className="mt-2 pt-2 border-t border-stone-100 flex items-center justify-between gap-2">
                          <div className="flex gap-1.5">
                            {msg.content.includes('Would you like me to place this order?') && (
                              <>
                                <button
                                  onClick={() => sendMessage('Yes')}
                                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                                >
                                  Yes, Place Order
                                </button>
                                <button
                                  onClick={() => sendMessage('No')}
                                  className="px-3 py-1 rounded-lg bg-stone-200 hover:bg-stone-300 text-stone-800 text-xs font-semibold"
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                            {msg.content.includes('Second Confirmation Required') && (
                              <button
                                onClick={() => sendMessage('Yes, confirm high-value order')}
                                className="px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                              >
                                Confirm High-Value Order
                              </button>
                            )}
                          </div>
                          <button
                            onClick={() => speakText(msg.content)}
                            className="text-stone-400 hover:text-orange-600 p-1"
                            title="Read aloud"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    msg.content
                  )}
                </div>
              </div>
            </div>
          ))}

          {/* Live streaming tool trace */}
          {streaming && liveTrace.length > 0 && (
            <div className="max-w-2xl bg-orange-50 border border-orange-200 rounded-xl p-3 space-y-1.5 text-xs">
              <div className="font-semibold text-orange-800 flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Executing MCP Tools Live...
              </div>
              {liveTrace.map((t, i) => (
                <div key={i} className="font-mono text-[11px] flex items-center gap-2 text-stone-700">
                  {t.status === 'running' ? (
                    <Loader2 className="w-3 h-3 animate-spin text-orange-600" />
                  ) : t.status === 'success' ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <XCircle className="w-3 h-3 text-red-600" />
                  )}
                  <span className="font-semibold">{t.tool_name}</span>
                  {t.result_summary && <span className="text-stone-500 font-sans truncate">— {t.result_summary}</span>}
                </div>
              ))}
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* Input Bar */}
        <div className="p-4 bg-white border-t border-[#e7e0d6]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex items-center gap-2 max-w-4xl mx-auto"
          >
            <button
              type="button"
              onClick={toggleVoice}
              className={`p-3 rounded-xl border transition shrink-0 ${
                listening
                  ? 'bg-red-600 text-white border-red-600 animate-pulse'
                  : 'bg-[#fdfaf5] border-stone-300 text-stone-600 hover:border-orange-400'
              }`}
              title="Voice input (English / Hindi)"
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Try: "Order spicy veg under ₹300 in 30 mins" or "Make it two"...'
              className="flex-1 px-4 py-3 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-orange-500 text-sm bg-[#fdfaf5]"
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className="px-5 py-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-sm flex items-center gap-1.5 transition disabled:opacity-50 shrink-0"
            >
              {streaming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </div>
      </div>

      {/* Right Live Cart Panel */}
      <aside className="hidden xl:block w-80 border-l border-[#e7e0d6] p-4 bg-[#fdfaf5] overflow-y-auto">
        <CartPanel compact />
      </aside>
    </div>
  );
}

export default function GeniePage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="p-8 text-sm text-stone-500">Loading Genie...</div>}>
        <GenieChatContent />
      </Suspense>
    </AppShell>
  );
}
