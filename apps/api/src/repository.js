import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { isDbEnabled, query, verifyDbConnection } from './db.js';
import { calcularTriplePrecio, roundARS, slugify } from './pricing.js';
import {
  config as memConfig,
  categorias as memCategorias,
  productos as memProductos,
  pedidos as memPedidos,
  cajaMovimientos as memCaja,
  comisiones as memComisiones,
} from './store.js';
import { calcularEnvioCP } from '../../../packages/nora-bridge/index.js';

let useDb = false;

export function hashPasswordScrypt(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPasswordScrypt(password, storedHash) {
  if (!storedHash || !String(storedHash).startsWith('scrypt:')) return false;
  const parts = String(storedHash).split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  const derived = scryptSync(String(password || ''), salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

function normalizeRole(role) {
  const r = String(role || '').trim().toLowerCase();
  if (r === 'gerente' || r === 'admin') return 'gerente';
  return 'vendedor';
}

const memOperadores = [
  {
    id: 'op-usuario1',
    username: 'usuario1',
    email: null,
    password_hash: hashPasswordScrypt('1111'),
    nombre: 'usuario1',
    role: 'gerente',
    activo: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

const memStoreSettings = {
  sales_phone: '',
  admin_phone: '',
  contact_email: '',
  whatsapp_number: '',
  updated_at: new Date().toISOString(),
};

const memShippingConfig = {
  caba_costo: 18000,
  caba_demora: 'Entrega en 24 a 48 hs hábiles',
  gba_costo: 24000,
  gba_demora: 'Entrega en 24 a 72 hs hábiles',
  interior_costo: 39000,
  interior_demora: 'Despacho en 24 hs + tránsito 3 a 6 días hábiles',
  envio_gratis_desde: 0,
  updated_at: new Date().toISOString(),
};

const memWhatsappSchedule = {
  id: 1,
  enabled: false,
  interval_hours: 4,
  window_start: '09:00',
  window_end: '20:00',
  max_posts_per_day: 4,
  target_groups: [],
  include_status: false,
  content_rotation: ['oferta', 'lanzamiento', 'tip'],
  last_run_at: null,
  last_product_id: null,
  posts_sent_today: 0,
  posts_today_date: '',
  updated_at: new Date().toISOString(),
};

const memWhatsappLogs = [];

function toNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function mapConfigRow(row) {
  return {
    id: toNum(row.id, 1),
    descuento_contado_pct: toNum(row.descuento_contado_pct, 10),
    recargo_mercadolibre_pct: toNum(row.recargo_mercadolibre_pct, 18),
    comision_vendedor_pct: toNum(row.comision_vendedor_pct, 3.5),
    comision_base: row.comision_base || 'venta_neta',
    cuotas_sin_interes: toNum(row.cuotas_sin_interes, 6),
    whatsapp_nora_numero: row.whatsapp_nora_numero || '',
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

function mapCategoriaRow(row) {
  return {
    id: row.id,
    nombre: row.nombre,
    slug: row.slug,
    recargo_mercadolibre_override:
      row.recargo_mercadolibre_override != null ? toNum(row.recargo_mercadolibre_override) : null,
  };
}

function mapProductoRow(row) {
  return {
    id: row.id,
    sku: row.sku,
    sku_origen: row.sku_origen || null,
    slug: row.slug,
    nombre: row.nombre,
    marca: row.marca,
    categoria_id: row.categoria_id,
    categoria_nombre: row.categoria_nombre || 'General',
    categoria_slug: row.categoria_slug || 'general',
    descripcion: row.descripcion || '',
    imagen_url: row.imagen_url || '',
    costo_proveedor: toNum(row.costo_proveedor),
    stock_actual: toNum(row.stock_actual),
    stock_minimo: toNum(row.stock_minimo, 2),
    precio_lista_web: toNum(row.precio_lista_web),
    precio_contado: toNum(row.precio_contado),
    precio_mercadolibre: toNum(row.precio_mercadolibre),
    activo: Boolean(row.activo),
    destacado: Boolean(row.destacado),
    is_demo: Boolean(row.is_demo),
    meli_item_id: row.meli_item_id || null,
    meli_status: row.meli_status || 'not_published',
    meli_permalink: row.meli_permalink || null,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

export function isUsingDatabase() {
  return useDb;
}

export async function initStorage(logger) {
  if (!isDbEnabled()) {
    useDb = false;
    logger?.warn(
      'NO_DATABASE_URL_FALLBACK: DATABASE_URL no configurada. Usando store.js en memoria (los datos se pierden al reiniciar).'
    );
    return { mode: 'memory-fallback' };
  }

  const check = await verifyDbConnection();
  useDb = true;
  logger?.info({ serverTime: check.serverTime }, 'PostgreSQL conectado correctamente.');

  // Seed inicial solo si configuracion_precios o categorias+productos están vacías
  await ensureSeedIfEmpty(logger);
  return { mode: 'postgresql', serverTime: check.serverTime };
}

async function ensureSeedIfEmpty(logger) {
  try {
    // Asegurar columna sku_origen en productos para trazabilidad de proveedor
    await query('ALTER TABLE IF EXISTS productos ADD COLUMN IF NOT EXISTS sku_origen TEXT');

    // Asegurar tablas whatsapp_schedule_config y whatsapp_broadcast_log
    await query(`
      CREATE TABLE IF NOT EXISTS whatsapp_schedule_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        enabled BOOLEAN NOT NULL DEFAULT FALSE,
        interval_hours INTEGER NOT NULL DEFAULT 4,
        window_start TEXT NOT NULL DEFAULT '09:00',
        window_end TEXT NOT NULL DEFAULT '20:00',
        max_posts_per_day INTEGER NOT NULL DEFAULT 4,
        target_groups JSONB NOT NULL DEFAULT '[]'::jsonb,
        include_status BOOLEAN NOT NULL DEFAULT FALSE,
        content_rotation JSONB NOT NULL DEFAULT '["oferta","lanzamiento","tip"]'::jsonb,
        last_run_at TIMESTAMPTZ,
        last_product_id TEXT,
        posts_sent_today INTEGER NOT NULL DEFAULT 0,
        posts_today_date TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await query(`INSERT INTO whatsapp_schedule_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
    await query(`
      CREATE TABLE IF NOT EXISTS whatsapp_broadcast_log (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        tipo TEXT NOT NULL,
        destino TEXT NOT NULL,
        detalle TEXT NOT NULL DEFAULT '',
        resultado TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // Asegurar tabla operadores y seed inicial usuario1 / 1111 (gerente)
    await query(`
      CREATE TABLE IF NOT EXISTS operadores (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        username TEXT NOT NULL UNIQUE,
        email TEXT,
        password_hash TEXT NOT NULL,
        nombre TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT 'vendedor' CHECK (role IN ('vendedor', 'gerente')),
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    const u1Res = await query('SELECT id FROM operadores WHERE LOWER(username) = LOWER($1) LIMIT 1', ['usuario1']);
    if (u1Res.rows.length === 0) {
      await query(
        `INSERT INTO operadores (username, email, password_hash, nombre, role, activo)
         VALUES ($1, NULL, $2, $3, 'gerente', TRUE)
         ON CONFLICT (username) DO NOTHING`,
        ['usuario1', hashPasswordScrypt('1111'), 'usuario1']
      );
    }

    // Asegurar tabla store_settings automáticamente en Neon/PostgreSQL (vacía por defecto)
    await query(`
      CREATE TABLE IF NOT EXISTS store_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        sales_phone TEXT NOT NULL DEFAULT '',
        admin_phone TEXT NOT NULL DEFAULT '',
        contact_email TEXT NOT NULL DEFAULT '',
        whatsapp_number TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await query(
      `INSERT INTO store_settings (id, sales_phone, admin_phone, contact_email, whatsapp_number)
       VALUES (1, '', '', '', '')
       ON CONFLICT (id) DO NOTHING`
    );
    // Limpiar datos legados de Carale si quedaron persistidos en DB
    await query(
      `UPDATE store_settings
       SET sales_phone = CASE WHEN sales_phone = '+54 9 11 3171-7941' THEN '' ELSE sales_phone END,
           admin_phone = CASE WHEN admin_phone = '+54 9 11 6689-6008' THEN '' ELSE admin_phone END,
           contact_email = CASE WHEN contact_email = 'nexoraone@nexativanews.com.ar' THEN '' ELSE contact_email END,
           whatsapp_number = CASE WHEN whatsapp_number IN ('5491131717941', '5491155550199') THEN '' ELSE whatsapp_number END
       WHERE id = 1`
    ).catch(() => {});

    // Asegurar tabla shipping_config automáticamente en Neon/PostgreSQL
    await query(`
      CREATE TABLE IF NOT EXISTS shipping_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        caba_costo NUMERIC(12,2) NOT NULL DEFAULT 18000,
        caba_demora TEXT NOT NULL DEFAULT 'Entrega en 24 a 48 hs hábiles',
        gba_costo NUMERIC(12,2) NOT NULL DEFAULT 24000,
        gba_demora TEXT NOT NULL DEFAULT 'Entrega en 24 a 72 hs hábiles',
        interior_costo NUMERIC(12,2) NOT NULL DEFAULT 39000,
        interior_demora TEXT NOT NULL DEFAULT 'Despacho en 24 hs + tránsito 3 a 6 días hábiles',
        envio_gratis_desde NUMERIC(12,2) NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await query(
      `INSERT INTO shipping_config (id, caba_costo, caba_demora, gba_costo, gba_demora, interior_costo, interior_demora, envio_gratis_desde)
       VALUES (1, $1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [
        memShippingConfig.caba_costo,
        memShippingConfig.caba_demora,
        memShippingConfig.gba_costo,
        memShippingConfig.gba_demora,
        memShippingConfig.interior_costo,
        memShippingConfig.interior_demora,
        memShippingConfig.envio_gratis_desde,
      ]
    );

    const cfgRes = await query('SELECT COUNT(*)::int AS cnt FROM configuracion_precios');
    if (cfgRes.rows[0]?.cnt === 0) {
      const waNum = process.env.NORA_WHATSAPP_NUMBER || memConfig.whatsapp_nora_numero;
      await query(
        `INSERT INTO configuracion_precios
          (id, descuento_contado_pct, recargo_mercadolibre_pct, comision_vendedor_pct, comision_base, cuotas_sin_interes, whatsapp_nora_numero)
         VALUES (1, $1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING`,
        [
          memConfig.descuento_contado_pct,
          memConfig.recargo_mercadolibre_pct,
          memConfig.comision_vendedor_pct,
          memConfig.comision_base,
          memConfig.cuotas_sin_interes,
          waNum,
        ]
      );
    }

    const catRes = await query('SELECT COUNT(*)::int AS cnt FROM categorias');
    const prodRes = await query('SELECT COUNT(*)::int AS cnt FROM productos');

    if (catRes.rows[0]?.cnt === 0) {
      for (const c of memCategorias) {
        await query(
          `INSERT INTO categorias (nombre, slug, recargo_mercadolibre_override)
           VALUES ($1, $2, $3)
           ON CONFLICT (slug) DO NOTHING`,
          [c.nombre, c.slug, c.recargo_mercadolibre_override]
        );
      }
    }

    if (catRes.rows[0]?.cnt === 0 && prodRes.rows[0]?.cnt === 0) {
      const allCats = (await query('SELECT id, slug FROM categorias')).rows;
      const catBySlug = new Map(allCats.map((c) => [c.slug, c.id]));

      for (const p of memProductos) {
        const catId = catBySlug.get(p.categoria_slug);
        if (!catId) continue;
        await query(
          `INSERT INTO productos (
            sku, slug, nombre, marca, categoria_id, descripcion, imagen_url,
            costo_proveedor, stock_actual, stock_minimo,
            precio_lista_web, precio_contado, precio_mercadolibre,
            activo, destacado, is_demo
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
          ON CONFLICT (sku) DO NOTHING`,
          [
            p.sku,
            p.slug,
            p.nombre,
            p.marca,
            catId,
            p.descripcion,
            p.imagen_url,
            p.costo_proveedor,
            p.stock_actual,
            p.stock_minimo,
            p.precio_lista_web,
            p.precio_contado,
            p.precio_mercadolibre,
            p.activo,
            p.destacado,
            true,
          ]
        );
      }
      logger?.info('Seed inicial de categorías y productos demo insertado en tablas vacías.');
    }
  } catch (err) {
    logger?.warn({ err: err.message }, 'No se pudo verificar/ejecutar seed inicial (asegurate de aplicar packages/db/schema.sql).');
  }
}

// ============================================================================
// CONFIGURACIÓN
// ============================================================================
export async function getConfig() {
  if (!useDb) return memConfig;
  const res = await query('SELECT * FROM configuracion_precios WHERE id = 1');
  if (res.rows.length === 0) return memConfig;
  return mapConfigRow(res.rows[0]);
}

export async function updateConfig(body = {}) {
  if (!useDb) {
    if (body.descuento_contado_pct != null) memConfig.descuento_contado_pct = Number(body.descuento_contado_pct);
    if (body.recargo_mercadolibre_pct != null) memConfig.recargo_mercadolibre_pct = Number(body.recargo_mercadolibre_pct);
    if (body.comision_vendedor_pct != null) memConfig.comision_vendedor_pct = Number(body.comision_vendedor_pct);
    if (body.comision_base) memConfig.comision_base = body.comision_base;
    if (body.cuotas_sin_interes != null) memConfig.cuotas_sin_interes = Number(body.cuotas_sin_interes);
    memConfig.updated_at = new Date().toISOString();

    if (body.recalcular_catalogo !== false) {
      for (const p of memProductos) {
        const cat = memCategorias.find((c) => c.id === p.categoria_id);
        const calc = calcularTriplePrecio({
          costo_proveedor: p.costo_proveedor,
          precio_lista_web: p.precio_lista_web,
          config: memConfig,
          recargo_meli_override: cat?.recargo_mercadolibre_override ?? null,
        });
        p.precio_contado = calc.precio_contado;
        p.precio_mercadolibre = calc.precio_mercadolibre;
        p.updated_at = memConfig.updated_at;
      }
    }
    return memConfig;
  }

  const current = await getConfig();
  const next = {
    descuento_contado_pct:
      body.descuento_contado_pct != null ? Number(body.descuento_contado_pct) : current.descuento_contado_pct,
    recargo_mercadolibre_pct:
      body.recargo_mercadolibre_pct != null ? Number(body.recargo_mercadolibre_pct) : current.recargo_mercadolibre_pct,
    comision_vendedor_pct:
      body.comision_vendedor_pct != null ? Number(body.comision_vendedor_pct) : current.comision_vendedor_pct,
    comision_base: body.comision_base || current.comision_base,
    cuotas_sin_interes:
      body.cuotas_sin_interes != null ? Number(body.cuotas_sin_interes) : current.cuotas_sin_interes,
  };

  const res = await query(
    `UPDATE configuracion_precios
     SET descuento_contado_pct = $1,
         recargo_mercadolibre_pct = $2,
         comision_vendedor_pct = $3,
         comision_base = $4,
         cuotas_sin_interes = $5,
         updated_at = NOW()
     WHERE id = 1
     RETURNING *`,
    [
      next.descuento_contado_pct,
      next.recargo_mercadolibre_pct,
      next.comision_vendedor_pct,
      next.comision_base,
      next.cuotas_sin_interes,
    ]
  );
  const updatedCfg = mapConfigRow(res.rows[0]);

  if (body.recalcular_catalogo !== false) {
    const prodsRes = await query(
      `SELECT p.id, p.costo_proveedor, p.precio_lista_web, c.recargo_mercadolibre_override
       FROM productos p
       LEFT JOIN categorias c ON c.id = p.categoria_id`
    );
    for (const row of prodsRes.rows) {
      const calc = calcularTriplePrecio({
        costo_proveedor: toNum(row.costo_proveedor),
        precio_lista_web: toNum(row.precio_lista_web),
        config: updatedCfg,
        recargo_meli_override:
          row.recargo_mercadolibre_override != null ? toNum(row.recargo_mercadolibre_override) : null,
      });
      await query(
        `UPDATE productos
         SET precio_contado = $1, precio_mercadolibre = $2, updated_at = NOW()
         WHERE id = $3`,
        [calc.precio_contado, calc.precio_mercadolibre, row.id]
      );
    }
  }

  return updatedCfg;
}

// ============================================================================
// CATEGORÍAS
// ============================================================================
export async function getCategorias() {
  if (!useDb) return memCategorias;
  const res = await query(
    'SELECT id, nombre, slug, recargo_mercadolibre_override FROM categorias WHERE activa = TRUE ORDER BY nombre ASC'
  );
  return res.rows.map(mapCategoriaRow);
}

// ============================================================================
// PRODUCTOS
// ============================================================================
export async function getProductos({ q, categoria, destacados } = {}) {
  if (!useDb) {
    let list = memProductos.filter((p) => p.activo);
    if (categoria && categoria !== 'todas') {
      list = list.filter((p) => p.categoria_slug === categoria || p.categoria_id === categoria);
    }
    if (destacados === 'true' || destacados === true) {
      list = list.filter((p) => p.destacado);
    }
    if (q) {
      const term = String(q).toLowerCase();
      list = list.filter(
        (p) =>
          p.nombre.toLowerCase().includes(term) ||
          p.marca.toLowerCase().includes(term) ||
          p.sku.toLowerCase().includes(term)
      );
    }
    return list;
  }

  const conditions = ['p.activo = TRUE'];
  const params = [];

  if (categoria && categoria !== 'todas') {
    params.push(categoria);
    conditions.push(`(c.slug = $${params.length} OR p.categoria_id::text = $${params.length})`);
  }
  if (destacados === 'true' || destacados === true) {
    conditions.push('p.destacado = TRUE');
  }
  if (q) {
    params.push(`%${String(q).trim()}%`);
    conditions.push(
      `(p.nombre ILIKE $${params.length} OR p.marca ILIKE $${params.length} OR p.sku ILIKE $${params.length})`
    );
  }

  const res = await query(
    `SELECT p.*, c.nombre AS categoria_nombre, c.slug AS categoria_slug
     FROM productos p
     LEFT JOIN categorias c ON c.id = p.categoria_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY p.created_at DESC`,
    params
  );
  return res.rows.map(mapProductoRow);
}

export async function getProductoByIdOrSlug(idOrSlug) {
  if (!useDb) {
    return memProductos.find((p) => p.id === idOrSlug || p.slug === idOrSlug) || null;
  }

  const res = await query(
    `SELECT p.*, c.nombre AS categoria_nombre, c.slug AS categoria_slug
     FROM productos p
     LEFT JOIN categorias c ON c.id = p.categoria_id
     WHERE p.id::text = $1 OR p.slug = $1
     LIMIT 1`,
    [String(idOrSlug)]
  );
  return res.rows[0] ? mapProductoRow(res.rows[0]) : null;
}

export async function createProducto(body = {}) {
  const cfg = await getConfig();
  const cats = await getCategorias();
  const cat = cats.find((c) => c.id === body.categoria_id || c.slug === body.categoria_slug) || cats[0];
  const calc = calcularTriplePrecio({
    costo_proveedor: body.costo_proveedor,
    precio_lista_web: body.precio_lista_web,
    margen_pct: body.margen_pct,
    config: cfg,
    recargo_meli_override: cat?.recargo_mercadolibre_override ?? null,
  });

  const slugBase = slugify(`${body.nombre}-${body.marca || ''}`);
  const tipoSeg = slugify(cat?.slug || cat?.nombre || 'GEN').replace(/-/g, '').slice(0, 3).toUpperCase() || 'GEN';
  const marcaSeg = slugify(body.marca || 'HH').replace(/-/g, '').slice(0, 4).toUpperCase() || 'HH';
  const modeloSeg = slugify(body.nombre || 'PROD').replace(/-/g, '').slice(0, 8).toUpperCase() || 'PROD';
  const autoSku = `${tipoSeg}-${marcaSeg}-${modeloSeg}`;
  const sku = String(body.sku || '').trim() || autoSku;
  const skuOrigen = String(body.sku_origen || body.codigo_proveedor || '').trim() || null;
  const imagenUrl =
    body.imagen_url ||
    'https://images.unsplash.com/photo-1584568694244-14fbdf83bd30?auto=format&fit=crop&w=900&q=80';

  if (!useDb) {
    const nuevo = {
      id: randomUUID(),
      sku,
      sku_origen: skuOrigen,
      slug: memProductos.some((p) => p.slug === slugBase) ? `${slugBase}-${Date.now().toString().slice(-4)}` : slugBase,
      nombre: body.nombre.trim(),
      marca: (body.marca || 'Huerta Hogar').trim(),
      categoria_id: cat.id,
      categoria_nombre: cat.nombre,
      categoria_slug: cat.slug,
      descripcion: body.descripcion || 'Electrodoméstico con garantía oficial y envío a todo el país.',
      imagen_url: imagenUrl,
      costo_proveedor: roundARS(body.costo_proveedor),
      stock_actual: Number(body.stock_actual ?? 1),
      stock_minimo: Number(body.stock_minimo ?? 2),
      precio_lista_web: calc.precio_lista_web,
      precio_contado: calc.precio_contado,
      precio_mercadolibre: calc.precio_mercadolibre,
      activo: true,
      destacado: Boolean(body.destacado),
      is_demo: false,
      meli_item_id: null,
      meli_status: 'not_published',
      meli_permalink: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    memProductos.unshift(nuevo);
    return nuevo;
  }

  const slugExists = (await query('SELECT 1 FROM productos WHERE slug = $1 LIMIT 1', [slugBase])).rows.length > 0;
  const finalSlug = slugExists ? `${slugBase}-${Date.now().toString().slice(-4)}` : slugBase;

  const res = await query(
    `INSERT INTO productos (
      sku, sku_origen, slug, nombre, marca, categoria_id, descripcion, imagen_url,
      costo_proveedor, stock_actual, stock_minimo,
      precio_lista_web, precio_contado, precio_mercadolibre,
      activo, destacado, is_demo
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,TRUE,$15,FALSE)
    RETURNING *`,
    [
      sku,
      skuOrigen,
      finalSlug,
      body.nombre.trim(),
      (body.marca || 'Huerta Hogar').trim(),
      cat.id,
      body.descripcion || 'Electrodoméstico con garantía oficial y envío a todo el país.',
      imagenUrl,
      roundARS(body.costo_proveedor),
      Number(body.stock_actual ?? 1),
      Number(body.stock_minimo ?? 2),
      calc.precio_lista_web,
      calc.precio_contado,
      calc.precio_mercadolibre,
      Boolean(body.destacado),
    ]
  );
  return mapProductoRow({ ...res.rows[0], categoria_nombre: cat.nombre, categoria_slug: cat.slug });
}

export async function updateProducto(id, body = {}) {
  const cfg = await getConfig();
  const cats = await getCategorias();

  if (!useDb) {
    const prod = memProductos.find((p) => p.id === id);
    if (!prod) return null;
    if (body.nombre != null) prod.nombre = body.nombre;
    if (body.marca != null) prod.marca = body.marca;
    if (body.descripcion != null) prod.descripcion = body.descripcion;
    if (body.imagen_url != null) prod.imagen_url = body.imagen_url;
    if (body.stock_actual != null) prod.stock_actual = Number(body.stock_actual);
    if (body.stock_minimo != null) prod.stock_minimo = Number(body.stock_minimo);
    if (body.costo_proveedor != null) prod.costo_proveedor = roundARS(body.costo_proveedor);

    const cat = cats.find((c) => c.id === (body.categoria_id || prod.categoria_id));
    if (cat) {
      prod.categoria_id = cat.id;
      prod.categoria_nombre = cat.nombre;
      prod.categoria_slug = cat.slug;
    }

    const calc = calcularTriplePrecio({
      costo_proveedor: prod.costo_proveedor,
      precio_lista_web: body.precio_lista_web ?? prod.precio_lista_web,
      margen_pct: body.margen_pct,
      config: cfg,
      recargo_meli_override: cat?.recargo_mercadolibre_override ?? null,
    });
    prod.precio_lista_web = calc.precio_lista_web;
    prod.precio_contado = calc.precio_contado;
    prod.precio_mercadolibre = calc.precio_mercadolibre;
    prod.updated_at = new Date().toISOString();
    return prod;
  }

  const existing = await getProductoByIdOrSlug(id);
  if (!existing) return null;

  const nombre = body.nombre != null ? body.nombre : existing.nombre;
  const marca = body.marca != null ? body.marca : existing.marca;
  const descripcion = body.descripcion != null ? body.descripcion : existing.descripcion;
  const imagenUrl = body.imagen_url != null ? body.imagen_url : existing.imagen_url;
  const stockActual = body.stock_actual != null ? Number(body.stock_actual) : existing.stock_actual;
  const stockMinimo = body.stock_minimo != null ? Number(body.stock_minimo) : existing.stock_minimo;
  const costoProveedor = body.costo_proveedor != null ? roundARS(body.costo_proveedor) : existing.costo_proveedor;
  const cat = cats.find((c) => c.id === (body.categoria_id || existing.categoria_id)) || cats[0];

  const calc = calcularTriplePrecio({
    costo_proveedor: costoProveedor,
    precio_lista_web: body.precio_lista_web ?? existing.precio_lista_web,
    margen_pct: body.margen_pct,
    config: cfg,
    recargo_meli_override: cat?.recargo_mercadolibre_override ?? null,
  });

  const res = await query(
    `UPDATE productos
     SET nombre = $1, marca = $2, descripcion = $3, imagen_url = $4,
         stock_actual = $5, stock_minimo = $6, costo_proveedor = $7,
         categoria_id = $8, precio_lista_web = $9, precio_contado = $10,
         precio_mercadolibre = $11, updated_at = NOW()
     WHERE id::text = $12
     RETURNING *`,
    [
      nombre,
      marca,
      descripcion,
      imagenUrl,
      stockActual,
      stockMinimo,
      costoProveedor,
      cat.id,
      calc.precio_lista_web,
      calc.precio_contado,
      calc.precio_mercadolibre,
      String(id),
    ]
  );
  return res.rows[0]
    ? mapProductoRow({ ...res.rows[0], categoria_nombre: cat.nombre, categoria_slug: cat.slug })
    : null;
}

export async function updateProductoMeli(id, { meli_status, meli_item_id, meli_permalink }) {
  if (!useDb) {
    const prod = memProductos.find((p) => p.id === id);
    if (!prod) return null;
    if (meli_status !== undefined) prod.meli_status = meli_status;
    if (meli_item_id !== undefined) prod.meli_item_id = meli_item_id;
    if (meli_permalink !== undefined) prod.meli_permalink = meli_permalink;
    prod.updated_at = new Date().toISOString();
    return prod;
  }

  const res = await query(
    `UPDATE productos
     SET meli_status = COALESCE($1, meli_status),
         meli_item_id = COALESCE($2, meli_item_id),
         meli_permalink = COALESCE($3, meli_permalink),
         updated_at = NOW()
     WHERE id::text = $4
     RETURNING *`,
    [meli_status ?? null, meli_item_id ?? null, meli_permalink ?? null, String(id)]
  );
  return res.rows[0] ? mapProductoRow(res.rows[0]) : null;
}

export async function deleteProducto(id) {
  if (!useDb) {
    const idx = memProductos.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    memProductos[idx].activo = false;
    return true;
  }
  const res = await query('UPDATE productos SET activo = FALSE, updated_at = NOW() WHERE id::text = $1 RETURNING id', [
    String(id),
  ]);
  return res.rows.length > 0;
}

// ============================================================================
// STOCK VALORIZADO
// ============================================================================
export async function getStockValorizado() {
  const activos = await getProductos();
  let unidades_totales = 0;
  let valor_costo_proveedor = 0;
  let valor_precio_lista_web = 0;
  let valor_precio_contado = 0;

  for (const p of activos) {
    unidades_totales += p.stock_actual;
    valor_costo_proveedor += p.costo_proveedor * p.stock_actual;
    valor_precio_lista_web += p.precio_lista_web * p.stock_actual;
    valor_precio_contado += p.precio_contado * p.stock_actual;
  }

  const stock_critico = activos
    .filter((p) => p.stock_actual <= p.stock_minimo)
    .map((p) => ({
      id: p.id,
      sku: p.sku,
      nombre: p.nombre,
      marca: p.marca,
      stock_actual: p.stock_actual,
      stock_minimo: p.stock_minimo,
      nivel: p.stock_actual === 0 ? 'agotado' : p.stock_actual < p.stock_minimo ? 'critico' : 'bajo',
    }));

  return {
    productos_activos: activos.length,
    unidades_totales,
    valor_costo_proveedor: roundARS(valor_costo_proveedor),
    valor_precio_lista_web: roundARS(valor_precio_lista_web),
    valor_precio_contado: roundARS(valor_precio_contado),
    ganancia_potencial_lista: roundARS(valor_precio_lista_web - valor_costo_proveedor),
    stock_critico,
  };
}

// ============================================================================
// CAJA DIARIA
// ============================================================================
export async function getCaja() {
  const movimientos = !useDb
    ? [...memCaja].sort((a, b) => new Date(b.fecha) - new Date(a.fecha))
    : (await query('SELECT * FROM caja_movimientos ORDER BY fecha DESC')).rows.map((m) => ({
        id: m.id,
        fecha: m.fecha instanceof Date ? m.fecha.toISOString() : m.fecha,
        tipo: m.tipo,
        categoria_movimiento: m.categoria_movimiento,
        descripcion: m.descripcion,
        medio_pago: m.medio_pago,
        canal: m.canal,
        pedido_id: m.pedido_id,
        monto: toNum(m.monto),
        costo_proveedor_snapshot: toNum(m.costo_proveedor_snapshot),
        ganancia_bruta_snapshot: toNum(m.ganancia_bruta_snapshot),
      }));

  let total_vendido = 0;
  let total_gastos = 0;
  let costo_mercaderia_vendida = 0;

  const por_canal = {
    web: { ventas: 0, monto: 0 },
    whatsapp: { ventas: 0, monto: 0 },
    mercadolibre: { ventas: 0, monto: 0 },
    local: { ventas: 0, monto: 0 },
  };

  for (const m of movimientos) {
    if (m.tipo === 'ingreso') {
      total_vendido += m.monto;
      costo_mercaderia_vendida += m.costo_proveedor_snapshot || 0;
      if (por_canal[m.canal]) {
        por_canal[m.canal].ventas += 1;
        por_canal[m.canal].monto += m.monto;
      }
    } else {
      total_gastos += m.monto;
    }
  }

  const ganancia_bruta = roundARS(total_vendido - costo_mercaderia_vendida);
  const ganancia_neta = roundARS(ganancia_bruta - total_gastos);
  const caja_disponible = roundARS(total_vendido - total_gastos);

  return {
    resumen: {
      total_vendido: roundARS(total_vendido),
      total_gastos: roundARS(total_gastos),
      costo_mercaderia_vendida: roundARS(costo_mercaderia_vendida),
      ganancia_bruta,
      ganancia_neta,
      caja_disponible,
    },
    por_canal,
    movimientos,
  };
}

export async function createGasto({ categoria_movimiento, descripcion, medio_pago, monto }) {
  if (!useDb) {
    const nuevo = {
      id: randomUUID(),
      fecha: new Date().toISOString(),
      tipo: 'egreso',
      categoria_movimiento: categoria_movimiento || 'gasto_operativo',
      descripcion: descripcion.trim(),
      medio_pago: medio_pago || 'efectivo',
      canal: 'local',
      pedido_id: null,
      monto: roundARS(monto),
      costo_proveedor_snapshot: 0,
      ganancia_bruta_snapshot: 0,
    };
    memCaja.push(nuevo);
    return nuevo;
  }

  const res = await query(
    `INSERT INTO caja_movimientos
      (tipo, categoria_movimiento, descripcion, medio_pago, canal, pedido_id, monto, costo_proveedor_snapshot, ganancia_bruta_snapshot)
     VALUES ('egreso', $1, $2, $3, 'local', NULL, $4, 0, 0)
     RETURNING *`,
    [categoria_movimiento || 'gasto_operativo', descripcion.trim(), medio_pago || 'efectivo', roundARS(monto)]
  );
  const m = res.rows[0];
  return {
    id: m.id,
    fecha: m.fecha instanceof Date ? m.fecha.toISOString() : m.fecha,
    tipo: m.tipo,
    categoria_movimiento: m.categoria_movimiento,
    descripcion: m.descripcion,
    medio_pago: m.medio_pago,
    canal: m.canal,
    pedido_id: m.pedido_id,
    monto: toNum(m.monto),
    costo_proveedor_snapshot: 0,
    ganancia_bruta_snapshot: 0,
  };
}

// ============================================================================
// PEDIDOS Y CONTROL DE CALIDAD
// ============================================================================
export async function getPedidos() {
  if (!useDb) return memPedidos;

  const pedsRes = await query('SELECT * FROM pedidos ORDER BY created_at DESC');
  const itemsRes = await query('SELECT * FROM pedido_items');
  const qcRes = await query('SELECT * FROM control_calidad');

  const itemsByPedido = new Map();
  for (const it of itemsRes.rows) {
    const arr = itemsByPedido.get(it.pedido_id) || [];
    arr.push({
      producto_id: it.producto_id,
      nombre_snapshot: it.nombre_snapshot,
      cantidad: toNum(it.cantidad, 1),
      precio_unitario: toNum(it.precio_unitario),
      costo_proveedor_snapshot: toNum(it.costo_proveedor_snapshot),
    });
    itemsByPedido.set(it.pedido_id, arr);
  }

  const qcByPedido = new Map();
  for (const qc of qcRes.rows) {
    qcByPedido.set(qc.pedido_id, {
      foto_1_url: qc.foto_1_url || '',
      foto_2_url: qc.foto_2_url || '',
      embalaje_ok: Boolean(qc.embalaje_ok),
      accesorios_ok: Boolean(qc.accesorios_ok),
      encendido_ok: Boolean(qc.encendido_ok),
      observaciones: qc.observaciones || '',
    });
  }

  return pedsRes.rows.map((p) => ({
    id: p.id,
    codigo: p.codigo,
    cliente_nombre: p.cliente_nombre,
    cliente_telefono: p.cliente_telefono,
    cliente_cp: p.cliente_cp || '',
    zona_envio: p.zona_envio,
    canal: p.canal,
    medio_pago: p.medio_pago,
    estado: p.estado,
    subtotal: toNum(p.subtotal),
    costo_envio: toNum(p.costo_envio),
    total: toNum(p.total),
    vendedor_nombre: p.vendedor_nombre,
    items: itemsByPedido.get(p.id) || [],
    control_calidad: qcByPedido.get(p.id) || {
      foto_1_url: '',
      foto_2_url: '',
      embalaje_ok: false,
      accesorios_ok: false,
      encendido_ok: false,
      observaciones: '',
    },
    created_at: p.created_at instanceof Date ? p.created_at.toISOString() : p.created_at,
  }));
}

export async function createPedido(body = {}) {
  const prod = await getProductoByIdOrSlug(body.producto_id || body.producto_slug);
  if (!prod) return null;

  const cantidad = Math.max(1, Number(body.cantidad || 1));
  const envioInfo = body.cliente_cp ? calcularEnvioCP(body.cliente_cp) : null;
  const costoEnvio = envioInfo ? envioInfo.costo : 0;
  const medioPago = body.medio_pago || 'transferencia';
  const precioUnitario =
    medioPago === 'transferencia' || medioPago === 'efectivo' ? prod.precio_contado : prod.precio_lista_web;
  const subtotal = roundARS(precioUnitario * cantidad);
  const total = roundARS(subtotal + costoEnvio);

  if (!useDb) {
    const memProd = memProductos.find((p) => p.id === prod.id);
    if (memProd && memProd.stock_actual >= cantidad) {
      memProd.stock_actual -= cantidad;
    }
    const codigo = `HH-2026-${String(memPedidos.length + 101).padStart(4, '0')}`;
    const nuevoPedido = {
      id: randomUUID(),
      codigo,
      cliente_nombre: String(body.cliente_nombre || 'Cliente Web / Nora').trim(),
      cliente_telefono: String(body.cliente_telefono || 'A confirmar por WhatsApp').trim(),
      cliente_cp: String(body.cliente_cp || ''),
      zona_envio: envioInfo ? envioInfo.zona : 'A coordinar con Nora',
      canal: body.canal || 'whatsapp',
      medio_pago: medioPago,
      estado: 'pendiente',
      subtotal,
      costo_envio: costoEnvio,
      total,
      vendedor_nombre: 'Nora (Asistente)',
      items: [
        {
          producto_id: prod.id,
          nombre_snapshot: prod.nombre,
          cantidad,
          precio_unitario: precioUnitario,
          costo_proveedor_snapshot: prod.costo_proveedor,
        },
      ],
      control_calidad: {
        foto_1_url: '',
        foto_2_url: '',
        embalaje_ok: false,
        accesorios_ok: false,
        encendido_ok: false,
        observaciones: '',
      },
      created_at: new Date().toISOString(),
    };
    memPedidos.unshift(nuevoPedido);
    return { pedido: nuevoPedido, producto: prod };
  }

  if (prod.stock_actual >= cantidad) {
    await query('UPDATE productos SET stock_actual = stock_actual - $1, updated_at = NOW() WHERE id = $2', [
      cantidad,
      prod.id,
    ]);
  }

  const countRes = await query('SELECT COUNT(*)::int AS cnt FROM pedidos');
  const codigo = `HH-2026-${String((countRes.rows[0]?.cnt || 0) + 101).padStart(4, '0')}-${Date.now().toString().slice(-3)}`;

  const pedRes = await query(
    `INSERT INTO pedidos
      (codigo, cliente_nombre, cliente_telefono, cliente_cp, zona_envio, canal, medio_pago, estado, subtotal, costo_envio, total, vendedor_nombre)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'pendiente',$8,$9,$10,'Nora (Asistente)')
     RETURNING *`,
    [
      codigo,
      String(body.cliente_nombre || 'Cliente Web / Nora').trim(),
      String(body.cliente_telefono || 'A confirmar por WhatsApp').trim(),
      String(body.cliente_cp || ''),
      envioInfo ? envioInfo.zona : 'A coordinar con Nora',
      body.canal || 'whatsapp',
      medioPago,
      subtotal,
      costoEnvio,
      total,
    ]
  );
  const ped = pedRes.rows[0];

  await query(
    `INSERT INTO pedido_items (pedido_id, producto_id, nombre_snapshot, cantidad, precio_unitario, costo_proveedor_snapshot)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [ped.id, prod.id, prod.nombre, cantidad, precioUnitario, prod.costo_proveedor]
  );

  await query('INSERT INTO control_calidad (pedido_id) VALUES ($1) ON CONFLICT (pedido_id) DO NOTHING', [ped.id]);

  return {
    producto: prod,
    pedido: {
      id: ped.id,
      codigo: ped.codigo,
      cliente_nombre: ped.cliente_nombre,
      cliente_telefono: ped.cliente_telefono,
      cliente_cp: ped.cliente_cp,
      zona_envio: ped.zona_envio,
      canal: ped.canal,
      medio_pago: ped.medio_pago,
      estado: ped.estado,
      subtotal: toNum(ped.subtotal),
      costo_envio: toNum(ped.costo_envio),
      total: toNum(ped.total),
      vendedor_nombre: ped.vendedor_nombre,
      items: [
        {
          producto_id: prod.id,
          nombre_snapshot: prod.nombre,
          cantidad,
          precio_unitario: precioUnitario,
          costo_proveedor_snapshot: prod.costo_proveedor,
        },
      ],
      control_calidad: {
        foto_1_url: '',
        foto_2_url: '',
        embalaje_ok: false,
        accesorios_ok: false,
        encendido_ok: false,
        observaciones: '',
      },
      created_at: ped.created_at instanceof Date ? ped.created_at.toISOString() : ped.created_at,
    },
  };
}

export async function updatePedidoCalidad(id, body = {}) {
  if (!useDb) {
    const ped = memPedidos.find((p) => p.id === id);
    if (!ped) return null;
    ped.control_calidad = {
      ...ped.control_calidad,
      foto_1_url: body.foto_1_url ?? ped.control_calidad.foto_1_url,
      foto_2_url: body.foto_2_url ?? ped.control_calidad.foto_2_url,
      embalaje_ok: body.embalaje_ok ?? ped.control_calidad.embalaje_ok,
      accesorios_ok: body.accesorios_ok ?? ped.control_calidad.accesorios_ok,
      encendido_ok: body.encendido_ok ?? ped.control_calidad.encendido_ok,
      observaciones: body.observaciones ?? ped.control_calidad.observaciones,
    };
    if (body.estado) ped.estado = body.estado;
    return ped;
  }

  const pedRes = await query('SELECT * FROM pedidos WHERE id::text = $1 LIMIT 1', [String(id)]);
  if (pedRes.rows.length === 0) return null;

  await query(
    `INSERT INTO control_calidad (pedido_id, foto_1_url, foto_2_url, embalaje_ok, accesorios_ok, encendido_ok, observaciones)
     VALUES ($1, COALESCE($2, ''), COALESCE($3, ''), COALESCE($4, FALSE), COALESCE($5, FALSE), COALESCE($6, FALSE), COALESCE($7, ''))
     ON CONFLICT (pedido_id) DO UPDATE SET
       foto_1_url = COALESCE($2, control_calidad.foto_1_url),
       foto_2_url = COALESCE($3, control_calidad.foto_2_url),
       embalaje_ok = COALESCE($4, control_calidad.embalaje_ok),
       accesorios_ok = COALESCE($5, control_calidad.accesorios_ok),
       encendido_ok = COALESCE($6, control_calidad.encendido_ok),
       observaciones = COALESCE($7, control_calidad.observaciones)`,
    [
      pedRes.rows[0].id,
      body.foto_1_url ?? null,
      body.foto_2_url ?? null,
      body.embalaje_ok ?? null,
      body.accesorios_ok ?? null,
      body.encendido_ok ?? null,
      body.observaciones ?? null,
    ]
  );

  if (body.estado) {
    await query('UPDATE pedidos SET estado = $1, updated_at = NOW() WHERE id = $2', [body.estado, pedRes.rows[0].id]);
  }

  const all = await getPedidos();
  return all.find((p) => p.id === pedRes.rows[0].id) || null;
}

// ============================================================================
// COMISIONES
// ============================================================================
export async function getComisiones() {
  const cfg = await getConfig();
  const items = !useDb
    ? memComisiones
    : (
        await query(
          `SELECT c.*, p.codigo AS codigo_pedido
           FROM comisiones c
           LEFT JOIN pedidos p ON p.id = c.pedido_id
           ORDER BY c.created_at DESC`
        )
      ).rows.map((c) => ({
        id: c.id,
        vendedor_nombre: c.vendedor_nombre,
        pedido_id: c.pedido_id,
        codigo_pedido: c.codigo_pedido || '',
        base_calculo: toNum(c.base_calculo),
        porcentaje_aplicado: toNum(c.porcentaje_aplicado),
        monto_comision: toNum(c.monto_comision),
        estado: c.estado,
        liquidado_at: c.liquidado_at instanceof Date ? c.liquidado_at.toISOString() : c.liquidado_at,
        created_at: c.created_at instanceof Date ? c.created_at.toISOString() : c.created_at,
      }));

  const acumulado = items.filter((c) => c.estado === 'acumulado').reduce((acc, c) => acc + c.monto_comision, 0);
  const pendiente = items.filter((c) => c.estado === 'pendiente').reduce((acc, c) => acc + c.monto_comision, 0);
  const pagado = items.filter((c) => c.estado === 'pagado').reduce((acc, c) => acc + c.monto_comision, 0);

  return {
    resumen: {
      acumulado: roundARS(acumulado),
      pendiente: roundARS(pendiente),
      pagado: roundARS(pagado),
      total_a_liquidar: roundARS(acumulado + pendiente),
      porcentaje_actual: cfg.comision_vendedor_pct,
      base_actual: cfg.comision_base,
    },
    items,
  };
}

export async function liquidarComisiones() {
  const now = new Date().toISOString();

  if (!useDb) {
    let liquidadas = 0;
    let monto_total = 0;
    for (const c of memComisiones) {
      if (c.estado === 'acumulado' || c.estado === 'pendiente') {
        c.estado = 'pagado';
        c.liquidado_at = now;
        liquidadas += 1;
        monto_total += c.monto_comision;
      }
    }
    if (monto_total > 0) {
      memCaja.push({
        id: randomUUID(),
        fecha: now,
        tipo: 'egreso',
        categoria_movimiento: 'comision_vendedor',
        descripcion: `Liquidación de comisiones (${liquidadas} ventas)`,
        medio_pago: 'transferencia',
        canal: 'local',
        pedido_id: null,
        monto: roundARS(monto_total),
        costo_proveedor_snapshot: 0,
        ganancia_bruta_snapshot: 0,
      });
    }
    return { ok: true, liquidadas, monto_total: roundARS(monto_total) };
  }

  const upd = await query(
    `UPDATE comisiones
     SET estado = 'pagado', liquidado_at = NOW()
     WHERE estado IN ('acumulado', 'pendiente')
     RETURNING monto_comision`
  );
  const liquidadas = upd.rows.length;
  const monto_total = roundARS(upd.rows.reduce((acc, r) => acc + toNum(r.monto_comision), 0));

  if (monto_total > 0) {
    await query(
      `INSERT INTO caja_movimientos
        (tipo, categoria_movimiento, descripcion, medio_pago, canal, pedido_id, monto, costo_proveedor_snapshot, ganancia_bruta_snapshot)
       VALUES ('egreso', 'comision_vendedor', $1, 'transferencia', 'local', NULL, $2, 0, 0)`,
      [`Liquidación de comisiones (${liquidadas} ventas)`, monto_total]
    );
  }

  return { ok: true, liquidadas, monto_total };
}

// ============================================================================
// DEMO SUMMARY & PURGE
// ============================================================================
export async function getDemoSummary() {
  if (!useDb) {
    const demoProductos = memProductos.filter((p) => p.activo && p.is_demo).length;
    const demoPedidos = memPedidos.filter((p) => p.id.startsWith('ped-10')).length;
    const demoCaja = memCaja.filter((m) => m.id.startsWith('mov-')).length;
    const demoComisiones = memComisiones.filter((c) => c.id.startsWith('com-')).length;
    return {
      productos_demo: demoProductos,
      pedidos_demo: demoPedidos,
      caja_demo: demoCaja,
      comisiones_demo: demoComisiones,
      total_demo: demoProductos + demoPedidos + demoCaja + demoComisiones,
    };
  }

  const demoProductos = (await query('SELECT COUNT(*)::int AS cnt FROM productos WHERE activo = TRUE AND is_demo = TRUE'))
    .rows[0]?.cnt || 0;
  let demoPedidos = 0;
  let demoCaja = 0;
  let demoComisiones = 0;
  try {
    demoPedidos = (await query('SELECT COUNT(*)::int AS cnt FROM pedidos WHERE is_demo = TRUE')).rows[0]?.cnt || 0;
    demoCaja = (await query('SELECT COUNT(*)::int AS cnt FROM caja_movimientos WHERE is_demo = TRUE')).rows[0]?.cnt || 0;
    demoComisiones = (await query('SELECT COUNT(*)::int AS cnt FROM comisiones WHERE is_demo = TRUE')).rows[0]?.cnt || 0;
  } catch {
    // Si todavía no se aplicó schema_patch.sql, solo cuenta productos_demo
  }

  return {
    productos_demo: demoProductos,
    pedidos_demo: demoPedidos,
    caja_demo: demoCaja,
    comisiones_demo: demoComisiones,
    total_demo: demoProductos + demoPedidos + demoCaja + demoComisiones,
  };
}

export async function purgeDemo() {
  if (!useDb) {
    let deletedProductos = 0;
    for (let i = memProductos.length - 1; i >= 0; i--) {
      if (memProductos[i].is_demo) {
        memProductos.splice(i, 1);
        deletedProductos++;
      }
    }
    let deletedPedidos = 0;
    for (let i = memPedidos.length - 1; i >= 0; i--) {
      if (memPedidos[i].id.startsWith('ped-10')) {
        memPedidos.splice(i, 1);
        deletedPedidos++;
      }
    }
    let deletedCaja = 0;
    for (let i = memCaja.length - 1; i >= 0; i--) {
      if (memCaja[i].id.startsWith('mov-')) {
        memCaja.splice(i, 1);
        deletedCaja++;
      }
    }
    let deletedComisiones = 0;
    for (let i = memComisiones.length - 1; i >= 0; i--) {
      if (memComisiones[i].id.startsWith('com-')) {
        memComisiones.splice(i, 1);
        deletedComisiones++;
      }
    }
    return {
      ok: true,
      deleted: {
        productos: deletedProductos,
        pedidos: deletedPedidos,
        caja_movimientos: deletedCaja,
        comisiones: deletedComisiones,
      },
    };
  }

  let deletedComisiones = 0;
  let deletedCaja = 0;
  let deletedPedidos = 0;
  try {
    deletedComisiones = (await query('DELETE FROM comisiones WHERE is_demo = TRUE RETURNING id')).rows.length;
    deletedCaja = (await query('DELETE FROM caja_movimientos WHERE is_demo = TRUE RETURNING id')).rows.length;
    deletedPedidos = (await query('DELETE FROM pedidos WHERE is_demo = TRUE RETURNING id')).rows.length;
  } catch {
    // Si todavía no se aplicó schema_patch.sql
  }
  const deletedProductos = (await query('DELETE FROM productos WHERE is_demo = TRUE RETURNING id')).rows.length;

  return {
    ok: true,
    deleted: {
      productos: deletedProductos,
      pedidos: deletedPedidos,
      caja_movimientos: deletedCaja,
      comisiones: deletedComisiones,
    },
  };
}

// ============================================================================
// DATOS DE CONTACTO DE LA TIENDA (store_settings)
// ============================================================================
export async function getStoreSettings() {
  if (!useDb) return { ...memStoreSettings };
  try {
    const res = await query('SELECT * FROM store_settings WHERE id = 1');
    if (res.rows.length === 0) return { ...memStoreSettings };
    const row = res.rows[0];
    return {
      sales_phone: row.sales_phone ?? '',
      admin_phone: row.admin_phone ?? '',
      contact_email: row.contact_email ?? '',
      whatsapp_number: row.whatsapp_number ?? '',
      updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
    };
  } catch {
    return { ...memStoreSettings };
  }
}

export async function updateStoreSettings(body = {}) {
  const current = await getStoreSettings();
  const next = {
    sales_phone: body.sales_phone !== undefined ? String(body.sales_phone).trim() : current.sales_phone,
    admin_phone: body.admin_phone !== undefined ? String(body.admin_phone).trim() : current.admin_phone,
    contact_email: body.contact_email !== undefined ? String(body.contact_email).trim() : current.contact_email,
    whatsapp_number:
      body.whatsapp_number !== undefined
        ? String(body.whatsapp_number).replace(/\D/g, '').trim()
        : current.whatsapp_number,
  };

  if (!useDb) {
    Object.assign(memStoreSettings, next, { updated_at: new Date().toISOString() });
    memConfig.whatsapp_nora_numero = next.whatsapp_number;
    return { ...memStoreSettings };
  }

  const res = await query(
    `INSERT INTO store_settings (id, sales_phone, admin_phone, contact_email, whatsapp_number, updated_at)
     VALUES (1, $1, $2, $3, $4, NOW())
     ON CONFLICT (id) DO UPDATE SET
       sales_phone = EXCLUDED.sales_phone,
       admin_phone = EXCLUDED.admin_phone,
       contact_email = EXCLUDED.contact_email,
       whatsapp_number = EXCLUDED.whatsapp_number,
       updated_at = NOW()
     RETURNING *`,
    [next.sales_phone, next.admin_phone, next.contact_email, next.whatsapp_number]
  );

  // Mantener sincronizado whatsapp_nora_numero en configuracion_precios
  await query('UPDATE configuracion_precios SET whatsapp_nora_numero = $1, updated_at = NOW() WHERE id = 1', [
    next.whatsapp_number,
  ]).catch(() => {});

  const row = res.rows[0];
  return {
    sales_phone: row.sales_phone ?? '',
    admin_phone: row.admin_phone ?? '',
    contact_email: row.contact_email ?? '',
    whatsapp_number: row.whatsapp_number ?? '',
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

// ============================================================================
// TARIFAS DE ENVÍO CONFIGURABLES (shipping_config)
// ============================================================================
export async function getShippingConfig() {
  if (!useDb) return { ...memShippingConfig };
  try {
    const res = await query('SELECT * FROM shipping_config WHERE id = 1');
    if (res.rows.length === 0) return { ...memShippingConfig };
    const row = res.rows[0];
    return {
      caba_costo: toNum(row.caba_costo, memShippingConfig.caba_costo),
      caba_demora: row.caba_demora || memShippingConfig.caba_demora,
      gba_costo: toNum(row.gba_costo, memShippingConfig.gba_costo),
      gba_demora: row.gba_demora || memShippingConfig.gba_demora,
      interior_costo: toNum(row.interior_costo, memShippingConfig.interior_costo),
      interior_demora: row.interior_demora || memShippingConfig.interior_demora,
      envio_gratis_desde: toNum(row.envio_gratis_desde, 0),
      updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
    };
  } catch {
    return { ...memShippingConfig };
  }
}

export async function updateShippingConfig(body = {}) {
  const current = await getShippingConfig();
  const next = {
    caba_costo: Math.max(0, toNum(body.caba_costo, current.caba_costo)),
    caba_demora: String(body.caba_demora ?? current.caba_demora).trim() || memShippingConfig.caba_demora,
    gba_costo: Math.max(0, toNum(body.gba_costo, current.gba_costo)),
    gba_demora: String(body.gba_demora ?? current.gba_demora).trim() || memShippingConfig.gba_demora,
    interior_costo: Math.max(0, toNum(body.interior_costo, current.interior_costo)),
    interior_demora: String(body.interior_demora ?? current.interior_demora).trim() || memShippingConfig.interior_demora,
    envio_gratis_desde: Math.max(0, toNum(body.envio_gratis_desde, current.envio_gratis_desde)),
  };

  if (!useDb) {
    Object.assign(memShippingConfig, next, { updated_at: new Date().toISOString() });
    return { ...memShippingConfig };
  }

  const res = await query(
    `INSERT INTO shipping_config (id, caba_costo, caba_demora, gba_costo, gba_demora, interior_costo, interior_demora, envio_gratis_desde, updated_at)
     VALUES (1, $1, $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (id) DO UPDATE SET
       caba_costo = EXCLUDED.caba_costo,
       caba_demora = EXCLUDED.caba_demora,
       gba_costo = EXCLUDED.gba_costo,
       gba_demora = EXCLUDED.gba_demora,
       interior_costo = EXCLUDED.interior_costo,
       interior_demora = EXCLUDED.interior_demora,
       envio_gratis_desde = EXCLUDED.envio_gratis_desde,
       updated_at = NOW()
     RETURNING *`,
    [
      next.caba_costo,
      next.caba_demora,
      next.gba_costo,
      next.gba_demora,
      next.interior_costo,
      next.interior_demora,
      next.envio_gratis_desde,
    ]
  );

  const row = res.rows[0];
  return {
    caba_costo: toNum(row.caba_costo, next.caba_costo),
    caba_demora: row.caba_demora || next.caba_demora,
    gba_costo: toNum(row.gba_costo, next.gba_costo),
    gba_demora: row.gba_demora || next.gba_demora,
    interior_costo: toNum(row.interior_costo, next.interior_costo),
    interior_demora: row.interior_demora || next.interior_demora,
    envio_gratis_desde: toNum(row.envio_gratis_desde, next.envio_gratis_desde),
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

// ============================================================================
// IMPORTACIÓN MASIVA / UPSERT DE CATÁLOGO POR SKU (NUNCA BORRA EXISTENTES)
// ============================================================================
export async function importProductos(items = []) {
  const cfg = await getConfig();
  const cats = await getCategorias();

  let created = 0;
  let updated = 0;
  const errors = [];

  function findCategory(rawCat) {
    if (!rawCat) return cats[0];
    const needle = slugify(String(rawCat));
    return (
      cats.find(
        (c) =>
          c.slug === needle ||
          slugify(c.nombre) === needle ||
          c.nombre.toLowerCase().includes(String(rawCat).trim().toLowerCase()) ||
          needle.includes(c.slug)
      ) || cats[0]
    );
  }

  for (let i = 0; i < items.length; i++) {
    const row = items[i] || {};
    const sku = String(row.sku || '').trim();
    const nombre = String(row.nombre || '').trim();
    const precioLista = roundARS(row.precio_lista ?? row.precio_lista_web);

    if (!sku || !nombre || !precioLista || precioLista <= 0) {
      errors.push({
        index: i + 1,
        sku: sku || '(sin SKU)',
        error: 'SKU, nombre y precio_lista (> 0) son obligatorios',
      });
      continue;
    }

    const cat = findCategory(row.categoria || row.categoria_id || row.categoria_slug);
    const marca = String(row.marca || 'Huerta Hogar').trim();
    const stock = Math.max(0, Math.round(Number(row.stock ?? row.stock_actual ?? 0) || 0));
    const costoProv =
      row.costo_proveedor != null && Number(row.costo_proveedor) > 0
        ? roundARS(row.costo_proveedor)
        : roundARS(precioLista * 0.65);

    const calc = calcularTriplePrecio({
      costo_proveedor: costoProv,
      precio_lista_web: precioLista,
      config: cfg,
      recargo_meli_override: cat?.recargo_mercadolibre_override ?? null,
    });

    const precioContado =
      row.precio_contado != null && Number(row.precio_contado) > 0
        ? roundARS(row.precio_contado)
        : calc.precio_contado;
    const skuOrigen = String(row.sku_origen || row.codigo_proveedor || '').trim() || null;
    const imagenUrl = String(row.imagen_url || '').trim();
    const descripcion = String(row.descripcion || '').trim();

    try {
      if (!useDb) {
        const existing = memProductos.find((p) => p.sku.toLowerCase() === sku.toLowerCase());
        if (existing) {
          existing.nombre = nombre;
          existing.marca = marca;
          existing.categoria_id = cat.id;
          existing.categoria_nombre = cat.nombre;
          existing.categoria_slug = cat.slug;
          existing.precio_lista_web = precioLista;
          existing.precio_contado = precioContado;
          existing.precio_mercadolibre = calc.precio_mercadolibre;
          existing.stock_actual = stock;
          if (skuOrigen) existing.sku_origen = skuOrigen;
          if (imagenUrl) existing.imagen_url = imagenUrl;
          if (descripcion) existing.descripcion = descripcion;
          existing.activo = true;
          existing.is_demo = false;
          existing.updated_at = new Date().toISOString();
          updated++;
        } else {
          const slugBase = slugify(`${nombre}-${marca}`);
          const slug = memProductos.some((p) => p.slug === slugBase)
            ? `${slugBase}-${Date.now().toString().slice(-4)}-${i}`
            : slugBase;
          memProductos.unshift({
            id: randomUUID(),
            sku,
            sku_origen: skuOrigen,
            slug,
            nombre,
            marca,
            categoria_id: cat.id,
            categoria_nombre: cat.nombre,
            categoria_slug: cat.slug,
            descripcion: descripcion || 'Electrodoméstico con garantía oficial y envío asegurado a todo el país.',
            imagen_url:
              imagenUrl ||
              'https://images.unsplash.com/photo-1584568694244-14fbdf83bd30?auto=format&fit=crop&w=900&q=80',
            costo_proveedor: costoProv,
            stock_actual: stock,
            stock_minimo: 2,
            precio_lista_web: precioLista,
            precio_contado: precioContado,
            precio_mercadolibre: calc.precio_mercadolibre,
            activo: true,
            destacado: false,
            is_demo: false,
            meli_item_id: null,
            meli_status: 'not_published',
            meli_permalink: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
          created++;
        }
        continue;
      }

      const existingRes = await query('SELECT id, sku_origen, imagen_url, descripcion FROM productos WHERE LOWER(sku) = LOWER($1) LIMIT 1', [
        sku,
      ]);
      if (existingRes.rows.length > 0) {
        const ex = existingRes.rows[0];
        await query(
          `UPDATE productos
           SET nombre = $1,
               marca = $2,
               categoria_id = $3,
               precio_lista_web = $4,
               precio_contado = $5,
               precio_mercadolibre = $6,
               stock_actual = $7,
               sku_origen = $8,
               imagen_url = $9,
               descripcion = $10,
               activo = TRUE,
               is_demo = FALSE,
               updated_at = NOW()
           WHERE id = $11`,
          [
            nombre,
            marca,
            cat.id,
            precioLista,
            precioContado,
            calc.precio_mercadolibre,
            stock,
            skuOrigen || ex.sku_origen,
            imagenUrl || ex.imagen_url,
            descripcion || ex.descripcion,
            ex.id,
          ]
        );
        updated++;
      } else {
        const slugBase = slugify(`${nombre}-${marca}`);
        const slugCheck = await query('SELECT 1 FROM productos WHERE slug = $1 LIMIT 1', [slugBase]);
        const finalSlug = slugCheck.rows.length > 0 ? `${slugBase}-${Date.now().toString().slice(-4)}-${i}` : slugBase;
        await query(
          `INSERT INTO productos (
            sku, sku_origen, slug, nombre, marca, categoria_id, descripcion, imagen_url,
            costo_proveedor, stock_actual, stock_minimo,
            precio_lista_web, precio_contado, precio_mercadolibre,
            activo, destacado, is_demo
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,2,$11,$12,$13,TRUE,FALSE,FALSE)`,
          [
            sku,
            skuOrigen,
            finalSlug,
            nombre,
            marca,
            cat.id,
            descripcion || 'Electrodoméstico con garantía oficial y envío asegurado a todo el país.',
            imagenUrl || 'https://images.unsplash.com/photo-1584568694244-14fbdf83bd30?auto=format&fit=crop&w=900&q=80',
            costoProv,
            stock,
            precioLista,
            precioContado,
            calc.precio_mercadolibre,
          ]
        );
        created++;
      }
    } catch (err) {
      errors.push({ index: i + 1, sku, error: err?.message || 'Error al guardar' });
    }
  }

  return { ok: true, created, updated, errors };
}

// ============================================================================
// AUDITORÍA DE CATÁLOGO PARA NORA (GET /api/products/audit)
// No marca como error el formato de SKU de origen; solo alerta duplicados reales,
// precios ilógicos o datos incompletos.
// ============================================================================
export async function auditProductos() {
  const activos = await getProductos();
  const skuCounts = new Map();
  for (const p of activos) {
    const key = String(p.sku || '').trim().toLowerCase();
    skuCounts.set(key, (skuCounts.get(key) || 0) + 1);
  }

  const alerts = [];
  for (const p of activos) {
    const key = String(p.sku || '').trim().toLowerCase();
    const issues = [];

    if (!key) {
      issues.push('Sin SKU asignado');
    } else if ((skuCounts.get(key) || 0) > 1) {
      issues.push(`SKU duplicado (${p.sku})`);
    }

    if (!p.nombre || !p.nombre.trim()) issues.push('Falta nombre');
    if (!p.marca || !p.marca.trim()) issues.push('Falta marca');
    if (!p.imagen_url || !p.imagen_url.trim()) issues.push('Falta imagen');
    if (p.precio_lista_web <= 0 || p.precio_contado <= 0) {
      issues.push('Precio en cero o negativo');
    } else if (p.precio_contado > p.precio_lista_web) {
      issues.push('Precio contado mayor al precio lista');
    } else if (p.costo_proveedor > 0 && p.precio_lista_web < p.costo_proveedor) {
      issues.push('Precio lista menor al costo proveedor');
    }

    if (issues.length > 0) {
      alerts.push({
        id: p.id,
        sku: p.sku,
        sku_origen: p.sku_origen || null,
        nombre: p.nombre,
        issues,
      });
    }
  }

  return {
    total_activos: activos.length,
    total_alertas: alerts.length,
    alerts,
  };
}

// ============================================================================
// OPERADORES / USUARIOS INTERNOS (username + scrypt hash, sin correo)
// ============================================================================
function mapOperadorPublic(row) {
  return {
    id: row.id,
    username: row.username,
    nombre: row.nombre || row.username,
    role: row.role,
    activo: Boolean(row.activo),
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

export async function authenticateOperador(usernameRaw, password) {
  const username = String(usernameRaw || '').trim().toLowerCase();
  if (!username || !password) return null;

  if (!useDb) {
    const op = memOperadores.find((o) => o.username.toLowerCase() === username);
    if (!op || !op.activo) return null;
    if (!verifyPasswordScrypt(password, op.password_hash)) return null;
    return mapOperadorPublic(op);
  }

  const res = await query('SELECT * FROM operadores WHERE LOWER(username) = LOWER($1) LIMIT 1', [username]);
  const op = res.rows[0];
  if (!op || !op.activo) return null;
  if (!verifyPasswordScrypt(password, op.password_hash)) return null;
  return mapOperadorPublic(op);
}

export async function getOperadores() {
  if (!useDb) {
    return memOperadores.map(mapOperadorPublic);
  }
  const res = await query('SELECT * FROM operadores ORDER BY created_at ASC');
  return res.rows.map(mapOperadorPublic);
}

export async function createOperador({ username, password, role }) {
  const cleanUser = String(username || '').trim();
  if (!cleanUser || !password || String(password).length < 4) {
    throw new Error('Ingresá un nombre de operador y una clave de al menos 4 caracteres.');
  }
  const normRole = normalizeRole(role);
  const hash = hashPasswordScrypt(password);

  if (!useDb) {
    if (memOperadores.some((o) => o.username.toLowerCase() === cleanUser.toLowerCase())) {
      throw new Error(`El operador "${cleanUser}" ya existe.`);
    }
    const nuevo = {
      id: randomUUID(),
      username: cleanUser,
      email: null,
      password_hash: hash,
      nombre: cleanUser,
      role: normRole,
      activo: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    memOperadores.push(nuevo);
    return mapOperadorPublic(nuevo);
  }

  const exists = await query('SELECT 1 FROM operadores WHERE LOWER(username) = LOWER($1) LIMIT 1', [cleanUser]);
  if (exists.rows.length > 0) {
    throw new Error(`El operador "${cleanUser}" ya existe.`);
  }

  const res = await query(
    `INSERT INTO operadores (username, email, password_hash, nombre, role, activo)
     VALUES ($1, NULL, $2, $3, $4, TRUE)
     RETURNING *`,
    [cleanUser, hash, cleanUser, normRole]
  );
  return mapOperadorPublic(res.rows[0]);
}

export async function updateOperador(id, body = {}, currentUser = null) {
  if (!useDb) {
    const op = memOperadores.find((o) => o.id === id);
    if (!op) return null;
    if (
      body.activo === false &&
      currentUser?.username &&
      op.username.toLowerCase() === currentUser.username.toLowerCase()
    ) {
      throw new Error('No podés desactivar tu propio usuario gerente.');
    }
    if (body.password && String(body.password).trim().length >= 4) {
      op.password_hash = hashPasswordScrypt(String(body.password).trim());
    }
    if (typeof body.activo === 'boolean') op.activo = body.activo;
    if (body.role) op.role = normalizeRole(body.role);
    op.updated_at = new Date().toISOString();
    return mapOperadorPublic(op);
  }

  const curRes = await query('SELECT * FROM operadores WHERE id::text = $1 LIMIT 1', [String(id)]);
  if (curRes.rows.length === 0) return null;
  const op = curRes.rows[0];

  if (
    body.activo === false &&
    currentUser?.username &&
    op.username.toLowerCase() === currentUser.username.toLowerCase()
  ) {
    throw new Error('No podés desactivar tu propio usuario gerente.');
  }

  const nextHash =
    body.password && String(body.password).trim().length >= 4
      ? hashPasswordScrypt(String(body.password).trim())
      : op.password_hash;
  const nextActivo = typeof body.activo === 'boolean' ? body.activo : op.activo;
  const nextRole = body.role ? normalizeRole(body.role) : op.role;

  const res = await query(
    `UPDATE operadores
     SET password_hash = $1, activo = $2, role = $3, updated_at = NOW()
     WHERE id = $4
     RETURNING *`,
    [nextHash, nextActivo, nextRole, op.id]
  );
  return mapOperadorPublic(res.rows[0]);
}

// ============================================================================
// PLANIFICADOR AUTOMÁTICO DE WHATSAPP (whatsapp_schedule_config + log)
// ============================================================================
function mapScheduleRow(row) {
  return {
    id: 1,
    enabled: Boolean(row.enabled),
    interval_hours: toNum(row.interval_hours, 4),
    window_start: row.window_start || '09:00',
    window_end: row.window_end || '20:00',
    max_posts_per_day: toNum(row.max_posts_per_day, 4),
    target_groups: Array.isArray(row.target_groups) ? row.target_groups : [],
    include_status: Boolean(row.include_status),
    content_rotation:
      Array.isArray(row.content_rotation) && row.content_rotation.length > 0
        ? row.content_rotation
        : ['oferta', 'lanzamiento', 'tip'],
    last_run_at: row.last_run_at instanceof Date ? row.last_run_at.toISOString() : row.last_run_at || null,
    last_product_id: row.last_product_id || null,
    posts_sent_today: toNum(row.posts_sent_today, 0),
    posts_today_date: row.posts_today_date || '',
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

export async function getWhatsappSchedule() {
  if (!useDb) return { ...memWhatsappSchedule };
  try {
    const res = await query('SELECT * FROM whatsapp_schedule_config WHERE id = 1');
    if (res.rows.length === 0) return { ...memWhatsappSchedule };
    return mapScheduleRow(res.rows[0]);
  } catch {
    return { ...memWhatsappSchedule };
  }
}

export async function updateWhatsappSchedule(body = {}) {
  const cur = await getWhatsappSchedule();
  const next = {
    enabled: typeof body.enabled === 'boolean' ? body.enabled : cur.enabled,
    interval_hours: body.interval_hours != null ? Math.max(1, Number(body.interval_hours)) : cur.interval_hours,
    window_start: body.window_start || cur.window_start,
    window_end: body.window_end || cur.window_end,
    max_posts_per_day:
      body.max_posts_per_day != null ? Math.max(1, Number(body.max_posts_per_day)) : cur.max_posts_per_day,
    target_groups: Array.isArray(body.target_groups) ? body.target_groups : cur.target_groups,
    include_status: typeof body.include_status === 'boolean' ? body.include_status : cur.include_status,
    content_rotation:
      Array.isArray(body.content_rotation) && body.content_rotation.length > 0
        ? body.content_rotation
        : cur.content_rotation,
    last_run_at: body.last_run_at !== undefined ? body.last_run_at : cur.last_run_at,
    last_product_id: body.last_product_id !== undefined ? body.last_product_id : cur.last_product_id,
    posts_sent_today: body.posts_sent_today != null ? Number(body.posts_sent_today) : cur.posts_sent_today,
    posts_today_date: body.posts_today_date !== undefined ? body.posts_today_date : cur.posts_today_date,
  };

  if (!useDb) {
    Object.assign(memWhatsappSchedule, next, { updated_at: new Date().toISOString() });
    return { ...memWhatsappSchedule };
  }

  const res = await query(
    `INSERT INTO whatsapp_schedule_config (
      id, enabled, interval_hours, window_start, window_end, max_posts_per_day,
      target_groups, include_status, content_rotation, last_run_at, last_product_id,
      posts_sent_today, posts_today_date, updated_at
    ) VALUES (1,$1,$2,$3,$4,$5,$6::jsonb,$7,$8::jsonb,$9,$10,$11,$12,NOW())
    ON CONFLICT (id) DO UPDATE SET
      enabled = EXCLUDED.enabled,
      interval_hours = EXCLUDED.interval_hours,
      window_start = EXCLUDED.window_start,
      window_end = EXCLUDED.window_end,
      max_posts_per_day = EXCLUDED.max_posts_per_day,
      target_groups = EXCLUDED.target_groups,
      include_status = EXCLUDED.include_status,
      content_rotation = EXCLUDED.content_rotation,
      last_run_at = EXCLUDED.last_run_at,
      last_product_id = EXCLUDED.last_product_id,
      posts_sent_today = EXCLUDED.posts_sent_today,
      posts_today_date = EXCLUDED.posts_today_date,
      updated_at = NOW()
    RETURNING *`,
    [
      next.enabled,
      next.interval_hours,
      next.window_start,
      next.window_end,
      next.max_posts_per_day,
      JSON.stringify(next.target_groups),
      next.include_status,
      JSON.stringify(next.content_rotation),
      next.last_run_at,
      next.last_product_id,
      next.posts_sent_today,
      next.posts_today_date,
    ]
  );
  return mapScheduleRow(res.rows[0]);
}

export async function addWhatsappBroadcastLog({ tipo, destino, detalle = '', resultado = 'ok' }) {
  if (!useDb) {
    const entry = {
      id: randomUUID(),
      fecha: new Date().toISOString(),
      tipo,
      destino,
      detalle,
      resultado,
    };
    memWhatsappLogs.unshift(entry);
    if (memWhatsappLogs.length > 50) memWhatsappLogs.pop();
    return entry;
  }

  const res = await query(
    `INSERT INTO whatsapp_broadcast_log (tipo, destino, detalle, resultado)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [tipo, destino, detalle, resultado]
  );
  const r = res.rows[0];
  return {
    id: r.id,
    fecha: r.fecha instanceof Date ? r.fecha.toISOString() : r.fecha,
    tipo: r.tipo,
    destino: r.destino,
    detalle: r.detalle,
    resultado: r.resultado,
  };
}

export async function getWhatsappBroadcastLogs(limit = 15) {
  if (!useDb) return memWhatsappLogs.slice(0, limit);
  try {
    const res = await query('SELECT * FROM whatsapp_broadcast_log ORDER BY fecha DESC LIMIT $1', [limit]);
    return res.rows.map((r) => ({
      id: r.id,
      fecha: r.fecha instanceof Date ? r.fecha.toISOString() : r.fecha,
      tipo: r.tipo,
      destino: r.destino,
      detalle: r.detalle,
      resultado: r.resultado,
    }));
  } catch {
    return [];
  }
}
