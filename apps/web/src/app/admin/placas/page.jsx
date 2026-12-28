'use client';

import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Copy, Check, MessageCircle } from 'lucide-react';
import AdminGuard from '../../../components/AdminGuard';
import { apiFetch, formatARS, SHORT_DOMAIN } from '../../../lib/api';

export default function GeneradorPlacasPage() {
  const [productos, setProductos] = useState([]);
  const [config, setConfig] = useState({ descuento_contado_pct: 10, cuotas_sin_interes: 6 });
  const [selectedId, setSelectedId] = useState('');
  const [modo, setModo] = useState('contado'); // 'contado' | 'cuotas'
  const [mostrarNora, setMostrarNora] = useState(true);
  const [copiado, setCopiado] = useState(false);
  const canvasRef = useRef(null);

  useEffect(() => {
    Promise.all([apiFetch('/api/productos'), apiFetch('/api/config')])
      .then(([prods, cfg]) => {
        setProductos(prods);
        setConfig(cfg);
        if (prods.length > 0) setSelectedId(prods[0].id);
      })
      .catch(() => {});
  }, []);

  const producto = productos.find((p) => p.id === selectedId) || null;

  useEffect(() => {
    if (!producto || !canvasRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const W = 1080;
    const H = 1920;
    canvas.width = W;
    canvas.height = H;

    let cancelled = false;

    async function renderPlaca() {
      // Fondo base Azul Marino Profundo
      ctx.fillStyle = '#0B1F3A';
      ctx.fillRect(0, 0, W, H);

      // Franja superior Naranja
      ctx.fillStyle = '#FF6B00';
      ctx.fillRect(0, 0, W, 24);

      // Header marca con logo oficial JPG (con fallback vectorial)
      try {
        const logoImg = await loadImage('/assets/logos/huerta-hogar-logo.jpg');
        if (cancelled) return;
        ctx.fillStyle = '#FFFFFF';
        roundRect(ctx, 72, 62, 114, 114, 22);
        ctx.fill();
        ctx.save();
        roundRect(ctx, 78, 68, 102, 102, 16);
        ctx.clip();
        ctx.drawImage(logoImg, 78, 68, 102, 102);
        ctx.restore();
      } catch {
        drawHuertaHogarLogoCanvas(ctx, 72, 64, 1.75);
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 54px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('HUERTA', 208, 122);
      ctx.fillStyle = '#FF6B00';
      ctx.fillText('HOGAR', 448, 122);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '600 28px Inter, sans-serif';
      ctx.fillText('ELECTRODOMÉSTICOS · ENVÍOS A TODO EL PAÍS', 208, 166);

      // Tarjeta blanca central
      ctx.fillStyle = '#FFFFFF';
      roundRect(ctx, 56, 224, W - 112, 1290, 36);
      ctx.fill();

      // Badge superior
      ctx.fillStyle = '#FF6B00';
      roundRect(ctx, 96, 268, 430, 68, 16);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 30px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        modo === 'contado'
          ? `${config.descuento_contado_pct}% OFF CONTADO`
          : `${config.cuotas_sin_interes} CUOTAS SIN INTERÉS`,
        122,
        313
      );

      // Imagen del producto
      try {
        const img = await loadImage(producto.imagen_url);
        if (cancelled) return;
        ctx.save();
        roundRect(ctx, 96, 368, W - 192, 620, 24);
        ctx.clip();
        ctx.drawImage(img, 96, 368, W - 192, 620);
        ctx.restore();
      } catch {
        ctx.fillStyle = '#F1F5F9';
        roundRect(ctx, 96, 368, W - 192, 620, 24);
        ctx.fill();
      }

      // Marca y título
      ctx.fillStyle = '#FF6B00';
      ctx.font = '800 32px Inter, sans-serif';
      ctx.fillText(producto.marca.toUpperCase(), 96, 1052);

      ctx.fillStyle = '#0B1F3A';
      ctx.font = '800 50px "Plus Jakarta Sans", sans-serif';
      wrapText(ctx, producto.nombre, 96, 1118, W - 192, 60, 2);

      // Bloque de precio destacado
      const cuota = Math.round(producto.precio_lista_web / (config.cuotas_sin_interes || 6));
      ctx.fillStyle = '#F7F8FA';
      roundRect(ctx, 96, 1245, W - 192, 225, 24);
      ctx.fill();

      if (modo === 'contado') {
        ctx.fillStyle = '#059669';
        ctx.font = '800 30px Inter, sans-serif';
        ctx.fillText('PRECIO CONTADO / TRANSFERENCIA', 132, 1300);

        ctx.fillStyle = '#0B1F3A';
        ctx.font = '800 84px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(formatARS(producto.precio_contado), 132, 1392);

        ctx.fillStyle = '#475569';
        ctx.font = '600 30px Inter, sans-serif';
        ctx.fillText(
          `Lista: ${formatARS(producto.precio_lista_web)} · ${config.cuotas_sin_interes} cuotas de ${formatARS(cuota)}`,
          132,
          1444
        );
      } else {
        ctx.fillStyle = '#FF6B00';
        ctx.font = '800 32px Inter, sans-serif';
        ctx.fillText(`${config.cuotas_sin_interes} CUOTAS SIN INTERÉS DE`, 132, 1300);

        ctx.fillStyle = '#0B1F3A';
        ctx.font = '800 84px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(formatARS(cuota), 132, 1392);

        ctx.fillStyle = '#475569';
        ctx.font = '600 30px Inter, sans-serif';
        ctx.fillText(
          `Precio Lista: ${formatARS(producto.precio_lista_web)} · Contado: ${formatARS(producto.precio_contado)}`,
          132,
          1444
        );
      }

      // Footer con QR + enlace corto huertahogar.ar/p/[slug]
      const shortUrl = `https://${SHORT_DOMAIN}/p/${producto.slug}`;
      try {
        const qrDataUrl = await QRCode.toDataURL(shortUrl, {
          width: 240,
          margin: 1,
          color: { dark: '#0B1F3A', light: '#FFFFFF' },
        });
        if (cancelled) return;
        const qrImg = await loadImage(qrDataUrl);
        ctx.fillStyle = '#FFFFFF';
        roundRect(ctx, 72, 1576, 256, 256, 20);
        ctx.fill();
        ctx.drawImage(qrImg, 80, 1584, 240, 240);
      } catch {}

      if (mostrarNora) {
        try {
          const noraImg = await loadImage('/assets/avatars/nora-huerta-hogar.jpg');
          if (cancelled) return;
          ctx.save();
          ctx.beginPath();
          ctx.arc(956, 1704, 58, 0, Math.PI * 2);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(noraImg, 898, 1646, 116, 116);
          ctx.restore();
          ctx.strokeStyle = '#FF6B00';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(956, 1704, 58, 0, Math.PI * 2);
          ctx.stroke();
        } catch {}
      }

      ctx.fillStyle = '#FF6B00';
      ctx.font = '800 34px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('COMPRÁ POR WHATSAPP CON NORA', 356, 1650);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 32px Inter, sans-serif';
      ctx.fillText(`${SHORT_DOMAIN}/p/`, 356, 1712);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '600 26px Inter, sans-serif';
      wrapText(ctx, producto.slug, 356, 1758, mostrarNora ? 520 : 640, 34, 2);
    }

    renderPlaca();
    return () => {
      cancelled = true;
    };
  }, [producto, modo, mostrarNora, config]);

  function handleDescargar() {
    if (!canvasRef.current || !producto) return;
    const link = document.createElement('a');
    link.download = `huerta-hogar-${producto.slug}-${modo}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  }

  function handleCopiarTexto() {
    if (!producto) return;
    const cuota = Math.round(producto.precio_lista_web / (config.cuotas_sin_interes || 6));
    const text =
      `*${producto.nombre}* (${producto.marca})\n` +
      `✅ Contado / Transferencia: *${formatARS(producto.precio_contado)}*\n` +
      `💳 Lista: ${formatARS(producto.precio_lista_web)} (${config.cuotas_sin_interes} cuotas de ${formatARS(cuota)})\n` +
      `🚚 Envíos a todo el país\n` +
      `👉 https://${SHORT_DOMAIN}/p/${producto.slug}`;
    navigator.clipboard.writeText(text);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  }

  return (
    <AdminGuard allowedRoles={['vendedor', 'gerente']}>
      <div className="pb-12">
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
        <div className="mb-6">
          <span className="text-xs font-bold uppercase tracking-wider text-[#FF6B00]">
            Generador Estilo Nexativa · 1080×1920 (9:16)
          </span>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[#0B1F3A]">
            Placas Listas para Grupos y Estados de WhatsApp
          </h1>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Controles */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E8F0] p-6 space-y-5">
            <div>
              <label className="block text-sm font-bold text-[#0B1F3A] mb-2">1. Elegí el producto</label>
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="w-full px-3.5 py-3 rounded-xl border border-[#E2E8F0] text-sm bg-white font-medium"
              >
                {productos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.marca} — {p.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-bold text-[#0B1F3A] mb-2">2. ¿Qué precio querés destacar?</label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setModo('contado')}
                  className={`py-3 px-4 rounded-xl text-sm font-bold border transition-colors ${
                    modo === 'contado'
                      ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                      : 'bg-white text-[#0B1F3A] border-[#E2E8F0]'
                  }`}
                >
                  Precio Contado
                </button>
                <button
                  type="button"
                  onClick={() => setModo('cuotas')}
                  className={`py-3 px-4 rounded-xl text-sm font-bold border transition-colors ${
                    modo === 'cuotas'
                      ? 'bg-[#FF6B00] text-white border-[#FF6B00]'
                      : 'bg-white text-[#0B1F3A] border-[#E2E8F0]'
                  }`}
                >
                  Cuotas Sin Interés
                </button>
              </div>
            </div>

            {/* Toggle sello de Nora */}
            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] cursor-pointer">
              <div className="flex items-center gap-3">
                <img
                  src="/assets/avatars/nora-huerta-hogar.jpg"
                  alt="Nora"
                  className="w-10 h-10 rounded-full object-cover border-2 border-[#FF6B00]"
                />
                <div>
                  <div className="text-sm font-bold text-[#0B1F3A]">Incluir sello de Nora</div>
                  <div className="text-xs text-[#475569]">Agrega la foto de Nora en el pie de la placa</div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={mostrarNora}
                onChange={(e) => setMostrarNora(e.target.checked)}
                className="w-5 h-5 accent-[#FF6B00]"
              />
            </label>

            {producto && (
              <div className="p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] text-xs text-[#475569] space-y-1">
                <div>
                  Enlace corto incluido en QR: <strong className="text-[#0B1F3A]">{SHORT_DOMAIN}/p/{producto.slug}</strong>
                </div>
                <div>Resolución de exportación: 1080 × 1920 px (PNG HD)</div>
              </div>
            )}

            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={handleDescargar}
                className="w-full py-3.5 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] text-white font-display font-bold text-base flex items-center justify-center gap-2"
              >
                <Download className="w-5 h-5" />
                Descargar Placa 9:16 (PNG)
              </button>

              <button
                type="button"
                onClick={handleCopiarTexto}
                className="w-full py-3 rounded-xl bg-[#0B1F3A] hover:bg-[#132F57] text-white font-semibold text-sm flex items-center justify-center gap-2"
              >
                {copiado ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                {copiado ? 'Texto copiado para WhatsApp' : 'Copiar texto para acompañar la placa'}
              </button>
            </div>
          </div>

          {/* Vista previa 9:16 */}
          <div className="lg:col-span-7 flex justify-center">
            <div className="w-full max-w-[360px] bg-white p-3 rounded-3xl border border-[#E2E8F0] shadow-md">
              <canvas ref={canvasRef} className="w-full h-auto rounded-2xl block" />
            </div>
          </div>
        </div>
      </main>
      </div>
    </AdminGuard>
  );
}

function drawHuertaHogarLogoCanvas(ctx, x, y, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Techo naranja
  ctx.strokeStyle = '#FF6B00';
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(8, 28);
  ctx.lineTo(32, 9);
  ctx.lineTo(56, 28);
  ctx.stroke();

  // Chimenea
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(45, 14);
  ctx.lineTo(45, 20);
  ctx.stroke();

  // Ventana de 4 paneles blanca
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(25, 21, 5.5, 5.5);
  ctx.fillRect(33.5, 21, 5.5, 5.5);
  ctx.fillRect(25, 29, 5.5, 5.5);
  ctx.fillRect(33.5, 29, 5.5, 5.5);

  // Carrito blanco
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(12, 36);
  ctx.lineTo(19, 36);
  ctx.lineTo(23.5, 49);
  ctx.lineTo(46.5, 49);
  ctx.lineTo(51, 39);
  ctx.lineTo(23, 39);
  ctx.stroke();

  // Ruedas naranjas
  ctx.fillStyle = '#FF6B00';
  ctx.beginPath();
  ctx.arc(26.5, 55.5, 3.2, 0, Math.PI * 2);
  ctx.arc(43.5, 55.5, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const words = String(text || '').split(' ');
  let line = '';
  let lineCount = 0;

  for (let i = 0; i < words.length; i++) {
    const testLine = line + words[i] + ' ';
    if (ctx.measureText(testLine).width > maxWidth && i > 0) {
      ctx.fillText(line.trim(), x, y + lineCount * lineHeight);
      line = words[i] + ' ';
      lineCount++;
      if (lineCount >= maxLines - 1) break;
    } else {
      line = testLine;
    }
  }
  ctx.fillText(line.trim(), x, y + lineCount * lineHeight);
}
