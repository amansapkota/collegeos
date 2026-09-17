import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { useAuth } from './AuthContext';
import api from '../lib/api';
import Markdown from '../components/Markdown';
import { Spinner } from '../components/ui';

import {
  Sparkles,
} from 'lucide-react';

const AIContext = createContext({ available: false, open: () => {} });

const STARTERS = {
  student: ['Make me a study plan for this week', 'Explain recursion with an example', 'How is my attendance looking?'],
  faculty: ['Draft a rubric for a lab report', 'Suggest an activity to teach pointers', 'Write a notice about the mid-term exam'],
  default: ['Draft a notice about a holiday', 'Summarise good practices for exam scheduling', 'Help me write a polite fee reminder'],
};

export function AIProvider({ children }) {
  const { user, can, hasRole } = useAuth();
  const [status, setStatus] = useState(null);
  const [isOpen, setOpen] = useState(false);
  const [material, setMaterial] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState(null);
  const abortRef = useRef(null);
  const endRef = useRef(null);

  const allowed = !!user && can('ai.use');

  useEffect(() => {
    if (!allowed) { setStatus(null); return; }
    api.get('/ai/status').then(setStatus).catch(() => setStatus(null));
  }, [allowed, user && user.id]);

  useEffect(() => {
    if (endRef.current) endRef.current.scrollIntoView({ block: 'end' });
  }, [messages, streaming]);

  const reset = useCallback(() => {
    if (abortRef.current) abortRef.current.abort();
    setMessages([]);
    setError(null);
    setStreaming(false);
  }, []);

  // Opening for a different material starts a fresh conversation about it.
  const open = useCallback((opts = {}) => {
    const nextMaterial = opts.material || null;
    if ((nextMaterial && nextMaterial.id) !== (material && material.id)) reset();
    setMaterial(nextMaterial);
    setOpen(true);
    if (opts.prompt) setInput(opts.prompt);
  }, [material, reset]);

  const send = async (text) => {
    const content = (text ?? input).trim();
    if (!content || streaming) return;
    setInput('');
    setError(null);

    const history = [...messages, { role: 'user', content }];
    setMessages([...history, { role: 'assistant', content: '' }]);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let received = '';

    try {
      await api.stream('/ai/chat', {
        messages: history,
        ...(material ? { material_id: material.id } : {}),
      }, {
        signal: controller.signal,
        onEvent: (event, data) => {
          if (event === 'delta') {
            received += data.text;
            setMessages([...history, { role: 'assistant', content: received }]);
          } else if (event === 'error') {
            setError(data.message);
          }
        },
      });
    } catch (err) {
      if (err.name !== 'AbortError') setError(err.message);
    } finally {
      setStreaming(false);
      abortRef.current = null;
      // A failed turn is removed so the conversation stays valid (it must
      // alternate and end with an answer before the next question).
      if (!received) setMessages(history.slice(0, -1));
      api.get('/ai/status').then(setStatus).catch(() => {});
    }
  };

  const starters = hasRole('student') ? STARTERS.student
    : hasRole('faculty', 'hod') ? STARTERS.faculty : STARTERS.default;

  const value = useMemo(() => ({
    available: allowed && !!status && status.available,
    status,
    open,
  }), [allowed, status, open]);

  return (
    <AIContext.Provider value={value}>
      {children}

      {value.available && !isOpen && (
        <button
          type="button"
          onClick={() => open()}
          className="group fixed bottom-5 right-5 z-30 flex items-center gap-2 rounded-full ai-surface-animated px-4 py-3 text-sm font-semibold shadow-pop transition duration-300 hover:scale-[1.04] active:scale-95"
          aria-label="Open Astra AI assistant"
        >
          <span className="relative flex h-4 w-4 items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-white/50 animate-pulse-ring" aria-hidden />
            <Sparkles className="relative h-4 w-4 transition-transform duration-500 group-hover:rotate-90" aria-hidden />
          </span>
          Ask Astra AI
        </button>
      )}

      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-ink-950/40 backdrop-blur-[2px] sm:bg-transparent sm:backdrop-blur-0" onClick={() => setOpen(false)} aria-hidden />
          <aside
            role="dialog"
            aria-label="Astra AI assistant"
            className="relative flex h-full w-full max-w-md flex-col border-l border-ink-200 bg-white shadow-pop animate-slide-in-right dark:border-ink-800 dark:bg-ink-900"
          >
            <header className="flex items-center gap-3 border-b border-ink-200 ai-surface-animated px-4 py-3 dark:border-ink-800">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-white/20 text-sm" aria-hidden><Sparkles className="h-4 w-4" /></span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Astra AI</p>
                <p className="truncate text-[11px] text-white/80">
                  {material ? `Asking about: ${material.title}` : 'Your academic assistant'}
                </p>
              </div>
              {messages.length > 0 && (
                <button type="button" onClick={reset} className="rounded-md px-2 py-1 text-xs text-white/85 hover:bg-white/15">New chat</button>
              )}
              <button type="button" onClick={() => setOpen(false)} className="rounded-md px-2 py-1 text-lg leading-none hover:bg-white/15" aria-label="Close">&times;</button>
            </header>

            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {messages.length === 0 && (
                <div className="py-6 text-center">
                  <p className="text-sm font-medium text-ink-800 dark:text-ink-100">
                    {material ? 'Ask anything about this document.' : `Hi ${user.fullName.split(' ')[0]}, how can I help?`}
                  </p>
                  <p className="mt-1 text-xs text-ink-500">
                    Answers can be wrong — check anything important.
                  </p>
                  <div className="mt-4 flex flex-col gap-2">
                    {(material
                      ? ['Summarise the key points', 'Make 5 practice questions from this', 'Explain the hardest part simply']
                      : starters).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => send(s)}
                          className="rounded-lg border border-ink-200 px-3 py-2 text-left text-sm text-ink-700 transition duration-200 hover:-translate-y-px hover:border-ai-400 hover:bg-ai-500/5 dark:border-ink-700 dark:text-ink-200 dark:hover:bg-ai-500/10"
                        >
                          {s}
                        </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m, idx) => (
                <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[88%] rounded-2xl px-3.5 py-2 ${
                    m.role === 'user'
                      ? 'bg-brand-600 text-sm text-white'
                      : 'bg-ink-100 text-ink-800 dark:bg-ink-850 dark:text-ink-100'
                  }`}
                  >
                    {m.role === 'user'
                      ? <p className="whitespace-pre-wrap text-sm">{m.content}</p>
                      : m.content
                        ? <Markdown text={m.content} />
                        : <span className="flex items-center gap-2 py-1 text-xs text-ink-500"><Spinner className="h-3.5 w-3.5" /> Thinking…</span>}
                  </div>
                </div>
              ))}

              {error && (
                <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">
                  {error}
                </div>
              )}
              <div ref={endRef} />
            </div>

            <form
              onSubmit={(e) => { e.preventDefault(); send(); }}
              className="border-t border-ink-200 p-3 dark:border-ink-800"
            >
              <div className="flex items-end gap-2">
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
                  }}
                  rows={1}
                  placeholder="Ask a question…"
                  className="input max-h-40 min-h-[40px] resize-none"
                />
                {streaming ? (
                  <button type="button" className="btn-secondary" onClick={() => abortRef.current && abortRef.current.abort()}>Stop</button>
                ) : (
                  <button type="submit" className="btn-primary" disabled={!input.trim()}>Send</button>
                )}
              </div>
              {status && status.dailyLimit > 0 && (
                <p className="mt-1.5 text-[11px] text-ink-400">
                  {Math.max(0, status.dailyLimit - status.usedToday)} of {status.dailyLimit} AI requests left today
                </p>
              )}
            </form>
          </aside>
        </div>
      )}
    </AIContext.Provider>
  );
}

export const useAI = () => useContext(AIContext);
