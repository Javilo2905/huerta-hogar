'use client';

import { useEffect, useRef, useState } from 'react';
import { MessageCircle, X, Send, CheckCircle2, Sparkles, RefreshCw } from 'lucide-react';
import { apiFetch, buildNoraWhatsAppUrl, formatARS } from '../lib/api';

const NORA_CACHE_KEY = 'hh_nora_chat_v1';
const NORA_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const INITIAL_NORA_MESSAGES = [
  {
    role: 'nora',
    text: '¡Hola! Soy **Nora**, tu asesora de ventas en **Huerta Hogar** 👋\nContame qué electrodoméstico buscás o pasame tu **Código Postal** y te armo el mejor precio contado o en cuotas.',
    quickReplies: ['Heladera No Frost', 'Lavarropas Inverter', 'Aire Split 3500W', '¿Cómo son los envíos?'],
  },
];

function readNoraCache() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(NORA_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.savedAt || Date.now() - parsed.savedAt > NORA_CACHE_TTL_MS) return null;
    if (!Array.isArray(parsed.mensajes) || parsed.mensajes.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeNoraCache(data) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      NORA_CACHE_KEY,
      JSON.stringify({ ...data, savedAt: Date.now() })
    );
  } catch {
    // ignore storage errors
  }
}

export default function NoraChatWidget({ defaultProduct = null }) {
  const [abierto, setAbierto] = useState(false);
  const [compactoEnFooter, setCompactoEnFooter] = useState(false);
  const [productoActivo, setProductoActivo] = useState(defaultProduct);
  const [cpActual, setCpActual] = useState('');
  const [input, setInput] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [pedidoCreado, setPedidoCreado] = useState(null);
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [mensajes, setMensajes] = useState(INITIAL_NORA_MESSAGES);

  const scrollRef = useRef(null);

  useEffect(() => {
    const cached = readNoraCache();
    if (cached) {
      setMensajes(cached.mensajes);
      if (cached.cpActual) setCpActual(cached.cpActual);
    }
  }, []);

  useEffect(() => {
    writeNoraCache({ mensajes: mensajes.slice(-30), cpActual });
  }, [mensajes, cpActual]);

  useEffect(() => {
    if (defaultProduct) setProductoActivo(defaultProduct);
  }, [defaultProduct]);

  useEffect(() => {
    apiFetch('/api/settings')
      .then((s) => {
        if (s?.whatsapp_number) setWhatsappNumber(s.whatsapp_number);
      })
      .catch(() => {});
  }, []);

  // Compactar botón flotante cuando el usuario llega al Footer para evitar superposición
  useEffect(() => {
    const footerEl = document.getElementById('public-footer');
    if (!footerEl || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setCompactoEnFooter(Boolean(entry?.isIntersecting)),
      { threshold: 0.1 }
    );
    observer.observe(footerEl);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    function handleOpen(e) {
      const detail = e.detail || {};
      setAbierto(true);
      if (detail.producto) {
        setProductoActivo(detail.producto);
        if (detail.cp) setCpActual(detail.cp);
        enviarMensaje(`Quiero asesoramiento por ${detail.producto.nombre}`, detail.producto, detail.cp || '');
      }
    }
    window.addEventListener('open-nora-chat', handleOpen);
    return () => window.removeEventListener('open-nora-chat', handleOpen);
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [mensajes, abierto]);

  async function enviarMensaje(textoForzado = null, prodOverride = null, cpOverride = null, { skipUserBubble = false } = {}) {
    const text = String(textoForzado ?? input).trim();
    if (!text || enviando) return;

    const prod = prodOverride ?? productoActivo;
    const cp = cpOverride ?? cpActual;
    const cpMatch = text.match(/\b(\d{4})\b/);
    const nextCp = cpMatch ? cpMatch[1] : cp;
    if (nextCp) setCpActual(nextCp);

    if (!skipUserBubble) {
      setInput('');
      setMensajes((prev) => [...prev, { role: 'user', text }]);
    } else {
      setMensajes((prev) => prev.filter((m) => !m.retryText));
    }
    setEnviando(true);

    try {
      const res = await apiFetch('/api/nora/chat', {
        method: 'POST',
        retries: 1,
        retryDelayMs: 2000,
        body: JSON.stringify({
          message: text,
          productSlug: prod?.slug || null,
          cp: nextCp,
        }),
      });

      if (res.recommendedProduct) {
        setProductoActivo(res.recommendedProduct);
      }
      if (res.shippingEstimate?.cp) {
        setCpActual(res.shippingEstimate.cp);
      }

      setMensajes((prev) => [
        ...prev,
        {
          role: 'nora',
          text: res.reply,
          quickReplies: res.quickReplies || [],
          recommendedProduct: res.recommendedProduct || prod,
          shippingEstimate: res.shippingEstimate || null,
          readyToClose: Boolean(res.readyToClose),
        },
      ]);
    } catch {
      setMensajes((prev) => [
        ...prev,
        {
          role: 'nora',
          text: 'Tuve un microcorte de conexión, pero no perdí tu consulta. Podés reintentar ahora o seguir directo conmigo por WhatsApp.',
          retryText: text,
          readyToClose: Boolean(prod),
        },
      ]);
    } finally {
      setEnviando(false);
    }
  }

  async function handleConfirmarPedido(prod) {
    if (!prod || confirmando) return;
    setConfirmando(true);
    try {
      const pedido = await apiFetch('/api/pedidos', {
        method: 'POST',
        body: JSON.stringify({
          producto_id: prod.id,
          cantidad: 1,
          cliente_cp: cpActual,
          medio_pago: 'transferencia',
          canal: 'whatsapp',
        }),
      });
      setPedidoCreado(pedido);
      setMensajes((prev) => [
        ...prev,
        {
          role: 'nora',
          text: `¡Listo! Reservé tu pedido **${pedido.codigo}** por **${formatARS(pedido.total)}** (pendiente de pago). Tocá **"Seguir por WhatsApp con Nora"** para pasarte el CBU/Alias o link de pago y coordinar la entrega.`,
          recommendedProduct: prod,
          readyToClose: true,
        },
      ]);
    } catch (e) {
      setMensajes((prev) => [
        ...prev,
        { role: 'nora', text: `No pude registrar la reserva (${e.message}). Seguimos por WhatsApp y te lo resuelvo ya mismo.` },
      ]);
    } finally {
      setConfirmando(false);
    }
  }

  return (
    <>
      {/* Botón flotante (se compacta a avatar circular en la zona del footer) */}
      {!abierto && (
        <button
          type="button"
          onClick={() => setAbierto(true)}
          aria-label="Asesorarme con Nora"
          className={`fixed bottom-4 right-4 z-50 max-w-[calc(100vw-2rem)] flex items-center rounded-full bg-[#FF6B00] hover:bg-[#E55D00] text-white font-display font-bold text-xs sm:text-sm shadow-xl transition-all duration-200 hover:scale-105 ${
            compactoEnFooter ? 'p-1.5' : 'gap-2 sm:gap-2.5 pl-2 pr-4 sm:pl-2.5 sm:pr-5 py-2 sm:py-2.5'
          }`}
        >
          <div className="relative shrink-0">
            <img
              src="/assets/avatars/nora-huerta-hogar.jpg"
              alt="Nora — Asesora de Huerta Hogar"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover border-2 border-white"
            />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 border border-white absolute bottom-0 right-0" />
          </div>
          {!compactoEnFooter && <span className="truncate">Asesorarme con Nora</span>}
        </button>
      )}

      {/* Ventana de Chat */}
      {abierto && (
        <div className="fixed bottom-3 right-3 sm:bottom-4 sm:right-4 z-50 w-[calc(100vw-1.5rem)] max-w-sm sm:w-[390px] h-[540px] max-h-[82dvh] bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden">
          {/* Header Nora */}
          <div className="bg-[#0B1F3A] text-white px-4 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="relative shrink-0">
                <img
                  src="/assets/avatars/nora-huerta-hogar.jpg"
                  alt="Nora — Asesora de Ventas"
                  className="w-10 h-10 rounded-full object-cover border-2 border-[#FF6B00]"
                />
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 border border-[#0B1F3A] absolute bottom-0 right-0" />
              </div>
              <div>
                <div className="font-display font-bold text-sm flex items-center gap-1.5">
                  Nora · Huerta Hogar
                  <Sparkles className="w-3.5 h-3.5 text-[#FF6B00]" />
                </div>
                <div className="text-[11px] text-emerald-300 font-medium">
                  En línea · Asesora de Ventas
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAbierto(false)}
              aria-label="Cerrar chat de Nora"
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Mensajes */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F7F8FA]">
            {mensajes.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-line leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#0B1F3A] text-white rounded-br-sm'
                      : 'bg-white text-[#0F172A] border border-[#E2E8F0] rounded-bl-sm shadow-sm'
                  }`}
                >
                  {m.text.replace(/\*\*/g, '')}
                </div>

                {/* Reintentar mensaje ante error transitorio sin perder el texto */}
                {m.role === 'nora' && m.retryText && idx === mensajes.length - 1 && (
                  <div className="mt-2 w-full max-w-[88%]">
                    <button
                      type="button"
                      disabled={enviando}
                      onClick={() => enviarMensaje(m.retryText, null, null, { skipUserBubble: true })}
                      className="w-full py-2 px-3 rounded-xl bg-[#0B1F3A] hover:bg-[#132F57] disabled:bg-slate-300 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reintentar consulta
                    </button>
                  </div>
                )}

                {/* Botones de cierre de venta */}
                {m.role === 'nora' && m.readyToClose && (m.recommendedProduct || productoActivo) && (
                  <div className="mt-2 w-full max-w-[88%] space-y-1.5">
                    {!pedidoCreado && (
                      <button
                        type="button"
                        disabled={confirmando}
                        onClick={() => handleConfirmarPedido(m.recommendedProduct || productoActivo)}
                        className="w-full py-2.5 px-3 rounded-xl bg-[#0B1F3A] hover:bg-[#132F57] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        {confirmando ? 'Registrando reserva...' : 'Confirmar pedido ahora'}
                      </button>
                    )}
                    {buildNoraWhatsAppUrl(m.recommendedProduct || productoActivo, cpActual, whatsappNumber) && (
                      <a
                        href={buildNoraWhatsAppUrl(m.recommendedProduct || productoActivo, cpActual, whatsappNumber)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2.5 px-3 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle className="w-4 h-4" />
                        Seguir por WhatsApp con Nora
                      </a>
                    )}
                  </div>
                )}

                {/* Quick replies */}
                {m.role === 'nora' && m.quickReplies && m.quickReplies.length > 0 && idx === mensajes.length - 1 && (
                  <div className="mt-2 flex flex-wrap gap-1.5 max-w-[92%]">
                    {m.quickReplies.map((qr) => (
                      <button
                        key={qr}
                        type="button"
                        onClick={() => enviarMensaje(qr)}
                        className="px-2.5 py-1 rounded-full bg-white border border-[#E2E8F0] hover:border-[#FF6B00] text-[11px] font-semibold text-[#0B1F3A]"
                      >
                        {qr}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {enviando && (
              <div className="text-xs text-[#475569] italic">Nora está consultando stock y precios...</div>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              enviarMensaje();
            }}
            className="p-3 bg-white border-t border-[#E2E8F0] flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Escribí tu consulta o Código Postal..."
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            />
            <button
              type="submit"
              disabled={enviando || !input.trim()}
              className="shrink-0 p-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] disabled:bg-slate-300 text-white"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
