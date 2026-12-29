'use client';

import { useEffect, useState } from 'react';
import {
  TrendingUp,
  ArrowDownLeft,
  ArrowUpRight,
  AlertTriangle,
  CheckCircle2,
  Package,
  Sliders,
  Phone,
  Truck,
} from 'lucide-react';
import AdminGuard from '../../../components/AdminGuard';
import CatalogImporter from '../../../components/CatalogImporter';
import OperatorsManager from '../../../components/OperatorsManager';
import NoraCopilotPanel from '../../../components/NoraCopilotPanel';
import { apiFetch, formatARS } from '../../../lib/api';
import { getAdminSession } from '../../../lib/auth';

export default function AdminGerenciaPage() {
  const [stock, setStock] = useState(null);
  const [caja, setCaja] = useState(null);
  const [comisiones, setComisiones] = useState(null);
  const [config, setConfig] = useState(null);
  const [settings, setSettings] = useState(null);
  const [shippingConfig, setShippingConfig] = useState(null);
  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [demoSummary, setDemoSummary] = useState(null);
  const [confirmPurgeStep, setConfirmPurgeStep] = useState(0);
  const [mensaje, setMensaje] = useState('');

  async function cargar() {
    try {
      const [stk, cja, coms, cfg, demo, stg, shp, prods, cats] = await Promise.all([
        apiFetch('/api/stock/valorizado'),
        apiFetch('/api/caja'),
        apiFetch('/api/comisiones'),
        apiFetch('/api/config'),
        apiFetch('/api/demo/summary'),
        apiFetch('/api/settings'),
        apiFetch('/api/shipping-config'),
        apiFetch('/api/productos'),
        apiFetch('/api/categorias'),
      ]);
      setStock(stk);
      setCaja(cja);
      setComisiones(coms);
      setConfig(cfg);
      setDemoSummary(demo);
      setSettings(stg);
      setShippingConfig(shp);
      setProductos(prods);
      setCategorias(cats);
    } catch (e) {
      setMensaje(`Error: ${e.message}`);
    }
  }

  useEffect(() => {
    cargar();
  }, []);

  async function handleLiquidar() {
    try {
      const res = await apiFetch('/api/comisiones/liquidar', { method: 'POST' });
      setMensaje(`Liquidación aprobada: ${res.liquidadas} ventas por ${formatARS(res.monto_total)}.`);
      cargar();
    } catch (e) {
      setMensaje(`Error: ${e.message}`);
    }
  }

  async function handleGuardarConfig(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/config', {
        method: 'PUT',
        body: JSON.stringify({ ...config, recalcular_catalogo: true }),
      });
      setMensaje('Reglas de precios actualizadas y catálogo recalculado automáticamente.');
      cargar();
    } catch (err) {
      setMensaje(`Error: ${err.message}`);
    }
  }

  async function handleGuardarSettings(e) {
    e.preventDefault();
    try {
      const updated = await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(updated);
      setMensaje('Datos de contacto de la tienda actualizados correctamente.');
    } catch (err) {
      setMensaje(`Error: ${err.message}`);
    }
  }

  async function handleGuardarShipping(e) {
    e.preventDefault();
    try {
      const updated = await apiFetch('/api/shipping-config', {
        method: 'PUT',
        body: JSON.stringify(shippingConfig),
      });
      setShippingConfig(updated);
      setMensaje('Tarifas de envío actualizadas correctamente.');
    } catch (err) {
      setMensaje(`Error: ${err.message}`);
    }
  }

  async function handlePurgarDemo() {
    if (confirmPurgeStep === 0) {
      setConfirmPurgeStep(1);
      return;
    }
    try {
      const session = getAdminSession();
      const res = await apiFetch('/api/demo/purge', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session?.token || ''}` },
      });
      setConfirmPurgeStep(0);
      setMensaje(
        `Catálogo de prueba vaciado: ${res.deleted.productos} productos, ${res.deleted.pedidos} pedidos y ${res.deleted.caja_movimientos} movimientos demo eliminados.`
      );
      cargar();
    } catch (err) {
      setConfirmPurgeStep(0);
      setMensaje(`Error: ${err.message}`);
    }
  }

  return (
    <AdminGuard allowedRoles={['gerente']}>
      <div className="pb-12">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-[#FF6B00]">
              Tablero Ejecutivo · 1 Sola Pantalla
            </span>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[#0B1F3A]">
              Gerencia — Huerta Hogar
            </h1>
          </div>
          {mensaje && (
            <div className="px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">
              {mensaje}
            </div>
          )}
        </div>

        {/* KPIs Principales: Capital Exhibido + Entró vs Salió + Ganancia Neta */}
        {stock && caja && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
              <div className="flex items-center justify-between text-xs font-bold uppercase text-[#475569]">
                <span>Capital Exhibido (Costo)</span>
                <Package className="w-4 h-4 text-[#0B1F3A]" />
              </div>
              <div className="font-display font-extrabold text-2xl text-[#0B1F3A] mt-2">
                {formatARS(stock.valor_costo_proveedor)}
              </div>
              <div className="text-xs text-[#475569] mt-1">
                Valor venta lista: <strong className="text-[#0B1F3A]">{formatARS(stock.valor_precio_lista_web)}</strong> ({stock.unidades_totales} u.)
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
              <div className="flex items-center justify-between text-xs font-bold uppercase text-emerald-700">
                <span>Entró (Ventas)</span>
                <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="font-display font-extrabold text-2xl text-emerald-700 mt-2">
                {formatARS(caja.resumen.total_vendido)}
              </div>
              <div className="text-xs text-[#475569] mt-1">
                Costo mercadería: {formatARS(caja.resumen.costo_mercaderia_vendida)}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
              <div className="flex items-center justify-between text-xs font-bold uppercase text-red-600">
                <span>Salió (Gastos)</span>
                <ArrowUpRight className="w-4 h-4 text-red-600" />
              </div>
              <div className="font-display font-extrabold text-2xl text-red-600 mt-2">
                {formatARS(caja.resumen.total_gastos)}
              </div>
              <div className="text-xs text-[#475569] mt-1">
                Caja disponible: <strong className="text-[#0B1F3A]">{formatARS(caja.resumen.caja_disponible)}</strong>
              </div>
            </div>

            <div className="bg-[#0B1F3A] text-white rounded-2xl p-5">
              <div className="flex items-center justify-between text-xs font-bold uppercase text-slate-300">
                <span>Ganancia Neta Real</span>
                <TrendingUp className="w-4 h-4 text-[#FF6B00]" />
              </div>
              <div className="font-display font-extrabold text-3xl text-[#FF6B00] mt-2">
                {formatARS(caja.resumen.ganancia_neta)}
              </div>
              <div className="text-xs text-slate-300 mt-1">
                Ganancia bruta: {formatARS(caja.resumen.ganancia_bruta)}
              </div>
            </div>
          </div>
        )}

        {/* Fila 2: Canales + Stock Crítico + Comisiones */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Comparativa de Canales */}
          {caja && (
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
              <h2 className="font-display font-bold text-base text-[#0B1F3A] mb-4">
                Comparativa de Canales
              </h2>
              <div className="space-y-3">
                {[
                  { key: 'whatsapp', label: 'WhatsApp (Nora)', color: 'bg-emerald-600' },
                  { key: 'web', label: 'Tienda Web', color: 'bg-[#0B1F3A]' },
                  { key: 'mercadolibre', label: 'Mercado Libre', color: 'bg-[#FF6B00]' },
                ].map((c) => {
                  const data = caja.por_canal[c.key] || { ventas: 0, monto: 0 };
                  const pct = caja.resumen.total_vendido
                    ? Math.round((data.monto / caja.resumen.total_vendido) * 100)
                    : 0;
                  return (
                    <div key={c.key}>
                      <div className="flex justify-between text-sm mb-1">
                        <span className="font-semibold text-[#0F172A]">{c.label}</span>
                        <span className="font-display font-bold text-[#0B1F3A]">
                          {formatARS(data.monto)} ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div className={`h-full ${c.color}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Semáforo de Stock Crítico */}
          {stock && (
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display font-bold text-base text-[#0B1F3A]">
                  Semáforo de Stock Crítico
                </h2>
                <AlertTriangle className="w-5 h-5 text-amber-500" />
              </div>
              {stock.stock_critico.length === 0 ? (
                <p className="text-sm text-emerald-700 font-medium">Todo el stock está saludable.</p>
              ) : (
                <div className="space-y-2.5">
                  {stock.stock_critico.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="text-sm font-bold text-[#0B1F3A]">{item.nombre}</div>
                        <div className="text-xs text-[#475569]">{item.sku} · {item.marca}</div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap ${
                          item.nivel === 'critico' || item.nivel === 'agotado'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {item.stock_actual} u.
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Liquidación de Comisiones */}
          {comisiones && (
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 flex flex-col justify-between">
              <div>
                <h2 className="font-display font-bold text-base text-[#0B1F3A] mb-3">
                  Comisiones de Ventas
                </h2>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-[#475569]">Acumulado:</span>
                    <strong className="text-[#0B1F3A]">{formatARS(comisiones.resumen.acumulado)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#475569]">Pendiente de pago:</span>
                    <strong className="text-[#FF6B00]">{formatARS(comisiones.resumen.pendiente)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#475569]">Ya liquidado:</span>
                    <strong className="text-emerald-700">{formatARS(comisiones.resumen.pagado)}</strong>
                  </div>
                </div>
              </div>

              <button
                onClick={handleLiquidar}
                disabled={comisiones.resumen.total_a_liquidar === 0}
                className="mt-5 w-full py-3 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] disabled:bg-slate-300 text-white font-display font-bold text-sm flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                Aprobar y Cerrar Liquidación ({formatARS(comisiones.resumen.total_a_liquidar)})
              </button>
            </div>
          )}
        </div>

        {/* Reglas Globales del Motor de Triple Precio */}
        {config && (
          <form
            onSubmit={handleGuardarConfig}
            className="bg-white rounded-2xl border border-[#E2E8F0] p-5"
          >
            <div className="flex items-center gap-2 mb-4">
              <Sliders className="w-5 h-5 text-[#FF6B00]" />
              <h2 className="font-display font-bold text-base text-[#0B1F3A]">
                Reglas Globales del Motor de Precios y Comisiones
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end">
              <div>
                <label className="block text-xs font-bold text-[#475569] mb-1">% Descuento Contado</label>
                <input
                  type="number"
                  step="0.5"
                  value={config.descuento_contado_pct}
                  onChange={(e) => setConfig({ ...config, descuento_contado_pct: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#475569] mb-1">% Recargo Mercado Libre</label>
                <input
                  type="number"
                  step="0.5"
                  value={config.recargo_mercadolibre_pct}
                  onChange={(e) => setConfig({ ...config, recargo_mercadolibre_pct: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#475569] mb-1">% Comisión Vendedor</label>
                <input
                  type="number"
                  step="0.5"
                  value={config.comision_vendedor_pct}
                  onChange={(e) => setConfig({ ...config, comision_vendedor_pct: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
                />
              </div>
              <button
                type="submit"
                className="py-2.5 px-4 rounded-xl bg-[#0B1F3A] hover:bg-[#132F57] text-white font-bold text-sm"
              >
                Guardar y Recalcular
              </button>
            </div>
          </form>
        )}

        {/* Datos de contacto de la tienda (Footer + Nora WhatsApp) */}
        {settings && (
          <form
            onSubmit={handleGuardarSettings}
            className="bg-white rounded-2xl border border-[#E2E8F0] p-5"
          >
            <div className="flex items-center gap-2 mb-4">
              <Phone className="w-5 h-5 text-[#FF6B00]" />
              <div>
                <h2 className="font-display font-bold text-base text-[#0B1F3A]">
                  Datos de contacto de la tienda
                </h2>
                <p className="text-xs text-[#475569]">
                  Se actualizan en tiempo real en el Footer público y en el botón de WhatsApp de Nora.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
              <div>
                <label className="block text-xs font-bold text-[#475569] mb-1">Teléfono / WhatsApp ventas</label>
                <input
                  type="text"
                  value={settings.sales_phone || ''}
                  onChange={(e) => setSettings({ ...settings, sales_phone: e.target.value })}
                  placeholder="Ej: +54 9 11 ..."
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#475569] mb-1">Soporte / Administración (opcional)</label>
                <input
                  type="text"
                  value={settings.admin_phone || ''}
                  onChange={(e) => setSettings({ ...settings, admin_phone: e.target.value })}
                  placeholder="Opcional"
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#475569] mb-1">Correo electrónico de contacto</label>
                <input
                  type="email"
                  value={settings.contact_email || ''}
                  onChange={(e) => setSettings({ ...settings, contact_email: e.target.value })}
                  placeholder="contacto@huertahogar.com.ar"
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#475569] mb-1">WhatsApp de Nora (solo dígitos)</label>
                <input
                  type="text"
                  value={settings.whatsapp_number || ''}
                  onChange={(e) => setSettings({ ...settings, whatsapp_number: e.target.value })}
                  placeholder="Ej: 54911..."
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
                />
              </div>
              <button
                type="submit"
                className="py-2.5 px-4 rounded-xl bg-[#0B1F3A] hover:bg-[#132F57] text-white font-bold text-sm"
              >
                Guardar contacto
              </button>
            </div>
          </form>
        )}

        {/* Envíos / Tarifas editables */}
        {shippingConfig && (
          <form
            onSubmit={handleGuardarShipping}
            className="bg-white rounded-2xl border border-[#E2E8F0] p-5"
          >
            <div className="flex items-center gap-2 mb-4">
              <Truck className="w-5 h-5 text-[#FF6B00]" />
              <div>
                <h2 className="font-display font-bold text-base text-[#0B1F3A]">
                  Envíos / Tarifas
                </h2>
                <p className="text-xs text-[#475569]">
                  Tarifas en ARS aplicadas en tiempo real en el calculador por Código Postal de la tienda.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
              <div>
                <label className="block text-xs font-bold text-[#475569] mb-1">CABA (CP 1000–1499) ARS</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={shippingConfig.caba_costo ?? 0}
                  onChange={(e) => setShippingConfig({ ...shippingConfig, caba_costo: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#475569] mb-1">GBA (CP 1600–1899) ARS</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={shippingConfig.gba_costo ?? 0}
                  onChange={(e) => setShippingConfig({ ...shippingConfig, gba_costo: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#475569] mb-1">Interior del país ARS</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={shippingConfig.interior_costo ?? 0}
                  onChange={(e) => setShippingConfig({ ...shippingConfig, interior_costo: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#475569] mb-1">Envío gratis desde (0 = off)</label>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={shippingConfig.envio_gratis_desde ?? 0}
                  onChange={(e) => setShippingConfig({ ...shippingConfig, envio_gratis_desde: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-sm font-semibold"
                />
              </div>
              <button
                type="submit"
                className="py-2.5 px-4 rounded-xl bg-[#0B1F3A] hover:bg-[#132F57] text-white font-bold text-sm"
              >
                Guardar cambios
              </button>
            </div>
          </form>
        )}

        {/* Importar / Cargar Catálogo (CSV + Nuevo producto manual) */}
        <CatalogImporter
          existingProducts={productos}
          categorias={categorias}
          onImported={cargar}
        />

        {/* Usuarios y Operadores */}
        <OperatorsManager />

        {/* Nora Copilot Interno del NOC */}
        <NoraCopilotPanel />

        {/* Limpieza de Catálogo de Prueba (doble confirmación) */}
        {demoSummary && (
          <div className="bg-white rounded-2xl border border-red-200 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-bold text-base text-[#0B1F3A]">
                Catálogo y Datos de Prueba (Demo)
              </h2>
              <p className="text-xs text-[#475569] mt-1">
                Actualmente hay <strong>{demoSummary.productos_demo}</strong> productos demo,{' '}
                <strong>{demoSummary.pedidos_demo}</strong> pedidos demo y{' '}
                <strong>{demoSummary.caja_demo}</strong> movimientos de caja demo.
              </p>
            </div>

            <div className="flex items-center gap-2">
              {confirmPurgeStep === 1 && (
                <button
                  type="button"
                  onClick={() => setConfirmPurgeStep(0)}
                  className="px-4 py-2.5 rounded-xl border border-[#E2E8F0] text-xs font-bold text-[#475569]"
                >
                  Cancelar
                </button>
              )}
              <button
                type="button"
                disabled={demoSummary.total_demo === 0}
                onClick={handlePurgarDemo}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold text-white transition-colors disabled:bg-slate-300 ${
                  confirmPurgeStep === 1
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {demoSummary.total_demo === 0
                  ? 'Sin datos de prueba'
                  : confirmPurgeStep === 1
                  ? 'Confirmar: Vaciar ahora definitivamente'
                  : 'Vaciar catálogo de prueba'}
              </button>
            </div>
          </div>
        )}
      </main>
      </div>
    </AdminGuard>
  );
}
