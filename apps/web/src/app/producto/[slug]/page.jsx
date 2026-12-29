'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Truck, MessageCircle, ShieldCheck, CheckCircle2 } from 'lucide-react';
import Navbar from '../../../components/Navbar';
import Footer from '../../../components/Footer';
import NoraChatWidget from '../../../components/NoraChatWidget';
import { apiFetch, formatARS, simularEnvioPorCP } from '../../../lib/api';

export default function ProductDetailPage() {
  const { slug } = useParams();
  const [producto, setProducto] = useState(null);
  const [config, setConfig] = useState({ descuento_contado_pct: 10, cuotas_sin_interes: 6 });
  const [shippingConfig, setShippingConfig] = useState(null);
  const [cp, setCp] = useState('');
  const [envio, setEnvio] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!slug) return;
    Promise.all([
      apiFetch(`/api/productos/${slug}`),
      apiFetch('/api/config'),
      apiFetch('/api/shipping-config').catch(() => null),
    ])
      .then(([prod, cfg, shp]) => {
        setProducto(prod);
        setConfig(cfg);
        if (shp) setShippingConfig(shp);
      })
      .catch((e) => setError(e.message));
  }, [slug]);

  function handleCalcularEnvio(e) {
    e.preventDefault();
    setEnvio(simularEnvioPorCP(cp, shippingConfig, producto?.precio_contado || 0));
  }

  function abrirNoraConProducto() {
    if (!producto) return;
    window.dispatchEvent(new CustomEvent('open-nora-chat', { detail: { producto, cp } }));
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex flex-col bg-[#F7F8FA]">
      <Navbar />

      <main className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 flex-1">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0B1F3A] hover:text-[#FF6B00] mb-5"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver al catálogo
        </Link>

        {error && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
            {error}
          </div>
        )}

        {!producto && !error && (
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-10 text-center text-[#475569]">
            Cargando producto...
          </div>
        )}

        {producto && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-6">
              <div className="bg-white rounded-2xl border border-[#E2E8F0] overflow-hidden">
                <img
                  src={producto.imagen_url}
                  alt={producto.nombre}
                  className="w-full aspect-square object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-6 flex flex-col gap-5 min-w-0">
              <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#FF6B00]">
                    {producto.marca} · {producto.categoria_nombre}
                  </span>
                  <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">
                    Stock disponible ({producto.stock_actual} u.)
                  </span>
                </div>

                <h1 className="mt-2 font-display font-extrabold text-2xl sm:text-3xl text-[#0B1F3A]">
                  {producto.nombre}
                </h1>
                <p className="mt-3 text-sm text-[#475569] leading-relaxed">{producto.descripcion}</p>

                <div className="mt-6 p-4 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0]">
                  <div className="text-xs font-bold uppercase text-emerald-700">
                    Precio Contado / Transferencia ({config.descuento_contado_pct}% OFF)
                  </div>
                  <div className="font-display font-extrabold text-3xl sm:text-4xl text-[#0B1F3A] mt-1 break-words">
                    {formatARS(producto.precio_contado)}
                  </div>
                  <div className="mt-3 pt-3 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="text-[#475569]">
                      Precio de Lista / Tarjetas: <strong className="text-[#0F172A]">{formatARS(producto.precio_lista_web)}</strong>
                    </span>
                    <span className="font-bold text-[#FF6B00]">
                      {config.cuotas_sin_interes} cuotas sin interés de{' '}
                      {formatARS(Math.round(producto.precio_lista_web / (config.cuotas_sin_interes || 6)))}
                    </span>
                  </div>
                </div>

                {/* Simulador de Envío por CP */}
                <form onSubmit={handleCalcularEnvio} className="mt-5">
                  <label className="block text-sm font-bold text-[#0B1F3A] mb-2">
                    Simulador de Envío por Código Postal
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={8}
                      value={cp}
                      onChange={(e) => setCp(e.target.value)}
                      placeholder="Ej: 1425 (CABA), 1642 (GBA), 5000 (Córdoba)"
                      className="flex-1 min-w-0 px-3.5 sm:px-4 py-2.5 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                    />
                    <button
                      type="submit"
                      className="shrink-0 px-4 sm:px-5 py-2.5 rounded-xl bg-[#0B1F3A] hover:bg-[#132F57] text-white font-semibold text-sm"
                    >
                      Calcular
                    </button>
                  </div>

                  {envio && (
                    <div className="mt-3 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm">
                      <div className="flex items-center gap-2 font-bold text-[#0B1F3A]">
                        <Truck className="w-4 h-4 text-emerald-700" />
                        <span>{envio.zona}</span>
                      </div>
                      <div className="mt-1 text-[#475569] flex items-center justify-between">
                        <span>{envio.demora}</span>
                        <strong className="text-[#0B1F3A]">
                          {envio.gratis ? '¡Envío gratis!' : formatARS(envio.costo)}
                        </strong>
                      </div>
                      {producto && (
                        <div className="mt-1.5 pt-1.5 border-t border-emerald-200/70 text-xs text-[#475569] flex items-center justify-between">
                          <span>Total estimado contado + envío</span>
                          <strong className="text-[#0B1F3A]">
                            {formatARS(Number(producto.precio_contado || 0) + Number(envio.costo || 0))}
                          </strong>
                        </div>
                      )}
                    </div>
                  )}
                </form>

                {/* Botón directo Nora Vendedora */}
                <button
                  type="button"
                  onClick={abrirNoraConProducto}
                  className="mt-6 w-full flex items-center justify-center gap-3 py-3.5 px-5 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] text-white font-display font-bold text-base shadow-sm transition-colors"
                >
                  <img
                    src="/assets/avatars/nora-huerta-hogar.jpg"
                    alt="Nora"
                    className="w-8 h-8 rounded-full object-cover border-2 border-white shrink-0"
                  />
                  <span>Asesorarme y comprar con Nora</span>
                </button>

                <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-[#475569]">
                  <span className="flex items-center gap-1">
                    <ShieldCheck className="w-4 h-4 text-[#0B1F3A]" /> Garantía oficial 12 meses
                  </span>
                  <span className="flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Control de calidad con 2 fotos antes de despachar
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <Footer />
      <NoraChatWidget defaultProduct={producto} />
    </div>
  );
}
