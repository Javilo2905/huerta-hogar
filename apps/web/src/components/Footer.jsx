'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Phone, Mail, ExternalLink } from 'lucide-react';
import HuertaHogarLogo from './HuertaHogarLogo';
import { apiFetch } from '../lib/api';

const NEXORA_STORE_URL = 'https://nexora-store-app.vercel.app/?mode=standalone#ecosistema';
const DEFAULT_SETTINGS = {
  sales_phone: '',
  admin_phone: '',
  contact_email: '',
  whatsapp_number: '',
};

export default function Footer() {
  const [qrUrl, setQrUrl] = useState('');
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);

  useEffect(() => {
    QRCode.toDataURL(NEXORA_STORE_URL, {
      width: 112,
      margin: 1,
      color: { dark: '#0B1F3A', light: '#FFFFFF' },
    })
      .then(setQrUrl)
      .catch(() => {});

    apiFetch('/api/settings')
      .then((data) => {
        if (data) setSettings((prev) => ({ ...prev, ...data }));
      })
      .catch(() => {});
  }, []);

  const salesTel = settings.sales_phone.replace(/[^\d+]/g, '');
  const adminTel = settings.admin_phone.replace(/[^\d+]/g, '');

  return (
    <footer id="public-footer" className="w-full max-w-full bg-white border-t border-[#E2E8F0] mt-12 overflow-x-clip">
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 md:grid-cols-12 gap-8">
        <div className="md:col-span-4">
          <HuertaHogarLogo variant="dark" />
          <p className="mt-3 text-sm text-[#475569] leading-relaxed">
            Tienda especialista en electrodomésticos y línea blanca en Buenos Aires con envíos asegurados a CABA, GBA y todo el país.
          </p>
        </div>

        <div id="envios" className="md:col-span-3">
          <h3 className="font-display font-bold text-sm uppercase tracking-wider text-[#0B1F3A] mb-2.5">
            Envíos y Garantía
          </h3>
          <ul className="text-sm text-[#475569] space-y-1.5">
            <li>• Envíos coordinados en CABA y GBA</li>
            <li>• Expresos asegurados a todo el interior</li>
            <li>• Garantía oficial de fábrica de 12 meses</li>
            <li>• Emitimos Factura A y Factura B</li>
          </ul>
        </div>

        <div id="garantia" className="md:col-span-3">
          <h3 className="font-display font-bold text-sm uppercase tracking-wider text-[#0B1F3A] mb-2.5">
            Contacto Directo
          </h3>
          {settings.sales_phone || settings.admin_phone || settings.contact_email ? (
            <ul className="text-sm text-[#475569] space-y-2">
              {settings.sales_phone && (
                <li>
                  <a
                    href={`tel:${salesTel}`}
                    className="inline-flex items-center gap-2 hover:text-[#FF6B00] transition-colors"
                  >
                    <Phone className="w-4 h-4 text-[#FF6B00] shrink-0" />
                    <span>
                      <strong className="text-[#0B1F3A]">Ventas y soporte:</strong> {settings.sales_phone}
                    </span>
                  </a>
                </li>
              )}
              {settings.admin_phone && (
                <li>
                  <a
                    href={`tel:${adminTel}`}
                    className="inline-flex items-center gap-2 hover:text-[#FF6B00] transition-colors"
                  >
                    <Phone className="w-4 h-4 text-[#0B1F3A] shrink-0" />
                    <span>
                      <strong className="text-[#0B1F3A]">Administración:</strong> {settings.admin_phone}
                    </span>
                  </a>
                </li>
              )}
              {settings.contact_email && (
                <li>
                  <a
                    href={`mailto:${settings.contact_email}`}
                    className="inline-flex items-center gap-2 max-w-full hover:text-[#FF6B00] transition-colors"
                  >
                    <Mail className="w-4 h-4 text-[#0B1F3A] shrink-0" />
                    <span className="break-all">{settings.contact_email}</span>
                  </a>
                </li>
              )}
            </ul>
          ) : (
            <p className="text-sm text-[#64748B]">
              Escribinos a través del chat de Nora para asesoramiento y compras.
            </p>
          )}
        </div>

        {/* QR Nexora Store */}
        <div className="md:col-span-2 flex flex-col items-center md:items-end justify-between">
          <a
            href={NEXORA_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex flex-col items-center p-2.5 rounded-2xl border border-[#E2E8F0] bg-[#F7F8FA] hover:border-[#FF6B00] transition-colors max-w-full"
          >
            {qrUrl ? (
              <img
                src={qrUrl}
                alt="QR Nexora Store Ecosistema"
                width={96}
                height={96}
                className="w-24 h-24 rounded-lg bg-white p-1"
              />
            ) : (
              <div className="w-24 h-24 rounded-lg bg-slate-200 animate-pulse" />
            )}
            <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-[#0B1F3A] group-hover:text-[#FF6B00] text-center">
              Nexora Store · Ecosistema
              <ExternalLink className="w-3 h-3 shrink-0" />
            </span>
          </a>
        </div>
      </div>

      {/* Bloque inferior institucional con margen extra para no superponerse con Nora */}
      <div className="border-t border-[#E2E8F0] bg-[#F7F8FA]">
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 sm:pb-20 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#475569] text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1 max-w-full">
            <span className="font-semibold text-[#0B1F3A] break-words">
              Huerta Hogar (huertahogar.com.ar · huertahogar.ar)
            </span>
            {settings.contact_email && (
              <>
                <span className="hidden sm:inline text-slate-300">|</span>
                <a
                  href={`mailto:${settings.contact_email}`}
                  className="hover:text-[#FF6B00] font-medium transition-colors break-all"
                >
                  {settings.contact_email}
                </a>
              </>
            )}
          </div>
          <div className="text-center sm:text-right text-[#64748B] break-words">
            © 2026 Nexora One · Asistente Nora — Todos los derechos reservados.
          </div>
        </div>
      </div>
    </footer>
  );
}
