'use client';

import { useMemo, useState } from 'react';
import { Upload, Download, PlusCircle, CheckCircle2, AlertTriangle, FileSpreadsheet } from 'lucide-react';
import { apiFetch, formatARS } from '../lib/api';

const CSV_HEADERS = [
  'sku',
  'nombre',
  'categoria',
  'marca',
  'precio_lista',
  'precio_contado',
  'stock',
  'imagen_url',
  'descripcion',
];

const CSV_TEMPLATE =
  CSV_HEADERS.join(';') +
  '\n' +
  'HH-HEL-101;Heladera No Frost 360L Inox;Heladeras y Freezers;Whirlpool;$ 1.150.000,00;$ 1.035.000,00;4;;Tecnologia No Frost eficiencia A+\n' +
  'HH-LAV-102;Lavarropas 8 Kg Inverter;Lavarropas y Secarropas;Drean;820000;738000;3;;Motor Inverter silencioso 1200 RPM\n';

function cleanSegment(text, maxLen) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .toUpperCase()
    .slice(0, maxLen);
}

/**
 * Genera código interno de Huerta Hogar: TIPO-MARCA-MODELO
 */
function generateInternalSku(categoria, marca, nombre) {
  const tipo = cleanSegment(categoria || 'GEN', 3) || 'GEN';
  const mrc = cleanSegment(marca || 'HH', 4) || 'HH';
  const mod = cleanSegment(nombre || 'PROD', 8) || 'PROD';
  return `${tipo}-${mrc}-${mod}`;
}

/**
 * Parsea precios en formato argentino ("$ 846.000,00", "846.000", "846000", "846000.50")
 */
function parsePrecioAR(raw) {
  if (raw == null) return NaN;
  let str = String(raw).trim();
  if (!str) return NaN;
  str = str.replace(/\$/g, '').replace(/\s+/g, '');

  if (str.includes('.') && str.includes(',')) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(str)) {
    str = str.replace(/\./g, '');
  }

  const num = Number(str);
  return Number.isFinite(num) ? Math.round(num) : NaN;
}

function parseCsvLine(line, delimiter) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseCsvText(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headerLine = lines[0];
  const delimiter = headerLine.split(';').length >= headerLine.split(',').length ? ';' : ',';
  const headers = parseCsvLine(headerLine, delimiter).map((h) => h.toLowerCase().trim());

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i], delimiter);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    rows.push({ lineNumber: i + 1, raw: obj });
  }
  return rows;
}

