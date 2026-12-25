import React, { useState, useRef, useEffect } from 'react';
import { MessageSquare, Send, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';

export function ChatPanel({ matchId, messages, user, onRequireAuth, onMessageSent, onMessageDeleted }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'mod'|'rate'|'error', message }
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    const clean = text.trim();
    if (!clean) return;

    setSending(true);
    setFeedback(null);
    try {
      const res = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: 'POST',
        body: { text: clean },
      });
      setText('');
      onMessageSent?.(res.message);
    } catch (err) {
      if (err.status === 422) {
        setFeedback({ type: 'mod', message: err.message });
      } else if (err.status === 429) {
        setFeedback({ type: 'rate', message: err.message });
      } else {
        setFeedback({ type: 'error', message: err.message });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="stadium-card flex h-[430px] flex-col rounded-2xl overflow-hidden" aria-label="Live fan chat">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="font-display text-sm font-bold text-white sm:text-base">Fan Chat</h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-800/90 px-2 py-0.5 text-[10px] font-medium text-slate-300">
          <ShieldCheck className="h-3 w-3 text-emerald-400" aria-hidden="true" />
          AI Moderated · 5/10s
        </span>
      </div>

      {/* Message Stream */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2 scrollbar-thin" role="log" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-xs text-slate-500 px-4">
            No messages yet. Say hi and cheer your team on!
          </div>
        ) : (
          messages.map((m) => {
            const isMine = user && String(m.userId) === String(user.id);
            return (
              <div
                key={m.id || `${m.userId}-${m.createdAt}`}
                className={`rounded-xl border px-3 py-2 text-xs ${
                  isMine
                    ? 'border-emerald-500/35 bg-emerald-500/10 ml-6'
                    : 'border-slate-800/80 bg-stadium-950/70 mr-6'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] mb-0.5">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-200 truncate">
                    {m.userName}
                    {m.role === 'admin' && (
                      <span className="rounded bg-amber-500/20 px-1 text-[9px] font-bold uppercase text-amber-300">
                        admin
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-1.5 text-slate-500 font-mono tabular-nums shrink-0">
                    {m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                    {user?.role === 'admin' && (
                      <button
                        type="button"
                        aria-label="Delete message"
                        title="Admin: delete message"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat/${encodeURIComponent(m.id)}`, { method: 'DELETE' });
                            onMessageDeleted?.(m.id);
                          } catch {
                            // ignore
                          }
                        }}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </span>
                </div>
                <p className="text-slate-100 break-words leading-relaxed">{m.text}</p>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Moderation / Rate limit alert */}
      {feedback && (
        <div
          role="alert"
          className={`mx-3 mb-2 flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] ${
            feedback.type === 'mod'
              ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
              : 'border-amber-500/45 bg-amber-500/15 text-amber-200'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Composer */}
      <form onSubmit={handleSubmit} className="border-t border-slate-800/80 p-2.5 flex items-center gap-2">
        <label htmlFor="chat-input" className="sr-only">Send a chat message</label>
        <input
          id="chat-input"
          type="text"
          maxLength={300}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Cheer, react, banter (be respectful)...' : 'Sign in to join fan chat...'}
          className="flex-1 rounded-xl border border-slate-700/80 bg-stadium-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none sm:text-sm"
        />
        <button
          type="submit"
          disabled={sending || (user && !text.trim())}
          aria-label="Send message"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-45"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
