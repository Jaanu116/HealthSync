import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  MessageSquare,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import { ChatMessage } from '../types/healthsync';

interface AiAssistantWidgetProps {
  isOpen: boolean;
  onToggle: (open: boolean) => void;
}

const STARTER_PROMPTS = [
  'Find a cardiologist near me',
  'How do I search for nearby clinics?',
  'How do I book an appointment?',
  'How do I cancel a booked visit?',
];

export const AiAssistantWidget: React.FC<AiAssistantWidgetProps> = ({
  isOpen,
  onToggle,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-msg',
      role: 'assistant',
      text: 'Hello! I am the HealthSync Scheduling Assistant. I can help you find fictional specialists, check how time slots work, or manage appointments. I do not diagnose conditions or recommend medications.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || sending) {
      return;
    }

    setErrorBanner(null);
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (auth.currentUser) {
        try {
          const token = await auth.currentUser.getIdToken();
          headers.Authorization = `Bearer ${token}`;
        } catch {
          // Proceed without bearer token; server falls back to IP rate limiting
        }
      }

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: trimmed,
          history: messages
            .filter((m) => m.id !== 'welcome-msg')
            .map((m) => ({ role: m.role, text: m.text })),
        }),
      });

      const rawBody = await response.text();
      let data: { reply?: string; error?: string } = {};
      if (rawBody) {
        try {
          data = JSON.parse(rawBody) as { reply?: string; error?: string };
        } catch {
          data = {};
        }
      }

      if (!response.ok || !data.reply) {
        setErrorBanner(
          data.error ||
            `Unable to reach the scheduling assistant (HTTP ${response.status}). Please try again shortly.`
        );
        return;
      }

      const assistantMsg: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        text: data.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch {
      setErrorBanner('Network error while contacting the scheduling assistant.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div className="fixed bottom-4 right-4 z-40">
      {!isOpen ? (
        <button
          type="button"
          onClick={() => onToggle(true)}
          aria-label="Open HealthSync AI Scheduling Assistant"
          className="inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-[#0F2942] hover:bg-[#163a5c] rounded-xl shadow-lg border border-slate-700/30 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2"
        >
          <MessageSquare className="w-4 h-4 text-teal-300" />
          <span className="whitespace-nowrap">Scheduling Assistant</span>
        </button>
      ) : (
        <aside
          aria-label="HealthSync AI Scheduling Assistant"
          className="w-[calc(100vw-2rem)] sm:w-96 h-[520px] max-h-[80vh] bg-white border border-slate-200 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="bg-[#0F2942] text-white px-4 py-3.5 flex items-center justify-between gap-3 shrink-0">
            <div>
              <h2 className="text-sm font-semibold">HealthSync Assistant</h2>
              <p className="text-[11px] text-teal-200">
                Appointment & Directory Guide
              </p>
            </div>
            <button
              type="button"
              onClick={() => onToggle(false)}
              aria-label="Close assistant"
              className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Safety Boundary Notice */}
          <div className="bg-slate-50 border-b border-slate-200 px-3.5 py-2 flex items-start gap-2 text-[11px] text-slate-600 shrink-0">
            <ShieldAlert className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
            <span>
              Guidance only — does not diagnose conditions or recommend medicines. Do not share real medical data.
            </span>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-[#0F2942] text-white'
                      : 'bg-slate-100 text-slate-800 border border-slate-200'
                  }`}
                >
                  {msg.text}
                </div>
                <span className="text-[10px] text-slate-400 mt-1 px-1 tabular-nums">
                  {msg.timestamp}
                </span>
              </div>
            ))}

            {sending && (
              <div className="flex items-start">
                <div className="bg-slate-100 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-600 inline-flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                  <span>Assistant is responding...</span>
                </div>
              </div>
            )}

            {errorBanner && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorBanner}</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Quick Starter Prompts */}
          {messages.length <= 2 && (
            <div className="px-3.5 py-2 border-t border-slate-100 bg-slate-50 flex flex-wrap gap-1.5 shrink-0">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={sending}
                  onClick={() => void sendMessage(prompt)}
                  className="px-2.5 py-1 text-[11px] font-medium text-[#0F2942] bg-white border border-slate-200 hover:border-teal-600 rounded-md transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="p-3 border-t border-slate-200 bg-white flex items-center gap-2 shrink-0"
          >
            <label htmlFor="assistant-chat-input" className="sr-only">
              Ask about booking or finding doctors
            </label>
            <input
              id="assistant-chat-input"
              type="text"
              maxLength={600}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask how to find doctors or book..."
              className="flex-1 px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="p-2.5 text-white bg-[#0F2942] hover:bg-[#163a5c] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      )}
    </div>
  );
};
