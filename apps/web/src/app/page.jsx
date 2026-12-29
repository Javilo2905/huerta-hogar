'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Search, Truck, ShieldCheck, MessageCircle, Tag, ArrowRight, RefreshCw } from 'lucide-react';
import Navbar from '../components/Navbar';
import MobileAppInstallBanner from '../components/MobileAppInstallBanner';
import Footer from '../components/Footer';
import NoraChatWidget from '../components/NoraChatWidget';
import { apiFetch, formatARS } from '../lib/api';

const CATALOG_CACHE_KEY = 'hh_catalog_cache_v1';
const CATALOG_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function readCatalogCache() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.savedAt || Date.now() - parsed.savedAt > CATALOG_CACHE_TTL_MS) return null;
    if (!Array.isArray(parsed.productos)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCatalogCache(data) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CATALOG_CACHE_KEY,
      JSON.stringify({ ...data, savedAt: Date.now() })
    );
  } catch {
    // ignore storage quota errors
  }
}

export default function StorefrontPage() {
  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [config, setConfig] = useState({ descuento_contado_pct: 10, cuotas_sin_interes: 6 });
  const [categoriaActiva, setCategoriaActiva] = useState('todas');
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [sincronizando, setSincronizando] = useState(false);
  const [errorSync, setErrorSync] = useState(false);

  const cargarCatalogo = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setCargando(true);
    setSincronizando(true);
    setErrorSync(false);
    try {
      const [prods, cats, cfg] = await Promise.all([
        apiFetch('/api/productos', { retries: 2, retryDelayMs: 2000 }),
        apiFetch('/api/categorias', { retries: 2, retryDelayMs: 2000 }),
        apiFetch('/api/config', { retries: 2, retryDelayMs: 2000 }),
      ]);
      setProductos(prods);
      setCategorias(cats);
      setConfig(cfg);
      writeCatalogCache({ productos: prods, categorias: cats, config: cfg });
      setErrorSync(false);
    } catch {
      setErrorSync(true);
    } finally {
      setCargando(false);
      setSincronizando(false);
    }
  }, []);

  useEffect(() => {
    const cached = readCatalogCache();
    if (cached && cached.productos.length > 0) {
      setProductos(cached.productos);
      if (Array.isArray(cached.categorias)) setCategorias(cached.categorias);
      if (cached.config) setConfig(cached.config);
      setCargando(false);
      cargarCatalogo({ silent: true });
    } else {
      cargarCatalogo({ silent: false });
    }
  }, [cargarCatalogo]);

  const filtrados = productos.filter((p) => {
    const matchCat = categoriaActiva === 'todas' || p.categoria_slug === categoriaActiva;
    const term = busqueda.trim().toLowerCase();
    const matchQ =
      !term ||
      p.nombre.toLowerCase().includes(term) ||
      p.marca.toLowerCase().includes(term) ||
      p.categoria_nombre.toLowerCase().includes(term);
    return matchCat && matchQ;
  });

  function consultarConNora(prod) {
    window.dispatchEvent(new CustomEvent('open-nora-chat', { detail: { producto: prod } }));
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex flex-col bg-[#F7F8FA]">
      <Navbar busqueda={busqueda} onBusquedaChange={setBusqueda} />
      <MobileAppInstallBanner />

      {/* Barra de confianza retail */}
      <div className="bg-white border-b border-[#E2E8F0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-[#475569]">
          <div className="flex items-center gap-2 font-medium text-[#0B1F3A]">
            <Tag className="w-4 h-4 text-[#FF6B00]" />
            <span>
              <strong>{config.descuento_contado_pct}% OFF</strong> pagando por Transferencia o Efectivo
            </span>
          </div>
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-[#0B1F3A]" />
              Envíos asegurados a todo el país
            </span>
            <span className="hidden md:flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#0B1F3A]" />
              Garantía oficial de fábrica
            </span>
          </div>
        </div>
      </div>

      {/* Hero compacto + Buscador móvil */}
      <section className="bg-[#0B1F3A] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
          <div className="max-w-3xl">
            <span className="inline-block px-3 py-1 rounded-full bg-[#FF6B00] text-white text-xs font-bold uppercase tracking-wide mb-3">
              huertahogar.com.ar · Buenos Aires
            </span>
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight">
              Electrodomésticos y Línea Blanca al mejor precio de contado
            </h1>
            <p className="mt-2 text-slate-300 text-sm sm:text-base">
              Elegí tu producto, calculá el envío por Código Postal o comprá asistido en vivo con Nora.
            </p>

            <div className="mt-5 relative">
              <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscá heladeras, lavarropas, Whirlpool, Drean, Samsung..."
                className="w-full pl-12 pr-4 py-3.5 rounded-xl bg-white text-[#0F172A] placeholder:text-slate-400 text-sm sm:text-base font-medium shadow-sm focus:outline-none focus:ring-2 focus:ring-[#FF6B00]"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Catálogo y filtros */}
      <main id="catalogo" className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex-1">
        <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-2 mb-6">
          <button
            onClick={() => setCategoriaActiva('todas')}
            className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap border transition-colors ${
              categoriaActiva === 'todas'
                ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                : 'bg-white text-[#0F172A] border-[#E2E8F0] hover:border-[#0B1F3A]'
            }`}
          >
            Todas ({productos.length})
          </button>
          {categorias.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setCategoriaActiva(cat.slug)}
              className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap border transition-colors ${
                categoriaActiva === cat.slug
                  ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                  : 'bg-white text-[#0F172A] border-[#E2E8F0] hover:border-[#0B1F3A]'
              }`}
            >
              {cat.nombre}
            </button>
          ))}
        </div>

        {(sincronizando || errorSync) && (
          <div className="px-4 py-2.5 rounded-xl bg-slate-100 border border-[#E2E8F0] text-[#475569] text-xs sm:text-sm mb-6 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <RefreshCw className={`w-3.5 h-3.5 text-[#0B1F3A] shrink-0 ${sincronizando ? 'animate-spin' : ''}`} />
              {sincronizando
                ? 'Sincronizando catálogo...'
                : productos.length > 0
                  ? 'Mostrando catálogo guardado · No se pudo actualizar en este momento.'
                  : 'Sincronizando catálogo... El servidor está iniciando, podés reintentar en unos segundos.'}
            </span>
            {!sincronizando && (
              <button
                type="button"
                onClick={() => cargarCatalogo({ silent: productos.length > 0 })}
                className="px-3 py-1 rounded-lg bg-[#0B1F3A] hover:bg-[#132F57] text-white text-xs font-semibold transition-colors"
              >
                Reintentar
              </button>
            )}
          </div>
        )}

        {cargando ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((n) => (
              <div key={n} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 h-96 animate-pulse" />
            ))}
          </div>
        ) : filtrados.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-10 text-center">
            <p className="text-[#475569] font-medium">No encontramos productos para tu búsqueda.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtrados.map((prod) => {
              const cuota = Math.round(prod.precio_lista_web / (config.cuotas_sin_interes || 6));
              return (
                <article
                  key={prod.id}
                  className="bg-white rounded-2xl border border-[#E2E8F0] overflow-hidden flex flex-col hover:shadow-md transition-shadow"
                >
                  <Link href={`/producto/${prod.slug}`} className="relative block bg-slate-100 aspect-[4/3] overflow-hidden">
                    <img
                      src={prod.imagen_url}
                      alt={prod.nombre}
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-300"
                    />
                    <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-[#FF6B00] text-white text-xs font-bold">
                      {config.descuento_contado_pct}% OFF CONTADO
                    </span>
                    <span className="absolute top-3 right-3 px-2.5 py-1 rounded-md bg-[#0B1F3A]/90 text-white text-xs font-semibold">
                      {prod.marca}
                    </span>
                  </Link>

                  <div className="p-5 flex-1 flex flex-col">
                    <span className="text-xs font-semibold text-[#475569] uppercase tracking-wide">
                      {prod.categoria_nombre}
                    </span>
                    <Link
                      href={`/producto/${prod.slug}`}
                      className="mt-1 font-display font-bold text-lg text-[#0B1F3A] hover:text-[#FF6B00] transition-colors line-clamp-2"
                    >
                      {prod.nombre}
                    </Link>

                    <div className="mt-4 pt-4 border-t border-[#E2E8F0]">
                      <div className="text-xs font-semibold text-emerald-700 uppercase">
                        Precio Contado / Transferencia
                      </div>
                      <div className="font-display font-extrabold text-2xl sm:text-3xl text-[#0B1F3A] mt-0.5">
                        {formatARS(prod.precio_contado)}
                      </div>
                      <div className="mt-1.5 text-xs text-[#475569]">
                        Precio de lista: <strong className="text-[#0F172A]">{formatARS(prod.precio_lista_web)}</strong>
                        <span className="block text-[#FF6B00] font-semibold mt-0.5">
                          Hasta {config.cuotas_sin_interes} cuotas sin interés de {formatARS(cuota)}
                        </span>
                      </div>
                    </div>

                    <div className="mt-5 grid grid-cols-2 gap-2">
                      <Link
                        href={`/producto/${prod.slug}`}
                        className="flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2.5 rounded-xl border border-[#0B1F3A] text-[#0B1F3A] font-semibold text-xs sm:text-sm hover:bg-[#0B1F3A] hover:text-white transition-colors"
                      >
                        Ver ficha
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => consultarConNora(prod)}
                        className="flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] text-white font-semibold text-xs sm:text-sm transition-colors"
                      >
                        <MessageCircle className="w-4 h-4 shrink-0" />
                        Con Nora
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      <Footer />
      <NoraChatWidget />
    </div>
  );
}
