-- ============================================================================
-- HUERTA HOGAR — Esquema Completo Idempotente para Neon PostgreSQL
-- Fusiona packages/db/schema.sql + packages/db/schema_patch.sql
-- Listo para ejecutar una sola vez en el SQL Editor de Neon.
-- Moneda: ARS (Pesos Argentinos)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. CATEGORÍAS
CREATE TABLE IF NOT EXISTS categorias (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  recargo_mercadolibre_override NUMERIC(5,2), -- Si es NULL usa el % global
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. CONFIGURACIÓN GLOBAL DE PRECIOS Y COMISIONES (Editable por Gerencia)
CREATE TABLE IF NOT EXISTS configuracion_precios (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  descuento_contado_pct NUMERIC(5,2) NOT NULL DEFAULT 10.00,
  recargo_mercadolibre_pct NUMERIC(5,2) NOT NULL DEFAULT 18.00,
  comision_vendedor_pct NUMERIC(5,2) NOT NULL DEFAULT 3.50,
  comision_base TEXT NOT NULL DEFAULT 'venta_neta' CHECK (comision_base IN ('venta_neta', 'ganancia_neta')),
  cuotas_sin_interes INTEGER NOT NULL DEFAULT 6,
  whatsapp_nora_numero TEXT NOT NULL DEFAULT '5491100000000',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. PRODUCTOS (Motor de Triple Precio Automático)
CREATE TABLE IF NOT EXISTS productos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  marca TEXT NOT NULL,
  categoria_id UUID NOT NULL REFERENCES categorias(id) ON DELETE RESTRICT,
  descripcion TEXT NOT NULL DEFAULT '',
  imagen_url TEXT NOT NULL DEFAULT '',
  costo_proveedor NUMERIC(12,2) NOT NULL CHECK (costo_proveedor >= 0),
  stock_actual INTEGER NOT NULL DEFAULT 0 CHECK (stock_actual >= 0),
  stock_minimo INTEGER NOT NULL DEFAULT 2 CHECK (stock_minimo >= 0),
  precio_lista_web NUMERIC(12,2) NOT NULL CHECK (precio_lista_web >= 0),
  precio_contado NUMERIC(12,2) NOT NULL CHECK (precio_contado >= 0),
  precio_mercadolibre NUMERIC(12,2) NOT NULL CHECK (precio_mercadolibre >= 0),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  destacado BOOLEAN NOT NULL DEFAULT FALSE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  meli_item_id TEXT,
  meli_status TEXT NOT NULL DEFAULT 'not_published' CHECK (meli_status IN ('not_published', 'draft_ready', 'published', 'sync_error')),
  meli_permalink TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_productos_categoria ON productos(categoria_id);
CREATE INDEX IF NOT EXISTS idx_productos_slug ON productos(slug);

-- 4. PEDIDOS
CREATE TABLE IF NOT EXISTS pedidos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo TEXT NOT NULL UNIQUE,
  cliente_nombre TEXT NOT NULL,
  cliente_telefono TEXT NOT NULL,
  cliente_cp TEXT NOT NULL DEFAULT '',
  zona_envio TEXT NOT NULL DEFAULT 'CABA / GBA (Flete propio)',
  canal TEXT NOT NULL CHECK (canal IN ('web', 'whatsapp', 'mercadolibre', 'local')),
  medio_pago TEXT NOT NULL CHECK (medio_pago IN ('transferencia', 'efectivo', 'mercadopago', 'mercadolibre')),
  estado TEXT NOT NULL DEFAULT 'pagado' CHECK (estado IN ('pendiente', 'pagado', 'control_ok', 'despachado', 'entregado', 'cancelado')),
  subtotal NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),
  costo_envio NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (costo_envio >= 0),
  total NUMERIC(12,2) NOT NULL CHECK (total >= 0),
  vendedor_nombre TEXT NOT NULL DEFAULT 'Encargado Ventas',
  notas TEXT NOT NULL DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pedidos_estado ON pedidos(estado);
CREATE INDEX IF NOT EXISTS idx_pedidos_canal ON pedidos(canal);

-- 5. ITEMS DE PEDIDO (Guarda costo_proveedor_snapshot inmutable)
CREATE TABLE IF NOT EXISTS pedido_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
  producto_id UUID NOT NULL REFERENCES productos(id) ON DELETE RESTRICT,
  nombre_snapshot TEXT NOT NULL,
  cantidad INTEGER NOT NULL CHECK (cantidad > 0),
  precio_unitario NUMERIC(12,2) NOT NULL CHECK (precio_unitario >= 0),
  costo_proveedor_snapshot NUMERIC(12,2) NOT NULL CHECK (costo_proveedor_snapshot >= 0)
);

