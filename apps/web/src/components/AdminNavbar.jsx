'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Smartphone, Image as ImageIcon, BarChart3, LogOut, ExternalLink, MessageCircle, Download } from 'lucide-react';
import HuertaHogarLogo from './HuertaHogarLogo';
import { clearAdminSession } from '../lib/auth';

export default function AdminNavbar({ user }) {
  const pathname = usePathname();
  const router = useRouter();
  const [deferredPrompt, setDeferredPrompt] = useState(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    function handleBeforeInstallPrompt(e) {
      e.preventDefault();
      setDeferredPrompt(e);
    }

    function handleAppInstalled() {
      setDeferredPrompt(null);
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  async function handleInstallNoc() {
    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        setDeferredPrompt(null);
        return;
      } catch {
        setDeferredPrompt(null);
      }
    }

    // Fallback directo: descarga acceso directo Windows (.url) al NOC actual
    const targetPath = pathname && pathname.startsWith('/admin') ? pathname : '/admin/ventas';
    const targetUrl = `${window.location.origin}${targetPath}`;
    const content = `[InternetShortcut]\r\nURL=${targetUrl}\r\n`;
    const blob = new Blob([content], { type: 'application/internet-shortcut;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Huerta Hogar NOC.url';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const items = [
    { href: '/admin/ventas', label: 'Ventas (PWA)', icon: Smartphone, roles: ['vendedor', 'gerente'] },
    { href: '/admin/placas', label: 'Placas 9:16', icon: ImageIcon, roles: ['vendedor', 'gerente'] },
    { href: '/admin/whatsapp', label: 'WhatsApp Nora', icon: MessageCircle, roles: ['vendedor', 'gerente'] },
    { href: '/admin/gerencia', label: 'Gerencia', icon: BarChart3, roles: ['gerente'] },
  ].filter((i) => !user || i.roles.includes(user.role));

  function handleLogout() {
    clearAdminSession();
    router.replace('/admin/login');
  }

  return (
    <header className="sticky top-0 z-40 w-full max-w-full bg-[#0B1F3A] text-white border-b border-white/10">
      <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <HuertaHogarLogo variant="light" compact />
          {user && (
            <span className="hidden sm:inline-block px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] font-bold uppercase tracking-wider text-[#FF6B00]">
              {user.role}
            </span>
          )}
        </div>

        <nav className="flex items-center gap-1 sm:gap-2 overflow-x-auto">
          {items.map((item) => {
            const Icon = item.icon;
            const active = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                  active ? 'bg-[#FF6B00] text-white' : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={handleInstallNoc}
            title="Instalar o descargar acceso directo del NOC para PC"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span className="hidden lg:inline">Descargar NOC para PC</span>
            <span className="lg:hidden">NOC PC</span>
          </button>
          <Link
            href="/"
            className="hidden md:flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/10"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Ver tienda
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-red-600 text-xs font-semibold text-white transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Salir</span>
          </button>
        </div>
      </div>
    </header>
  );
}
