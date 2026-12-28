'use client';

import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Users,
  Send,
  Lightbulb,
  CheckCircle2,
  Clock,
  MessageSquare,
  QrCode,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import AdminGuard from '../../../components/AdminGuard';
import WhatsappAutoScheduler from '../../../components/WhatsappAutoScheduler';
import { apiFetch, formatARS, SHORT_DOMAIN } from '../../../lib/api';

const TIPS_PRESETS = [
  {
    titulo: 'Ahorro energético Inverter',
    texto: '💡 Tip Huerta Hogar: Un aire o lavarropas Inverter reduce hasta un 35% el consumo eléctrico mensual. Consultale a Nora por modelos en stock con 10% OFF contado.',
  },
  {
    titulo: 'Control de calidad con 2 fotos',
    texto: '📸 Antes de despachar tu electrodoméstico te enviamos 2 fotos reales del equipo y su embalaje. Comprás con tranquilidad total desde cualquier punto del país.',
  },
];

export default function AdminWhatsAppNoraPage() {
  const [status, setStatus] = useState(null);
  const [groups, setGroups] = useState([]);
  const [productos, setProductos] = useState([]);
  const [selectedGroups, setSelectedGroups] = useState([]);
  const [selectedProdId, setSelectedProdId] = useState('');
  const [modoOferta, setModoOferta] = useState('contado');
  const [tipTitulo, setTipTitulo] = useState(TIPS_PRESETS[0].titulo);
  const [tipTexto, setTipTexto] = useState(TIPS_PRESETS[0].texto);
  const [mensaje, setMensaje] = useState('');
  const [error, setError] = useState('');
  const [pairingLoading, setPairingLoading] = useState(false);

  async function cargar() {
    try {
      const [st, grps, prods] = await Promise.all([
        apiFetch('/api/whatsapp/status'),
        apiFetch('/api/whatsapp/groups'),
        apiFetch('/api/productos'),
      ]);
      setStatus(st);
      setGroups(grps);
      setProductos(prods);
      if (selectedGroups.length === 0 && grps.length > 0) {
        setSelectedGroups(grps.map((g) => g.id));
      }
      if (!selectedProdId && prods.length > 0) {
        setSelectedProdId(prods[0].id);
      }
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    cargar();
  }, []);

  // Polling automático cada 3s mientras está generando QR o esperando escaneo
  useEffect(() => {
    if (!status || (status.status !== 'connecting' && status.status !== 'qr_ready')) return;
    const timer = setInterval(async () => {
      try {
        const st = await apiFetch('/api/whatsapp/status');
        setStatus(st);
        if (st.connected) {
          const grps = await apiFetch('/api/whatsapp/groups');
          setGroups(grps);
          setSelectedGroups(grps.map((g) => g.id));
          setMensaje(`WhatsApp vinculado correctamente (+${st.phone || 'línea activa'}).`);
        }
      } catch {
        // ignore transient poll errors
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [status?.status]);

  async function handleConnect() {
    setPairingLoading(true);
    setError('');
    setMensaje('');
    try {
      const st = await apiFetch('/api/whatsapp/connect', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setStatus(st);
      if (st?.lastError) setError(st.lastError);
      if (st.connected) {
        const grps = await apiFetch('/api/whatsapp/groups');
        setGroups(grps);
        setSelectedGroups(grps.map((g) => g.id));
        setMensaje(`WhatsApp conectado (+${st.phone || 'línea activa'}).`);
      }
    } catch (e) {
      setError(e.message || 'No se pudo iniciar la vinculación con QR');
    } finally {
      setPairingLoading(false);
    }
  }

  async function handleLogout() {
    if (!window.confirm('¿Desvincular este número de WhatsApp para conectar otro?')) return;
    setPairingLoading(true);
    setError('');
    setMensaje('');
    try {
      const st = await apiFetch('/api/whatsapp/logout', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setStatus(st);
      setGroups([]);
      setSelectedGroups([]);
      setMensaje('Número desvinculado. Hacé clic en "Vincular con QR" para conectar una nueva línea.');
    } catch (e) {
      setError(e.message || 'No se pudo desvincular');
    } finally {
      setPairingLoading(false);
    }
  }

  function toggleGroup(id) {
    setSelectedGroups((prev) =>
      prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]
    );
  }

  async function handleEnviarOferta() {
    const prod = productos.find((p) => p.id === selectedProdId);
    if (!prod) return;
    if (!window.confirm(`¿Confirmás enviar la placa 9:16 de "${prod.nombre}" a ${selectedGroups.length} grupo(s)?`)) {
      return;
    }
    setError('');
    setMensaje('');
    try {
      const res = await apiFetch('/api/whatsapp/send-offer', {
        method: 'POST',
        body: JSON.stringify({
          producto_id: selectedProdId,
          group_ids: selectedGroups,
          modo: modoOferta,
        }),
      });
      setMensaje(`Oferta enviada a ${res.entry.grupos} grupo(s): ${res.entry.shortUrl}`);
      cargar();
    } catch (e) {
      setError(e.message);
    }
  }

  async function handleEnviarTip() {
    if (!window.confirm(`¿Confirmás enviar este tip a ${selectedGroups.length} grupo(s)?`)) {
      return;
    }
    setError('');
    setMensaje('');
    try {
      const res = await apiFetch('/api/whatsapp/tips', {
        method: 'POST',
        body: JSON.stringify({
          titulo: tipTitulo,
          texto: tipTexto,
          group_ids: selectedGroups,
        }),
      });
      setMensaje(`Tip "${res.entry.titulo}" enviado a ${res.entry.grupos} grupo(s).`);
      cargar();
    } catch (e) {
      setError(e.message);
    }
  }

  const prodActual = productos.find((p) => p.id === selectedProdId);

  return (
    <AdminGuard allowedRoles={['vendedor', 'gerente']}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6 pb-12">
        {/* Cabecera Nora */}
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src="/assets/avatars/nora-huerta-hogar.jpg"
              alt="Nora WhatsApp"
              className="w-14 h-14 rounded-full object-cover border-2 border-[#FF6B00] shrink-0"
            />
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#FF6B00]">
                Nora Market · Consola WhatsApp
              </span>
              <h1 className="font-display font-extrabold text-2xl text-[#0B1F3A]">
                Panel de WhatsApp de Nora
              </h1>
            </div>
          </div>

          {status && (
            <div className="flex flex-wrap items-center gap-2">
              {status.connected ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                  <CheckCircle2 className="w-4 h-4" />
                  Conectado {status.phone ? `· +${status.phone}` : ''}
                </span>
              ) : status.status === 'qr_ready' || status.status === 'connecting' ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  Esperando escaneo QR...
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold">
                  Desconectado
                </span>
              )}

              {!status.connected ? (
                <button
                  type="button"
                  disabled={pairingLoading}
                  onClick={handleConnect}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] disabled:bg-slate-300 text-white text-xs font-bold"
                >
                  <QrCode className="w-4 h-4" />
                  {pairingLoading ? 'Generando QR...' : 'Vincular con QR'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={pairingLoading}
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-red-200 hover:bg-red-50 text-red-700 text-xs font-bold"
                >
                  <LogOut className="w-4 h-4" />
                  Desvincular / Cambiar número
                </button>
              )}
            </div>
          )}
        </div>

        {/* Tarjeta de pareo QR en vivo */}
        {status && !status.connected && (status.qrDataUrl || status.status === 'connecting') && (
          <div className="bg-white rounded-2xl border-2 border-[#FF6B00] p-6 flex flex-col sm:flex-row items-center gap-6">
            {status.qrDataUrl ? (
              <img
                src={status.qrDataUrl}
                alt="QR WhatsApp Huerta Hogar"
                className="w-56 h-56 rounded-xl border border-[#E2E8F0] bg-white p-2 shrink-0"
              />
            ) : (
              <div className="w-56 h-56 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] flex items-center justify-center text-xs font-semibold text-[#475569] shrink-0">
                Generando código QR...
              </div>
            )}
            <div className="space-y-2 text-sm text-[#475569]">
              <h2 className="font-display font-bold text-lg text-[#0B1F3A]">
                Escaneá el QR para vincular tu WhatsApp real
              </h2>
              <ol className="list-decimal list-inside space-y-1 text-xs">
                <li>Abrí <strong>WhatsApp</strong> en el teléfono de Huerta Hogar.</li>
                <li>Tocá <strong>Menú (⋮)</strong> o <strong>Configuración → Dispositivos vinculados</strong>.</li>
                <li>Tocá <strong>Vincular un dispositivo</strong> y apuntá la cámara a este código QR.</li>
              </ol>
              <p className="text-xs text-[#64748B] pt-1">
                Esta pantalla se actualiza automáticamente cada 3 segundos hasta confirmar la conexión.
              </p>
            </div>
          </div>
        )}

        {mensaje && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold">
            {mensaje}
          </div>
        )}
        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Columna izquierda: Grupos + Bandeja del día */}
          <div className="lg:col-span-5 space-y-6">
            <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
              <div className="flex items-center gap-2 mb-3">
                <Users className="w-5 h-5 text-[#FF6B00]" />
                <h2 className="font-display font-bold text-base text-[#0B1F3A]">
                  Grupos de Venta ({selectedGroups.length}/{groups.length} seleccionados)
                </h2>
              </div>
              <div className="space-y-2">
                {groups.length === 0 && (
                  <div className="p-3 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] text-xs text-[#64748B]">
                    {status?.connected
                      ? 'No se encontraron grupos en esta cuenta de WhatsApp.'
                      : 'Vinculá tu número con el QR para cargar tus grupos reales de WhatsApp.'}
                  </div>
                )}
                {groups.map((g) => (
                  <label
                    key={g.id}
                    className="flex items-center justify-between p-3 rounded-xl border border-[#E2E8F0] bg-[#F7F8FA] cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={selectedGroups.includes(g.id)}
                        onChange={() => toggleGroup(g.id)}
                        className="w-4 h-4 accent-[#FF6B00]"
                      />
                      <div>
                        <div className="text-sm font-bold text-[#0B1F3A]">{g.nombre}</div>
                        <div className="text-xs text-[#475569]">{g.miembros} miembros activos</div>
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            </section>

            <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
              <div className="flex items-center gap-2 mb-3">
                <MessageSquare className="w-5 h-5 text-[#0B1F3A]" />
                <h2 className="font-display font-bold text-base text-[#0B1F3A]">
                  Bandeja de Consultas del Día
                </h2>
              </div>
              <div className="space-y-3">
                {(status?.inbox || []).length === 0 && (
                  <div className="p-3 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] text-xs text-[#64748B]">
                    {status?.connected
                      ? 'Sin consultas entrantes todavía en esta sesión.'
                      : 'Conectá WhatsApp con el QR para ver consultas reales en vivo.'}
                  </div>
                )}
                {(status?.inbox || []).map((inq) => (
                  <div key={inq.id} className="p-3 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] text-sm">
                    <div className="flex items-center justify-between mb-1">
                      <strong className="text-[#0B1F3A]">{inq.cliente}</strong>
                      <span className="text-[11px] text-[#64748B]">{inq.hace}</span>
                    </div>
                    <p className="text-xs text-[#475569]">{inq.mensaje}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Columna derecha: Disparador de Ofertas + Tips */}
          <div className="lg:col-span-7 space-y-6">
            <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Send className="w-5 h-5 text-[#FF6B00]" />
                  <h2 className="font-display font-bold text-base text-[#0B1F3A]">
                    Disparar Oferta (Placa 9:16 + Link Corto)
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#475569]">
                  <Clock className="w-3.5 h-3.5" /> Cooldown {status?.cooldownSeconds || 15}s
                </span>
              </div>

              {productos.length === 0 ? (
                <p className="text-sm text-[#475569]">No hay productos activos en el catálogo.</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select
                      value={selectedProdId}
                      onChange={(e) => setSelectedProdId(e.target.value)}
                      className="px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm bg-white font-medium"
                    >
                      {productos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.marca} — {p.nombre} ({formatARS(p.precio_contado)})
                        </option>
                      ))}
                    </select>
                    <select
                      value={modoOferta}
                      onChange={(e) => setModoOferta(e.target.value)}
                      className="px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm bg-white font-medium"
                    >
                      <option value="contado">Destacar Precio Contado</option>
                      <option value="cuotas">Destacar Cuotas Sin Interés</option>
                    </select>
                  </div>

                  {prodActual && (
                    <div className="p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] text-xs text-[#475569]">
                      Enlace incluido: <strong className="text-[#0B1F3A]">https://{SHORT_DOMAIN}/p/{prodActual.slug}</strong>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleEnviarOferta}
                    className="w-full py-3 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] text-white font-display font-bold text-sm"
                  >
                    Enviar Oferta a Grupos Seleccionados
                  </button>
                </>
              )}
            </section>

            <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Lightbulb className="w-5 h-5 text-[#0B1F3A]" />
                <h2 className="font-display font-bold text-base text-[#0B1F3A]">
                  Enviar Tip de Compra / Info Útil
                </h2>
              </div>

              <div className="flex flex-wrap gap-2">
                {TIPS_PRESETS.map((t) => (
                  <button
                    key={t.titulo}
                    type="button"
                    onClick={() => {
                      setTipTitulo(t.titulo);
                      setTipTexto(t.texto);
                    }}
                    className="px-3 py-1.5 rounded-full bg-[#F7F8FA] border border-[#E2E8F0] hover:border-[#FF6B00] text-xs font-semibold text-[#0B1F3A]"
                  >
                    {t.titulo}
                  </button>
                ))}
              </div>

              <textarea
                rows={3}
                value={tipTexto}
                onChange={(e) => setTipTexto(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm"
              />

              <button
                type="button"
                onClick={handleEnviarTip}
                className="w-full py-3 rounded-xl bg-[#0B1F3A] hover:bg-[#132F57] text-white font-display font-bold text-sm"
              >
                Enviar Tip a Grupos Seleccionados
              </button>
            </section>
          </div>
        </div>

        {/* Publicación Automática (Modo Nora Market) */}
        <WhatsappAutoScheduler groups={groups} selectedGroups={selectedGroups} />
      </main>
    </AdminGuard>
  );
}
