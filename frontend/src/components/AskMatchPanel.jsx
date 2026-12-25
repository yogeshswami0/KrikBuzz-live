import React, { useState, useRef } from 'react';
import { Bot, Mic, MicOff, Send, ShieldCheck, Volume2, VolumeX, AlertTriangle, Square } from 'lucide-react';
import { apiRequest } from '../lib/api';

const QUICK_QUESTIONS = [
  'Who is the top scorer?',
  'Who took the most wickets?',
  'What is the current run rate?',
  'How many sixes so far?',
  'What happened on the last ball?',
  "What is the weather at the stadium?",
];

export function AskMatchPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceLang, setVoiceLang] = useState('en-IN');
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef(null);

  const stopSpeaking = () => {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
    setSpeaking(false);
  };

  const speak = (text) => {
    if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = voiceLang;
      utter.rate = 1.02;
      utter.onstart = () => setSpeaking(true);
      utter.onend = () => setSpeaking(false);
      utter.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utter);
    } catch {
      setSpeaking(false);
    }
  };

  const ask = async (rawQ) => {
    const clean = String(rawQ || '').trim();
    if (!clean || loading) return;
    setLoading(true);
    setQuestion('');
    setVoiceError('');

    const tempId = Date.now();
    setHistory((prev) => [...prev, { id: tempId, question: clean, pending: true }]);

    try {
      const res = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: 'POST',
        body: { question: clean },
      });
      setHistory((prev) =>
        prev.map((item) =>
          item.id === tempId
            ? {
                ...item,
                pending: false,
                answer: res.answer,
                grounded: res.grounded,
                refused: res.refused,
                factsUsed: res.factsUsed || [],
                source: res.source,
              }
            : item
        )
      );
      speak(res.answer);
    } catch (err) {
      setHistory((prev) =>
        prev.map((item) =>
          item.id === tempId
            ? { ...item, pending: false, error: err.message }
            : item
        )
      );
    } finally {
      setLoading(false);
    }
  };

  // Bonus: Voice "Ask the match" via Web Speech API
  const toggleVoice = () => {
    const SpeechRecognition =
      typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRecognition) {
      setVoiceError('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    setVoiceError('');
    const recognition = new SpeechRecognition();
    recognition.lang = voiceLang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setQuestion(transcript);
        ask(transcript);
      }
    };
    recognition.onerror = (event) => {
      setVoiceError(`Voice error: ${event.error || 'could not hear you'}`);
      setListening(false);
    };
    recognition.onend = () => setListening(false);

    recognitionRef.current = recognition;
    recognition.start();
  };

  return (
    <section className="stadium-card flex h-[430px] flex-col rounded-2xl overflow-hidden" aria-label="Ask the Match grounded AI">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="font-display text-sm font-bold text-white sm:text-base">Ask the Match</h2>
        </div>
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Voice language"
            value={voiceLang}
            onChange={(e) => setVoiceLang(e.target.value)}
            className="rounded-lg border border-slate-700 bg-stadium-950 px-1.5 py-1 text-[10px] font-semibold text-slate-300 focus:border-emerald-500 focus:outline-none"
          >
            <option value="en-IN">EN</option>
            <option value="hi-IN">HI</option>
          </select>
          {speaking && (
            <button
              type="button"
              onClick={stopSpeaking}
              aria-label="Stop speaking"
              title="Stop speech output"
              className="rounded-lg border border-rose-500/50 bg-rose-500/20 p-1.5 text-rose-300 hover:bg-rose-500/30"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (ttsEnabled) stopSpeaking();
              setTtsEnabled((v) => !v);
            }}
            aria-pressed={ttsEnabled}
            aria-label={ttsEnabled ? 'Disable spoken answers' : 'Read answers aloud'}
            title={ttsEnabled ? 'Voice readout ON' : 'Read answers aloud'}
            className={`rounded-lg border p-1.5 transition ${
              ttsEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700 bg-stadium-950 text-slate-400 hover:text-slate-200'
            }`}
          >
            {ttsEnabled ? <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> : <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            Grounded
          </span>
        </div>
      </div>

      {/* Quick chips */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-slate-800/60 px-3 py-2 scrollbar-thin">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => ask(q)}
            className="shrink-0 rounded-full border border-slate-700/80 bg-stadium-950 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-45"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Q&A Transcript */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3 scrollbar-thin" aria-live="polite">
        {history.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center px-4 text-xs text-slate-400 gap-2">
            <Bot className="h-8 w-8 text-emerald-500/60" aria-hidden="true" />
            <p className="font-medium text-slate-300">Zero-hallucination match analyst</p>
            <p className="text-[11px] text-slate-500 max-w-xs">
              Ask using text or your voice. Answers come strictly from recorded ball data — out-of-scope questions are cleanly refused.
            </p>
          </div>
        ) : (
          history.map((item) => (
            <div key={item.id} className="space-y-1.5">
              <div className="ml-8 rounded-xl border border-slate-700/70 bg-stadium-850 px-3 py-2 text-xs text-white">
                {item.question}
              </div>
              <div
                className={`mr-4 rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                  item.error
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                    : item.refused
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-100'
                      : 'border-emerald-500/30 bg-emerald-950/30 text-slate-100'
                }`}
              >
                {item.pending ? (
                  <span className="text-slate-400 italic">Checking stored ball-by-ball facts...</span>
                ) : item.error ? (
                  item.error
                ) : (
                  <>
                    <p>{item.answer}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400 font-mono">
                      {item.refused ? (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300 font-sans font-semibold">
                          <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" /> Refused (not in data)
                        </span>
                      ) : (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-300 font-sans font-semibold">
                          Verified from DB
                        </span>
                      )}
                      {item.source && <span>{item.source}</span>}
                      {item.factsUsed?.slice(0, 2).map((f, idx) => (
                        <span key={idx} className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300 truncate max-w-[180px]">
                          {f}
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {voiceError && (
        <p className="mx-3 mb-1.5 text-[11px] text-amber-300" role="alert">
          {voiceError}
        </p>
      )}

      {/* Input + Voice Mic */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
        className="border-t border-slate-800/80 p-2.5 flex items-center gap-2"
      >
        <button
          type="button"
          onClick={toggleVoice}
          aria-pressed={listening}
          aria-label={listening ? 'Stop voice input' : 'Ask using voice'}
          title="Voice Ask the Match"
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
            listening
              ? 'border-rose-500 bg-rose-500 text-white animate-pulse'
              : 'border-slate-700 bg-stadium-950 text-slate-300 hover:border-emerald-500/60 hover:text-emerald-300'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
        </button>
        <label htmlFor="ask-input" className="sr-only">Ask a question about the match</label>
        <input
          id="ask-input"
          type="text"
          maxLength={400}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={listening ? 'Listening...' : 'Ask about runs, wickets, overs...'}
          className="flex-1 rounded-xl border border-slate-700/80 bg-stadium-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none sm:text-sm"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Ask question"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-45"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
