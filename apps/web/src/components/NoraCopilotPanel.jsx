'use client';

import { useState } from 'react';
import { Sparkles, Send } from 'lucide-react';
import { apiFetch } from '../lib/api';

const QUICK_PROMPTS = [
  'Stock bajo',
  'Alertas de catálogo',
  'Ventas del día',
  'Estado de pedidos',
  '¿Cómo importo un CSV?',
  '¿Cómo creo un operador?',
];

export default function NoraCopilotPanel() {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: 'nora',
      text: 'Soy Nora Copilot conectada en vivo a Neon. Elegí una consulta rápida o buscá por SKU, marca, pedidos o guía de uso.',
    },
  ]);

  async function askCopilot(question) {
    const q = String(question || input).trim();
    if (!q || loading) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setLoading(true);
    try {
      const res = await apiFetch('/api/nora/copilot', {
        method: 'POST',
        body: JSON.stringify({ message: q }),
      });
      setMessages((prev) => [...prev, { role: 'nora', text: res.reply || 'Sin respuesta.' }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'nora', text: `Error al consultar Nora Copilot: ${err.message}` },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-[#FF6B00]" />
          <div>
            <h2 className="font-display font-bold text-base text-[#0B1F3A]">
              Nora Copilot · Asistente Interno del NOC
            </h2>
            <p className="text-xs text-[#475569]">
              Consultá stock, alertas de auditoría, ventas, pedidos o guías del sistema en vivo.
            </p>
          </div>
        </div>
      </div>

      {/* Botones rápidos sugeridos */}
      <div className="flex flex-wrap gap-2">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={loading}
            onClick={() => askCopilot(prompt)}
            className="px-3 py-1.5 rounded-full bg-[#F7F8FA] hover:bg-[#0B1F3A] hover:text-white border border-[#E2E8F0] text-xs font-semibold text-[#0B1F3A] transition-colors disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Historial compacto */}
      <div className="max-h-72 overflow-y-auto rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] p-3.5 space-y-2.5">
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs whitespace-pre-line leading-relaxed ${
                m.role === 'user'
                  ? 'bg-[#0B1F3A] text-white'
                  : 'bg-white border border-[#E2E8F0] text-[#0F172A]'
              }`}
            >
              {m.text.replace(/\*\*/g, '')}
            </div>
          </div>
        ))}
        {loading && (
          <div className="text-xs text-[#64748B] italic">Nora está consultando Neon en vivo...</div>
        )}
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          askCopilot();
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ej: Stock bajo, buscar SKU HH-HEL-001, ventas del día, ¿cómo importo un CSV?"
          className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] disabled:bg-slate-300 text-white font-bold text-xs"
        >
          <Send className="w-4 h-4" />
          Consultar
        </button>
      </form>
    </div>
  );
}