-- 6. CONTROL DE CALIDAD PRE-DESPACHO (2 fotos obligatorias + checklist)
CREATE TABLE IF NOT EXISTS control_calidad (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL UNIQUE REFERENCES pedidos(id) ON DELETE CASCADE,
  foto_1_url TEXT NOT NULL DEFAULT '',
  foto_2_url TEXT NOT NULL DEFAULT '',
  embalaje_ok BOOLEAN NOT NULL DEFAULT FALSE,
  accesorios_ok BOOLEAN NOT NULL DEFAULT FALSE,
  encendido_ok BOOLEAN NOT NULL DEFAULT FALSE,
  observaciones TEXT NOT NULL DEFAULT '',
  aprobado_por TEXT,
  aprobado_at TIMESTAMPTZ
);

-- 7. CAJA DIARIA INMUTABLE (Ledger de ingresos y egresos con snapshot de costo)
CREATE TABLE IF NOT EXISTS caja_movimientos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tipo TEXT NOT NULL CHECK (tipo IN ('ingreso', 'egreso')),
  categoria_movimiento TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  medio_pago TEXT NOT NULL CHECK (medio_pago IN ('transferencia', 'efectivo', 'mercadopago', 'mercadolibre')),
  canal TEXT NOT NULL DEFAULT 'local' CHECK (canal IN ('web', 'whatsapp', 'mercadolibre', 'local')),
  pedido_id UUID REFERENCES pedidos(id) ON DELETE SET NULL,
  monto NUMERIC(12,2) NOT NULL CHECK (monto >= 0),
  costo_proveedor_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (costo_proveedor_snapshot >= 0),
  ganancia_bruta_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_caja_fecha ON caja_movimientos(fecha DESC);
CREATE INDEX IF NOT EXISTS idx_caja_tipo ON caja_movimientos(tipo);

-- 8. COMISIONES DE VENTAS
CREATE TABLE IF NOT EXISTS comisiones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendedor_nombre TEXT NOT NULL,
  pedido_id UUID NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
  base_calculo NUMERIC(12,2) NOT NULL CHECK (base_calculo >= 0),
  porcentaje_aplicado NUMERIC(5,2) NOT NULL CHECK (porcentaje_aplicado >= 0),
  monto_comision NUMERIC(12,2) NOT NULL CHECK (monto_comision >= 0),
  estado TEXT NOT NULL DEFAULT 'acumulado' CHECK (estado IN ('acumulado', 'pendiente', 'pagado')),
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  liquidado_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- PATCH IDEMPOTENTE (para bases ya creadas previamente)
-- ============================================================================
ALTER TABLE IF EXISTS productos
  ADD COLUMN IF NOT EXISTS sku_origen TEXT;

ALTER TABLE IF EXISTS pedidos
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE IF EXISTS caja_movimientos
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE IF EXISTS comisiones
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

