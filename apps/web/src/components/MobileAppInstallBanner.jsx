'use client';

import { useEffect, useState } from 'react';
import { Download, Share, X, Smartphone } from 'lucide-react';

export default function MobileAppInstallBanner() {
  const [visible, setVisible] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isIos, setIsIos] = useState(false);
  const [showIosHint, setShowIosHint] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Registrar SW liviano de la tienda (separado del SW del NOC)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw-store.js', { scope: '/' }).catch(() => {});
    }

    // Ocultar si ya está instalada en modo standalone
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    if (isStandalone) return;

    const ua = window.navigator.userAgent || '';
    const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
    const iosDevice = /iPhone|iPad|iPod/i.test(ua);
    const smallViewport = window.innerWidth < 768;

    if (!mobileUa && !smallViewport) return;

    setIsIos(iosDevice);
    setVisible(true);

    function handleBeforeInstallPrompt(e) {
      e.preventDefault();
      setDeferredPrompt(e);
    }

    function handleAppInstalled() {
      setDeferredPrompt(null);
      setVisible(false);
      setShowIosHint(false);
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  async function handleInstallClick() {
    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice?.outcome === 'accepted') {
          setVisible(false);
        }
        setDeferredPrompt(null);
        return;
      } catch {
        setDeferredPrompt(null);
      }
    }

    // iOS / Safari o navegador móvil sin prompt nativo disponible
    setShowIosHint(true);
  }

  if (!visible) return null;

  return (
    <div className="md:hidden w-full max-w-full bg-[#FFF1E6] border-b border-[#FF6B00]/25">
      <div className="max-w-7xl mx-auto px-3 py-2.5 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#0B1F3A] text-white flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4 text-[#FF6B00]" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="text-xs font-display font-bold text-[#0B1F3A] truncate">
              App Huerta Hogar
            </div>
            <div className="text-[11px] text-[#475569] truncate">
              Acceso rápido desde tu pantalla de inicio
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleInstallClick}
          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FF6B00] hover:bg-[#E55D00] text-white text-xs font-bold shadow-sm transition-colors"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Descargar App</span>
        </button>
      </div>

      {showIosHint && (
        <div className="px-3 pb-2.5">
          <div className="rounded-xl bg-white border border-[#E2E8F0] px-3 py-2 flex items-center justify-between gap-2 text-xs text-[#0B1F3A] shadow-sm">
            <div className="flex items-center gap-2 min-w-0">
              <Share className="w-4 h-4 text-[#FF6B00] shrink-0" />
              <span className="leading-snug">
                {isIos ? (
                  <>
                    Tocá <strong>Compartir</strong> → <strong>Agregar a inicio</strong>
                  </>
                ) : (
                  <>
                    Abrí el menú del navegador (<strong>⋮</strong>) → <strong>Instalar app</strong> o{' '}
                    <strong>Agregar a inicio</strong>
                  </>
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowIosHint(false)}
              aria-label="Cerrar aviso"
              className="p-1 text-slate-400 hover:text-[#0B1F3A] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
