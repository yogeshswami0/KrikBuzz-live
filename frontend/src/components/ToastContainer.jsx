import React from 'react';
import { AlertCircle, CheckCircle2, Info, X, Zap } from 'lucide-react';

export function ToastContainer({ toasts, onDismiss }) {
  if (!toasts || toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2 pointer-events-none"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((t) => {
        const style =
          t.type === 'wicket'
            ? 'border-rose-500/60 bg-rose-950/95 text-rose-100'
            : t.type === 'error'
              ? 'border-rose-500/50 bg-stadium-900/95 text-rose-200'
              : t.type === 'success'
                ? 'border-emerald-500/50 bg-stadium-900/95 text-emerald-200'
                : 'border-slate-700 bg-stadium-900/95 text-slate-100';

        const Icon =
          t.type === 'wicket'
            ? Zap
            : t.type === 'error'
              ? AlertCircle
              : t.type === 'success'
                ? CheckCircle2
                : Info;

        return (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 shadow-stadium backdrop-blur-md animate-ball-pop ${style}`}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1 text-xs">
              {t.title && <p className="font-bold">{t.title}</p>}
              <p className="opacity-90 leading-snug">{t.message}</p>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
