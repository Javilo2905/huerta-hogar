'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  PlusCircle,
  Image as ImageIcon,
  ClipboardCheck,
  Wallet,
  Camera,
  CheckCircle2,
  Package,
  ArrowUpRight,
} from 'lucide-react';
import AdminGuard from '../../../components/AdminGuard';
import { apiFetch, formatARS } from '../../../lib/api';

export default function AdminVentasPage() {
  const [tab, setTab] = useState('cargar'); // 'cargar' | 'pedidos' | 'caja'
  const [categorias, setCategorias] = useState([]);
  const [productos, setProductos] = useState([]);
  const [config, setConfig] = useState({ descuento_contado_pct: 10, recargo_mercadolibre_pct: 18 });
  const [pedidos, setPedidos] = useState([]);
  const [caja, setCaja] = useState(null);
  const [comisiones, setComisiones] = useState(null);
  const [mensaje, setMensaje] = useState('');
  const [meliDraft, setMeliDraft] = useState(null);
  const [meliCopiado, setMeliCopiado] = useState(false);

  // Form Cargar Producto
  const [formProd, setFormProd] = useState({
    nombre: '',
    marca: '',
    categoria_id: 'cat-hel',
    costo_proveedor: '',
    stock_actual: '1',
    precio_lista_web: '',
  });
  const [simulacion, setSimulacion] = useState(null);

  // Form Cargar Gasto
  const [mostrarGasto, setMostrarGasto] = useState(false);
  const [formGasto, setFormGasto] = useState({
    categoria_movimiento: 'flete',
    descripcion: '',
    medio_pago: 'efectivo',
    monto: '',
  });

  async function cargarTodo() {
    try {
      const [cats, prods, cfg, peds, cja, coms] = await Promise.all([
        apiFetch('/api/categorias'),
        apiFetch('/api/productos'),
        apiFetch('/api/config'),
        apiFetch('/api/pedidos'),
        apiFetch('/api/caja'),
        apiFetch('/api/comisiones'),
      ]);
      setCategorias(cats);
      setProductos(prods);
      setConfig(cfg);
      setPedidos(peds);
      setCaja(cja);
      setComisiones(coms);
    } catch (e) {
      setMensaje(`Error: ${e.message}`);
    }
  }

  useEffect(() => {
    cargarTodo();
  }, []);

  // Simular triple precio en vivo
  useEffect(() => {
    const costo = Number(formProd.costo_proveedor);
    const lista = Number(formProd.precio_lista_web);
    if (!lista && !costo) {
      setSimulacion(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch('/api/precios/simular', {
        method: 'POST',
        body: JSON.stringify({
          costo_proveedor: costo || 0,
          precio_lista_web: lista || 0,
          categoria_id: formProd.categoria_id,
        }),
      })
        .then(setSimulacion)
        .catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [formProd.costo_proveedor, formProd.precio_lista_web, formProd.categoria_id]);

  async function handleCrearProducto(e) {
    e.preventDefault();
    setMensaje('');
    try {
      const creado = await apiFetch('/api/productos', {
        method: 'POST',
        body: JSON.stringify({
          ...formProd,
          costo_proveedor: Number(formProd.costo_proveedor),
          stock_actual: Number(formProd.stock_actual),
          precio_lista_web: Number(formProd.precio_lista_web),
        }),
      });
      setMensaje(`Producto "${creado.nombre}" cargado con triple precio automático.`);
      setFormProd({
        nombre: '',
        marca: '',
        categoria_id: formProd.categoria_id,
        costo_proveedor: '',
        stock_actual: '1',
        precio_lista_web: '',
      });
      setSimulacion(null);
    } catch (err) {
      setMensaje(`Error: ${err.message}`);
    }
  }

  async function handleCrearGasto(e) {
    e.preventDefault();
    setMensaje('');
    try {
      await apiFetch('/api/caja/gastos', {
        method: 'POST',
        body: JSON.stringify({
          ...formGasto,
          monto: Number(formGasto.monto),
        }),
      });
      setMensaje('Gasto registrado en la caja diaria.');
      setFormGasto({ categoria_movimiento: 'flete', descripcion: '', medio_pago: 'efectivo', monto: '' });
      setMostrarGasto(false);
      cargarTodo();
    } catch (err) {
      setMensaje(`Error: ${err.message}`);
    }
  }

  async function actualizarCalidad(pedidoId, patch) {
    try {
      await apiFetch(`/api/pedidos/${pedidoId}/calidad`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      cargarTodo();
    } catch (err) {
      setMensaje(`Error: ${err.message}`);
    }
  }

  async function handleCambiarFoto(prod) {
    const nuevaUrl = window.prompt(
      `Ingresá la URL o ruta de la foto para "${prod.nombre}" (dejá vacío para quitarla):`,
      prod.imagen_url || ''
    );
    if (nuevaUrl === null) return;
    try {
      await apiFetch(`/api/productos/${prod.id}`, {
        method: 'PUT',
        body: JSON.stringify({ imagen_url: nuevaUrl.trim() }),
      });
      setMensaje(nuevaUrl.trim() ? `Foto actualizada en "${prod.nombre}".` : `Foto quitada en "${prod.nombre}".`);
      cargarTodo();
    } catch (err) {
      setMensaje(`Error: ${err.message}`);
    }
  }

  async function handleBorrarProducto(prod) {
    if (!window.confirm(`¿Seguro que querés borrar "${prod.nombre}" del catálogo?`)) return;
    try {
      await apiFetch(`/api/productos/${prod.id}`, { method: 'DELETE' });
      setMensaje(`Producto "${prod.nombre}" eliminado del catálogo.`);
      cargarTodo();
    } catch (err) {
      setMensaje(`Error: ${err.message}`);
    }
  }

  async function handlePrepararMeli(prod) {
    try {
      const draft = await apiFetch(`/api/mercadolibre/draft/${prod.id}`);
      setMeliDraft(draft);
      setMeliCopiado(false);
      cargarTodo();
    } catch (err) {
      setMensaje(`Error MeLi: ${err.message}`);
    }
  }

  function handleCopiarBorradorMeli() {
    if (!meliDraft) return;
    navigator.clipboard.writeText(meliDraft.textoCopiable);
    setMeliCopiado(true);
    setTimeout(() => setMeliCopiado(false), 2000);
  }

  function handleExportarJsonMeli() {
    if (!meliDraft) return;
    const blob = new Blob([JSON.stringify(meliDraft.payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meli-draft-${meliDraft.sku}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AdminGuard allowedRoles={['vendedor', 'gerente']}>
      <div className="pb-16">
      <main className="max-w-3xl mx-auto px-4 py-5">
        <div className="mb-5">
          <span className="text-xs font-bold uppercase tracking-wider text-[#FF6B00]">
            Modo Encargado de Ventas · PWA
          </span>
          <h1 className="font-display font-extrabold text-2xl text-[#0B1F3A]">
            Operación Diaria Simple
          </h1>
        </div>

        {mensaje && (
          <div className="mb-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium flex items-center justify-between">
            <span>{mensaje}</span>
            <button onClick={() => setMensaje('')} className="text-xs underline ml-3">
              Cerrar
            </button>
          </div>
        )}

        {/* 4 Acciones grandes al alcance del pulgar */}
        <div className="grid grid-cols-2 gap-3 mb-6">
          <button
            onClick={() => setTab('cargar')}
            className={`p-4 rounded-2xl border text-left transition-all ${
              tab === 'cargar'
                ? 'bg-[#0B1F3A] text-white border-[#0B1F3A] shadow-md'
                : 'bg-white text-[#0B1F3A] border-[#E2E8F0] hover:border-[#0B1F3A]'
            }`}
          >
            <PlusCircle className={`w-7 h-7 mb-2 ${tab === 'cargar' ? 'text-[#FF6B00]' : 'text-[#FF6B00]'}`} />
            <div className="font-display font-bold text-base">1. Cargar Producto</div>
            <div className={`text-xs mt-0.5 ${tab === 'cargar' ? 'text-slate-300' : 'text-[#475569]'}`}>
              Triple precio automático
            </div>
          </button>

          <Link
            href="/admin/placas"
            className="p-4 rounded-2xl border bg-white text-[#0B1F3A] border-[#E2E8F0] hover:border-[#FF6B00] text-left transition-all block"
          >
            <div className="flex items-center justify-between">
              <ImageIcon className="w-7 h-7 mb-2 text-[#FF6B00]" />
              <ArrowUpRight className="w-4 h-4 text-slate-400" />
            </div>
            <div className="font-display font-bold text-base">2. Placas 9:16</div>
            <div className="text-xs mt-0.5 text-[#475569]">Listas para WhatsApp</div>
          </Link>

          <button
            onClick={() => setTab('pedidos')}
            className={`p-4 rounded-2xl border text-left transition-all ${
              tab === 'pedidos'
                ? 'bg-[#0B1F3A] text-white border-[#0B1F3A] shadow-md'
                : 'bg-white text-[#0B1F3A] border-[#E2E8F0] hover:border-[#0B1F3A]'
            }`}
          >
            <ClipboardCheck className="w-7 h-7 mb-2 text-[#FF6B00]" />
            <div className="font-display font-bold text-base">3. Pedidos & Calidad</div>
            <div className={`text-xs mt-0.5 ${tab === 'pedidos' ? 'text-slate-300' : 'text-[#475569]'}`}>
              {pedidos.length} pedidos activos
            </div>
          </button>

          <button
            onClick={() => setTab('caja')}
            className={`p-4 rounded-2xl border text-left transition-all ${
              tab === 'caja'
                ? 'bg-[#0B1F3A] text-white border-[#0B1F3A] shadow-md'
                : 'bg-white text-[#0B1F3A] border-[#E2E8F0] hover:border-[#0B1F3A]'
            }`}
          >
            <Wallet className="w-7 h-7 mb-2 text-[#FF6B00]" />
            <div className="font-display font-bold text-base">4. Caja y Comisión</div>
            <div className={`text-xs mt-0.5 ${tab === 'caja' ? 'text-slate-300' : 'text-[#475569]'}`}>
              {comisiones ? formatARS(comisiones.resumen.total_a_liquidar) : 'Ver resumen'}
            </div>
          </button>
        </div>

        {/* PANEL 1: CARGAR PRODUCTO */}
        {tab === 'cargar' && (
          <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
            <h2 className="font-display font-bold text-lg text-[#0B1F3A] mb-1">
              Nuevo Producto (Formulario Mínimo)
            </h2>
            <p className="text-xs text-[#475569] mb-4">
              Solo ingresás costo, stock y precio de lista. El sistema calcula Contado y Mercado Libre solo.
            </p>

            {/* Espacio preparado para futura lectura de factura OCR con Nora */}
            <div className="mb-5 p-3.5 rounded-xl border border-dashed border-[#0B1F3A]/30 bg-[#F7F8FA] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/assets/avatars/nora-huerta-hogar.jpg"
                  alt="Nora Market"
                  className="w-11 h-11 rounded-full object-cover border-2 border-[#FF6B00] shrink-0"
                />
                <div>
                  <div className="text-sm font-bold text-[#0B1F3A]">Escanear Factura con Nora (OCR)</div>
                  <div className="text-xs text-[#475569]">Próximamente: sacá foto a la factura del proveedor</div>
                </div>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-200 text-[#0B1F3A]">
                Bridge listo
              </span>
            </div>

            <form onSubmit={handleCrearProducto} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#0B1F3A] mb-1">Nombre del producto *</label>
                  <input
                    required
                    type="text"
                    value={formProd.nombre}
                    onChange={(e) => setFormProd({ ...formProd, nombre: e.target.value })}
                    placeholder="Ej: Heladera No Frost 360L"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0B1F3A] mb-1">Marca</label>
                  <input
                    type="text"
                    value={formProd.marca}
                    onChange={(e) => setFormProd({ ...formProd, marca: e.target.value })}
                    placeholder="Ej: Whirlpool, Drean, Samsung"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#0B1F3A] mb-1">Categoría</label>
                  <select
                    value={formProd.categoria_id}
                    onChange={(e) => setFormProd({ ...formProd, categoria_id: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm bg-white"
                  >
                    {categorias.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0B1F3A] mb-1">Stock Actual (unidades) *</label>
                  <input
                    required
                    type="number"
                    min="0"
                    value={formProd.stock_actual}
                    onChange={(e) => setFormProd({ ...formProd, stock_actual: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#0B1F3A] mb-1">Costo Proveedor (ARS) *</label>
                  <input
                    required
                    type="number"
                    min="0"
                    value={formProd.costo_proveedor}
                    onChange={(e) => setFormProd({ ...formProd, costo_proveedor: e.target.value })}
                    placeholder="Ej: 500000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0B1F3A] mb-1">Precio Lista Web (ARS) *</label>
                  <input
                    required
                    type="number"
                    min="0"
                    value={formProd.precio_lista_web}
                    onChange={(e) => setFormProd({ ...formProd, precio_lista_web: e.target.value })}
                    placeholder="Ej: 750000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm"
                  />
                </div>
              </div>

              {/* Vista previa del Triple Precio Automático */}
              {simulacion && (
                <div className="p-4 rounded-xl bg-[#0B1F3A] text-white grid grid-cols-3 gap-3 text-center">
                  <div>
                    <div className="text-[11px] text-emerald-300 font-semibold uppercase">
                      Contado (-{simulacion.descuento_contado_pct}%)
                    </div>
                    <div className="font-display font-extrabold text-base sm:text-lg mt-0.5">
                      {formatARS(simulacion.precio_contado)}
                    </div>
                  </div>
                  <div className="border-x border-white/15 px-2">
                    <div className="text-[11px] text-slate-300 font-semibold uppercase">Lista Web</div>
                    <div className="font-display font-extrabold text-base sm:text-lg mt-0.5">
                      {formatARS(simulacion.precio_lista_web)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#FF6B00] font-semibold uppercase">
                      MeLi (+{simulacion.recargo_mercadolibre_pct}%)
                    </div>
                    <div className="font-display font-extrabold text-base sm:text-lg mt-0.5">
                      {formatARS(simulacion.precio_mercadolibre)}
                    </div>
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="w-full py-3.5 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] text-white font-display font-bold text-base"
              >
                Guardar Producto en Tienda
              </button>
            </form>

            {/* Gestión rápida de fotos y borrado */}
            <div className="mt-6 pt-6 border-t border-[#E2E8F0]">
              <h3 className="font-display font-bold text-sm text-[#0B1F3A] mb-3">
                Productos Activos ({productos.length}) — Cambiar foto o borrar
              </h3>
              <div className="space-y-2.5">
                {productos.map((p) => (
                  <div
                    key={p.id}
                    className="p-3 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {p.imagen_url ? (
                        <img
                          src={p.imagen_url}
                          alt={p.nombre}
                          className="w-11 h-11 rounded-lg object-cover bg-white border border-[#E2E8F0] shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-slate-200 text-[10px] font-bold text-[#475569] flex items-center justify-center shrink-0">
                          Sin foto
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#0B1F3A] truncate">{p.nombre}</div>
                        <div className="text-xs text-[#475569]">
                          {formatARS(p.precio_contado)} · Stock: {p.stock_actual}
                          {p.is_demo && <span className="ml-1.5 text-[#FF6B00] font-bold">(Demo)</span>}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePrepararMeli(p)}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-100 border border-amber-300 hover:bg-amber-200 text-xs font-bold text-[#0B1F3A]"
                      >
                        Preparar MeLi
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCambiarFoto(p)}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E8F0] hover:border-[#0B1F3A] text-xs font-bold text-[#0B1F3A]"
                      >
                        Foto
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBorrarProducto(p)}
                        className="px-2.5 py-1.5 rounded-lg bg-red-50 border border-red-200 hover:bg-red-600 hover:text-white text-xs font-bold text-red-700"
                      >
                        Borrar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* PANEL 3: PEDIDOS & CONTROL DE CALIDAD */}
        {tab === 'pedidos' && (
          <section className="space-y-4">
            {pedidos.map((ped) => (
              <div key={ped.id} className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <span className="text-xs font-bold text-[#FF6B00]">{ped.codigo}</span>
                    <h3 className="font-display font-bold text-base text-[#0B1F3A]">
                      {ped.cliente_nombre} · {ped.zona_envio}
                    </h3>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-bold uppercase ${
                      ped.estado === 'despachado'
                        ? 'bg-emerald-100 text-emerald-800'
                        : ped.estado === 'control_ok'
                        ? 'bg-blue-100 text-blue-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {ped.estado.replace('_', ' ')}
                  </span>
                </div>

                <div className="text-sm text-[#475569] mb-3 flex items-center gap-2">
                  <Package className="w-4 h-4 text-[#0B1F3A]" />
                  <span>
                    {ped.items[0]?.nombre_snapshot} — <strong>{formatARS(ped.total)}</strong>
                  </span>
                </div>

                {/* Checklist visual simple */}
                <div className="p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] space-y-2.5">
                  <div className="text-xs font-bold uppercase text-[#0B1F3A]">
                    Control de Calidad Pre-Despacho (2 fotos + verificación)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ped.control_calidad.embalaje_ok}
                        onChange={(e) =>
                          actualizarCalidad(ped.id, { embalaje_ok: e.target.checked })
                        }
                        className="w-4 h-4 accent-[#FF6B00]"
                      />
                      Embalaje OK
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ped.control_calidad.accesorios_ok}
                        onChange={(e) =>
                          actualizarCalidad(ped.id, { accesorios_ok: e.target.checked })
                        }
                        className="w-4 h-4 accent-[#FF6B00]"
                      />
                      Accesorios OK
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ped.control_calidad.encendido_ok}
                        onChange={(e) =>
                          actualizarCalidad(ped.id, { encendido_ok: e.target.checked })
                        }
                        className="w-4 h-4 accent-[#FF6B00]"
                      />
                      Encendido OK
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        actualizarCalidad(ped.id, {
                          foto_1_url: 'foto-frente-cargada.jpg',
                        })
                      }
                      className={`py-2 px-3 rounded-lg text-xs font-bold border flex items-center justify-center gap-1.5 ${
                        ped.control_calidad.foto_1_url
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-white border-[#E2E8F0] text-[#0B1F3A]'
                      }`}
                    >
                      <Camera className="w-4 h-4" />
                      {ped.control_calidad.foto_1_url ? 'Foto 1 OK' : 'Subir Foto 1'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        actualizarCalidad(ped.id, {
                          foto_2_url: 'foto-embalaje-cargada.jpg',
                        })
                      }
                      className={`py-2 px-3 rounded-lg text-xs font-bold border flex items-center justify-center gap-1.5 ${
                        ped.control_calidad.foto_2_url
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-white border-[#E2E8F0] text-[#0B1F3A]'
                      }`}
                    >
                      <Camera className="w-4 h-4" />
                      {ped.control_calidad.foto_2_url ? 'Foto 2 OK' : 'Subir Foto 2'}
                    </button>
                  </div>

                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => actualizarCalidad(ped.id, { estado: 'control_ok' })}
                      className="flex-1 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-xs font-bold flex items-center justify-center gap-1"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Marcar Control OK
                    </button>
                    <button
                      type="button"
                      onClick={() => actualizarCalidad(ped.id, { estado: 'despachado' })}
                      className="flex-1 py-2.5 rounded-xl bg-[#FF6B00] text-white text-xs font-bold"
                    >
                      Marcar Despachado
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </section>
        )}

        {/* PANEL 4: CAJA Y MI COMISIÓN */}
        {tab === 'caja' && caja && comisiones && (
          <section className="space-y-4">
            <button
              onClick={() => setMostrarGasto(!mostrarGasto)}
              className="w-full py-4 rounded-2xl bg-[#FF6B00] hover:bg-[#E55D00] text-white font-display font-extrabold text-lg shadow-sm"
            >
              + Cargar Gasto (Flete, Embalaje, Otros)
            </button>

            {mostrarGasto && (
              <form
                onSubmit={handleCrearGasto}
                className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3"
              >
                <h3 className="font-display font-bold text-base text-[#0B1F3A]">Registrar Egreso en Caja</h3>
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={formGasto.categoria_movimiento}
                    onChange={(e) => setFormGasto({ ...formGasto, categoria_movimiento: e.target.value })}
                    className="px-3 py-2.5 rounded-xl border border-[#E2E8F0] text-sm bg-white"
                  >
                    <option value="flete">Flete / Envío</option>
                    <option value="embalaje">Embalaje</option>
                    <option value="comision_meli">Comisión MeLi / MP</option>
                    <option value="reposicion">Reposición</option>
                  </select>
                  <select
                    value={formGasto.medio_pago}
                    onChange={(e) => setFormGasto({ ...formGasto, medio_pago: e.target.value })}
                    className="px-3 py-2.5 rounded-xl border border-[#E2E8F0] text-sm bg-white"
                  >
                    <option value="efectivo">Efectivo</option>
                    <option value="transferencia">Transferencia</option>
                    <option value="mercadopago">Mercado Pago</option>
                  </select>
                </div>
                <input
                  required
                  type="text"
                  value={formGasto.descripcion}
                  onChange={(e) => setFormGasto({ ...formGasto, descripcion: e.target.value })}
                  placeholder="Descripción del gasto (ej: Flete a Palermo)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm"
                />
                <input
                  required
                  type="number"
                  min="1"
                  value={formGasto.monto}
                  onChange={(e) => setFormGasto({ ...formGasto, monto: e.target.value })}
                  placeholder="Monto en ARS"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm"
                />
                <button
                  type="submit"
                  className="w-full py-3 rounded-xl bg-[#0B1F3A] text-white font-bold text-sm"
                >
                  Guardar Gasto
                </button>
              </form>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4">
                <div className="text-xs font-semibold text-[#475569]">Caja Disponible Hoy</div>
                <div className="font-display font-extrabold text-2xl text-[#0B1F3A] mt-1">
                  {formatARS(caja.resumen.caja_disponible)}
                </div>
              </div>
              <div className="bg-[#0B1F3A] text-white rounded-2xl p-4">
                <div className="text-xs font-semibold text-slate-300">
                  Mi Comisión ({comisiones.resumen.porcentaje_actual}%)
                </div>
                <div className="font-display font-extrabold text-2xl text-[#FF6B00] mt-1">
                  {formatARS(comisiones.resumen.total_a_liquidar)}
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
              <h3 className="font-display font-bold text-base text-[#0B1F3A] mb-3">
                Últimos Movimientos (Caja Inmutable)
              </h3>
              <div className="divide-y divide-[#E2E8F0]">
                {caja.movimientos.slice(0, 6).map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <div className="font-medium text-[#0F172A]">{m.descripcion}</div>
                      <div className="text-xs text-[#475569] uppercase">
                        {m.medio_pago} · {m.canal}
                      </div>
                    </div>
                    <div
                      className={`font-display font-bold whitespace-nowrap ${
                        m.tipo === 'ingreso' ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {m.tipo === 'ingreso' ? '+' : '-'} {formatARS(m.monto)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Modal Preparar para Mercado Libre */}
      {meliDraft && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-600">
                  Derivación Mercado Libre (MLA)
                </span>
                <h3 className="font-display font-extrabold text-lg text-[#0B1F3A]">
                  {meliDraft.payload.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setMeliDraft(null)}
                className="text-xs font-bold text-[#475569] hover:text-[#0B1F3A]"
              >
                Cerrar
              </button>
            </div>

            <div className="p-4 rounded-xl bg-[#0B1F3A] text-white flex items-center justify-between">
              <div>
                <div className="text-[11px] uppercase text-amber-300 font-bold">
                  Precio Mercado Libre calculado
                </div>
                <div className="font-display font-extrabold text-2xl mt-0.5">
                  {formatARS(meliDraft.precio_mercadolibre)}
                </div>
              </div>
              <div className="text-right text-xs text-slate-300">
                <div>Lista Web: {formatARS(meliDraft.precio_lista_web)}</div>
                <div>Contado: {formatARS(meliDraft.precio_contado)}</div>
              </div>
            </div>

            {/* Checklist de datos mínimos */}
            <div className="p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0]">
              <div className="text-xs font-bold uppercase text-[#0B1F3A] mb-2">
                Checklist de datos mínimos
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
                {[
                  ['foto', 'Foto cargada'],
                  ['stock', 'Stock disponible'],
                  ['titulo', 'Título válido'],
                  ['categoria', 'Categoría asignada'],
                ].map(([key, label]) => (
                  <div
                    key={key}
                    className={`flex items-center gap-1.5 ${
                      meliDraft.checklist[key] ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            </div>

            <textarea
              readOnly
              rows={5}
              value={meliDraft.textoCopiable}
              className="w-full p-3 rounded-xl border border-[#E2E8F0] bg-[#F7F8FA] text-xs font-mono text-[#0F172A]"
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopiarBorradorMeli}
                className="py-2.5 px-3 rounded-xl bg-[#0B1F3A] hover:bg-[#132F57] text-white text-xs font-bold"
              >
                {meliCopiado ? 'Borrador copiado' : 'Copiar borrador'}
              </button>
              <button
                type="button"
                onClick={handleExportarJsonMeli}
                className="py-2.5 px-3 rounded-xl border border-[#0B1F3A] text-[#0B1F3A] hover:bg-slate-50 text-xs font-bold"
              >
                Exportar JSON
              </button>
            </div>

            <a
              href={meliDraft.publishUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] text-white font-display font-bold text-sm flex items-center justify-center gap-2"
            >
              Ir a Mercado Libre Publicar
              <ArrowUpRight className="w-4 h-4" />
            </a>
          </div>
        </div>
      )}
      </div>
    </AdminGuard>
  );
}