export default function CatalogImporter({ existingProducts = [], categorias = [], onImported }) {
  const [rawParsedRows, setRawParsedRows] = useState([]);
  const [csvSkuPolicy, setCsvSkuPolicy] = useState(''); // '' | 'keep' | 'internal'
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Formulario simple "+ Nuevo producto"
  const [showManual, setShowManual] = useState(false);
  const [savingManual, setSavingManual] = useState(false);
  const [manualSkuPolicy, setManualSkuPolicy] = useState(''); // '' | 'keep' | 'internal'
  const [manualForm, setManualForm] = useState({
    sku: '',
    nombre: '',
    marca: '',
    categoria_id: '',
    precio_lista_web: '',
    costo_proveedor: '',
    stock_actual: '1',
    imagen_url: '',
    descripcion: '',
  });

  const existingSkuSet = useMemo(
    () => new Set(existingProducts.map((p) => String(p.sku || '').trim().toLowerCase())),
    [existingProducts]
  );

  const csvHasSupplierSku = useMemo(
    () => rawParsedRows.some((r) => String(r.raw.sku || '').trim().length > 0),
    [rawParsedRows]
  );

  // Evaluar vista previa aplicando el criterio de SKU elegido + detección de colisiones
  const { previewRows, collisions } = useMemo(() => {
    if (rawParsedRows.length === 0) return { previewRows: [], collisions: [] };

    const effectivePolicy = csvHasSupplierSku ? csvSkuPolicy : 'internal';
    const evaluated = rawParsedRows.map(({ lineNumber, raw }) => {
      const skuOrigen = String(raw.sku || '').trim();
      const nombre = String(raw.nombre || '').trim();
      const categoria = String(raw.categoria || '').trim();
      const marca = String(raw.marca || 'Huerta Hogar').trim();
      const precioLista = parsePrecioAR(raw.precio_lista);
      const precioContadoRaw = String(raw.precio_contado || '').trim();
      const precioContado = precioContadoRaw ? parsePrecioAR(precioContadoRaw) : null;
      const stockRaw = String(raw.stock ?? '').trim();
      const stock = stockRaw === '' ? 0 : Number(stockRaw.replace(/\D/g, ''));

      const internalSku = generateInternalSku(categoria, marca, nombre);
      const finalSku = skuOrigen
        ? effectivePolicy === 'internal'
          ? internalSku
          : skuOrigen
        : internalSku;

      const rowErrors = [];
      if (!nombre) rowErrors.push('Falta nombre');
      if (!Number.isFinite(precioLista) || precioLista <= 0) rowErrors.push('precio_lista inválido');
      if (precioContadoRaw && (!Number.isFinite(precioContado) || precioContado <= 0)) {
        rowErrors.push('precio_contado inválido');
      }
      if (!Number.isFinite(stock) || stock < 0) rowErrors.push('stock inválido');

      const exists = finalSku && existingSkuSet.has(finalSku.toLowerCase());
      return {
        lineNumber,
        sku: finalSku,
        sku_origen: skuOrigen || null,
        nombre,
        categoria,
        marca,
        precio_lista: precioLista,
        precio_contado: precioContado,
        stock: Number.isFinite(stock) ? stock : 0,
        imagen_url: String(raw.imagen_url || '').trim(),
        descripcion: String(raw.descripcion || '').trim(),
        status: rowErrors.length > 0 ? 'error' : exists ? 'update' : 'create',
        errors: rowErrors,
      };
    });

    // Detectar colisiones de SKU final dentro de la misma planilla
    const counts = new Map();
    for (const r of evaluated) {
      if (r.status === 'error' || !r.sku) continue;
      const k = r.sku.toLowerCase();
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const foundCollisions = [];
    for (const [k, cnt] of counts.entries()) {
      if (cnt > 1) foundCollisions.push({ sku: k.toUpperCase(), count: cnt });
    }

    return { previewRows: evaluated, collisions: foundCollisions };
  }, [rawParsedRows, csvHasSupplierSku, csvSkuPolicy, existingSkuSet]);

  function handleDownloadTemplate() {
    const blob = new Blob(['\uFEFF' + CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla-catalogo-huerta-hogar.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setResultMsg('');
    setErrorMsg('');
    setCsvSkuPolicy('');

    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const parsed = parseCsvText(text);
      if (parsed.length === 0) {
        setErrorMsg('El archivo no tiene filas válidas o está vacío.');
        setRawParsedRows([]);
        return;
      }
      setRawParsedRows(parsed);
    };
    reader.readAsText(file, 'utf-8');
  }

  const validRows = previewRows.filter((r) => r.status !== 'error');
  const createCount = previewRows.filter((r) => r.status === 'create').length;
  const updateCount = previewRows.filter((r) => r.status === 'update').length;
  const errorCount = previewRows.filter((r) => r.status === 'error').length;
  const needsCsvPolicyChoice = csvHasSupplierSku && !csvSkuPolicy;

  async function handleConfirmImport() {
    if (validRows.length === 0 || needsCsvPolicyChoice) return;
    setImporting(true);
    setErrorMsg('');
    setResultMsg('');
    try {
      const res = await apiFetch('/api/products/import', {
        method: 'POST',
        body: JSON.stringify({
          items: validRows.map((r) => ({
            sku: r.sku,
            sku_origen: r.sku_origen,
            nombre: r.nombre,
            categoria: r.categoria,
            marca: r.marca,
            precio_lista: r.precio_lista,
            precio_contado: r.precio_contado,
            stock: r.stock,
            imagen_url: r.imagen_url,
            descripcion: r.descripcion,
          })),
        }),
      });
      setResultMsg(
        `Importación completada: ${res.created} creados, ${res.updated} actualizados${
          res.errors?.length ? `, ${res.errors.length} con error` : ''
        }. Los productos existentes que no estaban en la planilla se mantuvieron intactos.`
      );
      setRawParsedRows([]);
      setCsvSkuPolicy('');
      setFileName('');
      onImported?.();
    } catch (err) {
      setErrorMsg(err.message || 'Error al importar catálogo');
    } finally {
      setImporting(false);
    }
  }

  const manualHasSupplierSku = manualForm.sku.trim().length > 0;
  const manualSelectedCat = categorias.find((c) => c.id === manualForm.categoria_id) || categorias[0];
  const manualAutoSku = generateInternalSku(
    manualSelectedCat?.slug || manualSelectedCat?.nombre || 'GEN',
    manualForm.marca || 'HH',
    manualForm.nombre || 'PROD'
  );
  const needsManualPolicyChoice = manualHasSupplierSku && !manualSkuPolicy;

  async function handleCreateManual(e) {
    e.preventDefault();
    if (needsManualPolicyChoice) {
      setErrorMsg('Elegí si querés conservar el código de origen del proveedor o generar un código interno.');
      return;
    }
    setSavingManual(true);
    setErrorMsg('');
    setResultMsg('');
    try {
      const precioLista = parsePrecioAR(manualForm.precio_lista_web);
      const costoProv = manualForm.costo_proveedor
        ? parsePrecioAR(manualForm.costo_proveedor)
        : Math.round(precioLista * 0.65);

      if (!Number.isFinite(precioLista) || precioLista <= 0) {
        throw new Error('Ingresá un precio de lista válido.');
      }

      const skuOrigen = manualForm.sku.trim() || null;
      const finalSku = skuOrigen
        ? manualSkuPolicy === 'internal'
          ? manualAutoSku
          : skuOrigen
        : manualAutoSku;

      await apiFetch('/api/productos', {
        method: 'POST',
        body: JSON.stringify({
          sku: finalSku,
          sku_origen: skuOrigen,
          nombre: manualForm.nombre.trim(),
          marca: manualForm.marca.trim() || 'Huerta Hogar',
          categoria_id: manualForm.categoria_id || categorias[0]?.id,
          precio_lista_web: precioLista,
          costo_proveedor: costoProv,
          stock_actual: Number(manualForm.stock_actual || 1),
          imagen_url: manualForm.imagen_url.trim() || undefined,
          descripcion: manualForm.descripcion.trim() || undefined,
        }),
      });

      setResultMsg(`Producto "${manualForm.nombre.trim()}" agregado al catálogo (SKU: ${finalSku}).`);
      setManualForm({
        sku: '',
        nombre: '',
        marca: '',
        categoria_id: '',
        precio_lista_web: '',
        costo_proveedor: '',
        stock_actual: '1',
        imagen_url: '',
        descripcion: '',
      });
      setManualSkuPolicy('');
      setShowManual(false);
      onImported?.();
    } catch (err) {
      setErrorMsg(err.message || 'No se pudo crear el producto');
    } finally {
      setSavingManual(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-5 h-5 text-[#FF6B00]" />
          <div>
            <h2 className="font-display font-bold text-base text-[#0B1F3A]">
              Importar / Cargar Catálogo
            </h2>
            <p className="text-xs text-[#475569]">
              Actualizá precios o sumá productos desde Excel/CSV (coma o punto y coma). Nunca borra productos existentes.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E8F0] hover:border-[#0B1F3A] text-xs font-bold text-[#0B1F3A]"
          >
            <Download className="w-4 h-4" />
            Descargar plantilla CSV
          </button>
          <button
            type="button"
            onClick={() => setShowManual((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B1F3A] hover:bg-[#132F57] text-xs font-bold text-white"
          >
            <PlusCircle className="w-4 h-4" />
            {showManual ? 'Cerrar formulario' : '+ Nuevo producto'}
          </button>
        </div>
      </div>

      {resultMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{resultMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Formulario rápido manual "+ Nuevo producto" */}
      {showManual && (
        <form onSubmit={handleCreateManual} className="p-4 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] space-y-3">
          <div className="text-xs font-bold uppercase text-[#0B1F3A]">Cargar un producto manualmente</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              placeholder="Código de origen / SKU (opcional)"
              value={manualForm.sku}
              onChange={(e) => {
                setManualForm({ ...manualForm, sku: e.target.value });
                if (!e.target.value.trim()) setManualSkuPolicy('');
              }}
              className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            />
            <input
              required
              type="text"
              placeholder="Nombre del producto *"
              value={manualForm.nombre}
              onChange={(e) => setManualForm({ ...manualForm, nombre: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            />
            <input
              type="text"
              placeholder="Marca (ej. Whirlpool)"
              value={manualForm.marca}
              onChange={(e) => setManualForm({ ...manualForm, marca: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            />
            <select
              value={manualForm.categoria_id}
              onChange={(e) => setManualForm({ ...manualForm, categoria_id: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            >
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
            <input
              required
              type="text"
              placeholder="Precio lista * (ej. $ 850.000)"
              value={manualForm.precio_lista_web}
              onChange={(e) => setManualForm({ ...manualForm, precio_lista_web: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            />
            <input
              type="number"
              min="0"
              placeholder="Stock inicial"
              value={manualForm.stock_actual}
              onChange={(e) => setManualForm({ ...manualForm, stock_actual: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            />
          </div>

          {/* Selector obligatorio si el producto trae código de origen */}
          {manualHasSupplierSku ? (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <div className="text-xs font-bold text-[#0B1F3A]">
                Detectamos código de origen del proveedor ({manualForm.sku.trim()}). Elegí cómo codificar el SKU principal:
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer text-xs">
                  <input
                    type="radio"
                    name="manualSkuPolicy"
                    checked={manualSkuPolicy === 'keep'}
                    onChange={() => setManualSkuPolicy('keep')}
                  />
                  <span>
                    <strong>Conservar código de origen del proveedor</strong> ({manualForm.sku.trim()})
                  </span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer text-xs">
                  <input
                    type="radio"
                    name="manualSkuPolicy"
                    checked={manualSkuPolicy === 'internal'}
                    onChange={() => setManualSkuPolicy('internal')}
                  />
                  <span>
                    <strong>Generar código interno Huerta Hogar</strong> ({manualAutoSku})
                  </span>
                </label>
              </div>
              <div className="text-[11px] text-[#475569]">
                En ambos casos se conserva el código original en <code>sku_origen</code> para trazabilidad.
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-[#475569]">
              Sin código de origen: se generará automáticamente el SKU interno <strong>{manualAutoSku}</strong>.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="url"
              placeholder="URL de imagen (opcional)"
              value={manualForm.imagen_url}
              onChange={(e) => setManualForm({ ...manualForm, imagen_url: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            />
            <input
              type="text"
              placeholder="Descripción breve (opcional)"
              value={manualForm.descripcion}
              onChange={(e) => setManualForm({ ...manualForm, descripcion: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingManual || needsManualPolicyChoice}
              className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] disabled:bg-slate-300 text-white font-bold text-xs"
            >
              {savingManual ? 'Guardando...' : 'Guardar producto'}
            </button>
          </div>
        </form>
      )}

      {/* Zona de carga CSV */}
      <label className="flex flex-col items-center justify-center p-6 rounded-xl border-2 border-dashed border-[#CBD5E1] hover:border-[#FF6B00] bg-[#F7F8FA] cursor-pointer transition-colors">
        <Upload className="w-6 h-6 text-[#FF6B00] mb-2" />
        <span className="text-sm font-bold text-[#0B1F3A]">
          {fileName ? `Archivo cargado: ${fileName}` : 'Subir archivo .CSV del proveedor'}
        </span>
        <span className="text-xs text-[#64748B] mt-1">
          Acepta separador coma (,) o punto y coma (;) y precios en formato argentino ($ 846.000,00)
        </span>
        <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
      </label>

      {/* Vista previa obligatoria antes de guardar */}
      {previewRows.length > 0 && (
        <div className="space-y-3">
          {/* Selector obligatorio cuando la planilla trae códigos de origen */}
          {csvHasSupplierSku && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <div className="text-xs font-bold text-[#0B1F3A]">
                La planilla contiene códigos de origen del proveedor. Elegí qué criterio aplicar antes de importar:
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer text-xs">
                  <input
                    type="radio"
                    name="csvSkuPolicy"
                    checked={csvSkuPolicy === 'keep'}
                    onChange={() => setCsvSkuPolicy('keep')}
                  />
                  <span>
                    <strong>Conservar código de origen del proveedor</strong> (usa el SKU del archivo)
                  </span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer text-xs">
                  <input
                    type="radio"
                    name="csvSkuPolicy"
                    checked={csvSkuPolicy === 'internal'}
                    onChange={() => setCsvSkuPolicy('internal')}
                  />
                  <span>
                    <strong>Generar código interno de Huerta Hogar</strong> (TIPO-MARCA-MODELO)
                  </span>
                </label>
              </div>
              <div className="text-[11px] text-[#475569]">
                El código original del proveedor siempre queda guardado en <code>sku_origen</code> para trazabilidad.
              </div>
            </div>
          )}

          {collisions.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
              <span>
                Advertencia de colisión: hay SKUs repetidos en esta planilla (
                {collisions.map((c) => `${c.sku} ×${c.count}`).join(', ')}). Revisá el criterio elegido antes de confirmar.
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">
                Crear: {createCount}
              </span>
              <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700">
                Actualizar: {updateCount}
              </span>
              {errorCount > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-red-50 text-red-700">
                  Con error (se omiten): {errorCount}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setRawParsedRows([]);
                  setCsvSkuPolicy('');
                  setFileName('');
                }}
                className="px-3 py-2 rounded-xl border border-[#E2E8F0] text-xs font-bold text-[#475569]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={validRows.length === 0 || importing || needsCsvPolicyChoice}
                onClick={handleConfirmImport}
                className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E55D00] disabled:bg-slate-300 text-white text-xs font-bold"
              >
                {importing
                  ? 'Importando...'
                  : needsCsvPolicyChoice
                  ? 'Elegí un criterio de SKU para continuar'
                  : `Confirmar e importar ${validRows.length} producto(s)`}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F7F8FA] text-[#475569] uppercase">
                <tr>
                  <th className="px-3 py-2">Fila</th>
                  <th className="px-3 py-2">Acción</th>
                  <th className="px-3 py-2">SKU final</th>
                  <th className="px-3 py-2">SKU origen</th>
                  <th className="px-3 py-2">Nombre</th>
                  <th className="px-3 py-2">Precio Lista</th>
                  <th className="px-3 py-2">Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {previewRows.map((row) => (
                  <tr key={row.lineNumber} className={row.status === 'error' ? 'bg-red-50/70' : 'bg-white'}>
                    <td className="px-3 py-2 text-[#64748B]">{row.lineNumber}</td>
                    <td className="px-3 py-2 font-bold">
                      {row.status === 'create' && <span className="text-emerald-700">CREAR</span>}
                      {row.status === 'update' && <span className="text-blue-700">ACTUALIZAR</span>}
                      {row.status === 'error' && (
                        <span className="text-red-700">ERROR: {row.errors.join(', ')}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono font-bold text-[#0B1F3A]">{row.sku || '—'}</td>
                    <td className="px-3 py-2 font-mono text-[#64748B]">{row.sku_origen || '—'}</td>
                    <td className="px-3 py-2">{row.nombre || '—'}</td>
                    <td className="px-3 py-2">
                      {Number.isFinite(row.precio_lista) ? formatARS(row.precio_lista) : 'Inválido'}
                    </td>
                    <td className="px-3 py-2">{row.stock}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