-- ============================================================================
-- DATOS SEMILLA (SEED INICIAL IDEMPOTENTE)
-- ============================================================================
INSERT INTO configuracion_precios (
  id, descuento_contado_pct, recargo_mercadolibre_pct, comision_vendedor_pct, comision_base, cuotas_sin_interes, whatsapp_nora_numero
) VALUES (
  1, 10.00, 18.00, 3.50, 'venta_neta', 6, '5491131717941'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO categorias (nombre, slug, recargo_mercadolibre_override) VALUES
  ('Heladeras y Freezers', 'heladeras', NULL),
  ('Lavarropas y Secarropas', 'lavarropas', NULL),
  ('Cocinas y Hornos', 'cocinas', NULL),
  ('Aires Acondicionados', 'aires-acondicionados', 20.00),
  ('Pequeños Electrodomésticos', 'microondas', NULL),
  ('TV y Audio', 'tv-audio', 19.00)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO productos (
  sku, slug, nombre, marca, categoria_id, descripcion, imagen_url,
  costo_proveedor, stock_actual, stock_minimo,
  precio_lista_web, precio_contado, precio_mercadolibre, destacado, is_demo
) VALUES
(
  'HH-HEL-001',
  'heladera-no-frost-whirlpool-375l-inox',
  'Heladera No Frost 375L Acero Inoxidable',
  'Whirlpool',
  (SELECT id FROM categorias WHERE slug = 'heladeras'),
  'Tecnología No Frost, eficiencia energética A+, estantes de vidrio templado y freezer superior de gran capacidad.',
  '/assets/demo-products/heladera-whirlpool.jpg',
  780000, 5, 2,
  1150000, 1035000, 1357000, TRUE, TRUE
),
(
  'HH-LAV-002',
  'lavarropas-automatico-drean-next-8kg-inverter',
  'Lavarropas Automático 8 Kg Inverter 1200 RPM',
  'Drean',
  (SELECT id FROM categorias WHERE slug = 'lavarropas'),
  'Carga frontal, motor Inverter silencioso, 34 programas de lavado y lavado rápido de 15 minutos.',
  '/assets/demo-products/lavarropas-drean.jpg',
  540000, 4, 2,
  820000, 738000, 967600, TRUE, TRUE
),
(
  'HH-COC-003',
  'cocina-4-hornallas-longvie-56cm-multigas',
  'Cocina 4 Hornallas 56 cm Multigas Acero',
  'Longvie',
  (SELECT id FROM categorias WHERE slug = 'cocinas'),
  'Horno autolimpiante con visor panorámico, encendido electrónico a una mano y válvula de seguridad en hornallas.',
  '/assets/demo-products/cocina-longvie.jpg',
  390000, 2, 2,
  595000, 535500, 702100, FALSE, TRUE
),
(
  'HH-AIR-004',
  'aire-acondicionado-split-bgh-3500w-inverter',
  'Aire Acondicionado Split Frío/Calor 3500W Inverter',
  'BGH',
  (SELECT id FROM categorias WHERE slug = 'aires-acondicionados'),
  'Silent Air Inverter, bajo consumo eléctrico clase A++, función deshumidificación y control inteligente.',
  '/assets/demo-products/aire-bgh.jpg',
  610000, 1, 2,
  940000, 846000, 1128000, TRUE, TRUE
),
(
  'HH-MIC-005',
  'microondas-digital-atma-23l-grill-espejado',
  'Microondas Digital 23L con Grill Frente Espejado',
  'Atma',
  (SELECT id FROM categorias WHERE slug = 'microondas'),
  'Potencia 800W, grill combinado, 8 programas automáticos de cocción y descongelado por peso.',
  '/assets/demo-products/microondas-atma.jpg',
  145000, 9, 3,
  235000, 211500, 277300, FALSE, TRUE
),
(
  'HH-TV-006',
  'smart-tv-samsung-55-4k-uhd-crystal',
  'Smart TV 55" 4K UHD Crystal HDR',
  'Samsung',
  (SELECT id FROM categorias WHERE slug = 'tv-audio'),
  'Procesador Crystal 4K, Tizen OS, diseño AirSlim ultradelgado, 3 puertos HDMI y compatibilidad con asistentes de voz.',
  '/assets/demo-products/smart-tv-samsung.jpg',
  520000, 3, 2,
  790000, 711000, 940100, TRUE, TRUE
)
ON CONFLICT (sku) DO NOTHING;

UPDATE productos
SET is_demo = TRUE
WHERE sku IN ('HH-HEL-001', 'HH-LAV-002', 'HH-COC-003', 'HH-AIR-004', 'HH-MIC-005', 'HH-TV-006')
  AND is_demo = FALSE;

-- 9. DATOS DE CONTACTO DE LA TIENDA (Editable desde Gerencia/NOC)
CREATE TABLE IF NOT EXISTS store_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sales_phone TEXT NOT NULL DEFAULT '+54 9 11 3171-7941',
  admin_phone TEXT NOT NULL DEFAULT '+54 9 11 6689-6008',
  contact_email TEXT NOT NULL DEFAULT 'nexoraone@nexativanews.com.ar',
  whatsapp_number TEXT NOT NULL DEFAULT '5491131717941',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO store_settings (id, sales_phone, admin_phone, contact_email, whatsapp_number)
VALUES (1, '+54 9 11 3171-7941', '+54 9 11 6689-6008', 'nexoraone@nexativanews.com.ar', '5491131717941')
ON CONFLICT (id) DO NOTHING;

-- 10. OPERADORES / USUARIOS INTERNOS (login por username + clave, sin correo)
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
);

-- 11. PLANIFICADOR AUTOMÁTICO DE WHATSAPP (Modo Nora Market)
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
);

INSERT INTO whatsapp_schedule_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS whatsapp_broadcast_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tipo TEXT NOT NULL,
  destino TEXT NOT NULL,
  detalle TEXT NOT NULL DEFAULT '',
  resultado TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
