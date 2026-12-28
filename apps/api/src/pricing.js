/**
 * Motor Automático de Triple Precio — Huerta Hogar
 * Calcula precio_contado, precio_lista_web y precio_mercadolibre en ARS.
 */

export function roundARS(value) {
  return Math.round(Number(value || 0));
}

export function slugify(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export function calcularTriplePrecio({
  costo_proveedor,
  precio_lista_web,
  margen_pct,
  config,
  recargo_meli_override = null,
}) {
  const costo = Number(costo_proveedor || 0);
  let lista = Number(precio_lista_web || 0);

  if ((!lista || lista <= 0) && margen_pct != null && costo > 0) {
    lista = costo * (1 + Number(margen_pct) / 100);
  }

  const descContado = Number(config?.descuento_contado_pct ?? 10);
  const recargoMeli = Number(
    recargo_meli_override != null ? recargo_meli_override : config?.recargo_mercadolibre_pct ?? 18
  );

  const precioLista = roundARS(lista);
  const precioContado = roundARS(precioLista * (1 - descContado / 100));
  const precioMercadoLibre = roundARS(precioLista * (1 + recargoMeli / 100));

  return {
    precio_lista_web: precioLista,
    precio_contado: precioContado,
    precio_mercadolibre: precioMercadoLibre,
    descuento_contado_pct: descContado,
    recargo_mercadolibre_pct: recargoMeli,
    ganancia_bruta_web: roundARS(precioLista - costo),
    ganancia_bruta_contado: roundARS(precioContado - costo),
  };
}
