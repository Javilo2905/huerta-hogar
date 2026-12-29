'use client';

import Link from 'next/link';
import { Search, ShoppingCart, MessageCircle } from 'lucide-react';
import HuertaHogarLogo from './HuertaHogarLogo';

export default function Navbar({
  busqueda = '',
  onBusquedaChange = null,
  cartCount = 0,
}) {
  function abrirNora() {
    window.dispatchEvent(new CustomEvent('open-nora-chat', { detail: {} }));
  }

  return (
    <header className="sticky top-0 z-40 w-full max-w-full bg-[#0B1F3A] text-white border-b border-white/10 shadow-sm">
      <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
        <Link href="/" className="min-w-0 shrink">
          <HuertaHogarLogo variant="light" />
        </Link>

        {/* Buscador rápido en header (escritorio) */}
        {onBusquedaChange ? (
          <div className="hidden md:block flex-1 max-w-md relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => onBusquedaChange(e.target.value)}
              placeholder="Buscar heladeras, lavarropas, aires..."
              className="w-full pl-10 pr-4 py-2 rounded-xl bg-white/10 border border-white/15 text-sm text-white placeholder:text-slate-300 focus:bg-white focus:text-[#0F172A] focus:outline-none transition-colors"
            />
          </div>
        ) : (
          <div className="hidden md:flex items-center gap-5 text-sm font-medium text-slate-200">
            <Link href="/#catalogo" className="hover:text-white transition-colors">
              Catálogo
            </Link>
            <Link href="/#envios" className="hover:text-white transition-colors">
              Envíos a todo el país
            </Link>
            <Link href="/#garantia" className="hover:text-white transition-colors">
              Garantía Oficial
            </Link>
          </div>
        )}

        {/* Acciones públicas: Carrito + Nora */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <Link
            href="/#catalogo"
            aria-label="Ver catálogo y carrito"
            className="relative p-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white transition-colors"
          >
            <ShoppingCart className="w-5 h-5" />
            {cartCount > 0 && (
              <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#FF6B00] text-white text-[11px] font-bold flex items-center justify-center">
                {cartCount}
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={abrirNora}
            className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] text-white font-display font-bold text-xs sm:text-sm transition-colors"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Hablar con Nora</span>
            <span className="sm:hidden">Nora</span>
          </button>
        </div>
      </div>
    </header>
  );
}
