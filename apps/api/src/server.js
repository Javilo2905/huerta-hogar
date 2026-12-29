import Fastify from 'fastify';
import cors from '@fastify/cors';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { calcularTriplePrecio } from './pricing.js';
import * as repo from './repository.js';
import {
  notifyNexoraEvent,
  askNexoraNoraChat,
  buildDeterministicNoraReply,
} from '../../../packages/nora-bridge/index.js';
import { registerMercadoLibreRoutes } from './mercadolibre.js';
import * as wa from './whatsapp.js';

const app = Fastify({ logger: true });

// Permitir body vacío con Content-Type: application/json sin lanzar 400 Bad Request
app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
  if (!body || !body.trim()) {
    done(null, {});
    return;
  }
  try {
    done(null, JSON.parse(body));
  } catch (err) {
    err.statusCode = 400;
    done(err, undefined);
  }
});

const DEFAULT_ALLOWED_ORIGINS = [
  'https://huertahogar.ar',
  'https://www.huertahogar.ar',
  'https://huertahogar.com.ar',
  'https://www.huertahogar.com.ar',
  'https://huerta-hogar.vercel.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

const envOriginsRaw = [process.env.ALLOWED_ORIGINS, process.env.CORS_ORIGIN]
  .filter(Boolean)
  .join(',');

const allowedOrigins = Array.from(
  new Set([
    ...DEFAULT_ALLOWED_ORIGINS,
    ...envOriginsRaw
      .split(',')
      .map((o) => o.trim().toLowerCase().replace(/\/+$/, ''))
      .filter(Boolean),
  ])
);

const VERCEL_ORIGIN_REGEX = /^https:\/\/([a-z0-9-]+\.)*vercel\.app$/i;

function isOriginAllowed(origin) {
  if (!origin) return true;
  const clean = origin.trim().toLowerCase().replace(/\/+$/, '');
  if (allowedOrigins.includes(clean)) return true;
  if (VERCEL_ORIGIN_REGEX.test(clean)) return true;
  return false;
}

await app.register(cors, {
  origin(origin, cb) {
    if (isOriginAllowed(origin)) {
      cb(null, true);
      return;
    }
    cb(new Error(`Origen no permitido por CORS: ${origin}`), false);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'Origin', 'X-Requested-With'],
  credentials: true,
  preflight: true,
  strictPreflight: false,
  optionsSuccessStatus: 204,
});

// Healthcheck liviano (sin consultas pesadas a DB)
const healthPayload = () => ({
  status: 'ok',
  service: 'huerta-hogar-api',
  storage: repo.isUsingDatabase() ? 'postgresql' : 'memory-fallback',
  currency: 'ARS',
  timestamp: new Date().toISOString(),
});

app.get('/health', async () => healthPayload());
app.get('/api/health', async () => healthPayload());

// ============================================================================
// AUTENTICACIÓN POR ROLES (HMAC-SHA256 con expiración + credenciales por .env)
// ============================================================================
const AUTH_SECRET = process.env.AUTH_SECRET || randomBytes(32).toString('hex');
if (!process.env.AUTH_SECRET) {
  app.log.warn('AUTH_SECRET no configurado en .env; usando secreto efímero para esta ejecución.');
}
const TOKEN_TTL_SECONDS = Number(process.env.AUTH_TOKEN_TTL_SECONDS || 60 * 60 * 24);

function safeCompareStrings(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function verifyPassword(inputPassword, expectedPlain, expectedSha256Hash) {
  if (expectedSha256Hash) {
    const inputHash = createHash('sha256').update(String(inputPassword || '')).digest('hex');
    return safeCompareStrings(inputHash, expectedSha256Hash.trim().toLowerCase());
  }
  if (expectedPlain) {
    return safeCompareStrings(String(inputPassword || ''), expectedPlain);
  }
  return false;
}

function getConfiguredUsers() {
  const users = [];
  if (process.env.SALES_EMAIL && (process.env.SALES_PASSWORD || process.env.SALES_PASSWORD_HASH)) {
    users.push({
      email: process.env.SALES_EMAIL.trim(),
      password: process.env.SALES_PASSWORD || '',
      passwordHash: process.env.SALES_PASSWORD_HASH || '',
      nombre: process.env.SALES_NAME || 'Equipo de Ventas',
      role: 'vendedor',
    });
  }
  if (process.env.ADMIN_EMAIL && (process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD_HASH)) {
    users.push({
      email: process.env.ADMIN_EMAIL.trim(),
      password: process.env.ADMIN_PASSWORD || '',
      passwordHash: process.env.ADMIN_PASSWORD_HASH || '',
      nombre: process.env.ADMIN_NAME || 'Dirección General',
      role: 'gerente',
    });
  }
  return users;
}

function signAuthToken(user) {
  const nowSec = Math.floor(Date.now() / 1000);
  const identifier = user.username || user.email;
  const payload = {
    sub: identifier,
    username: user.username || user.email,
    nombre: user.nombre || identifier,
    role: user.role,
    iat: nowSec,
    exp: nowSec + TOKEN_TTL_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', AUTH_SECRET).update(encodedPayload).digest('base64url');
  return `${encodedPayload}.${signature}`;
}

function verifyAuthToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encodedPayload, signature] = token.split('.');
  if (!encodedPayload || !signature) return null;

  const expectedSig = createHmac('sha256', AUTH_SECRET).update(encodedPayload).digest('base64url');
  if (!safeCompareStrings(signature, expectedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (!payload?.exp || Math.floor(Date.now() / 1000) >= payload.exp) return null;
    if (!payload?.sub || !payload?.role) return null;
    return {
      username: payload.username || payload.sub,
      email: payload.sub,
      nombre: payload.nombre || payload.sub,
      role: payload.role,
    };
  } catch {
    return null;
  }
}

function extractBearerToken(req) {
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function requireRoles(allowedRoles) {
  return async function roleGuard(req, reply) {
    const token = extractBearerToken(req);
    const user = verifyAuthToken(token);
    if (!user) {
      return reply.code(401).send({ error: 'Sesión inválida o expirada' });
    }
    if (allowedRoles && !allowedRoles.includes(user.role)) {
      return reply.code(403).send({ error: 'No tenés permisos para realizar esta acción' });
    }
    req.user = user;
  };
}

const requireGerente = requireRoles(['gerente']);
const requireStaff = requireRoles(['vendedor', 'gerente']);

app.post('/api/auth/login', async (req, reply) => {
  const { username, email, password } = req.body || {};
  const loginId = String(username ?? email ?? '').trim();
  if (!loginId || !password) {
    return reply.code(400).send({ error: 'Ingresá nombre de operador y clave' });
  }

  // 1. Autenticar contra tabla operadores (username + scrypt hash)
  const op = await repo.authenticateOperador(loginId, password);
  if (op) {
    const token = signAuthToken(op);
    return {
      token,
      user: { username: op.username, nombre: op.nombre, role: op.role },
    };
  }

  // 2. Fallback opcional a credenciales .env (ADMIN_EMAIL / SALES_EMAIL)
  const users = getConfiguredUsers();
  const normalizedId = loginId.toLowerCase();
  const envUser = users.find(
    (u) => u.email.toLowerCase() === normalizedId && verifyPassword(password, u.password, u.passwordHash)
  );
  if (envUser) {
    const token = signAuthToken({ username: envUser.email, nombre: envUser.nombre, role: envUser.role });
    return {
      token,
      user: { username: envUser.email, nombre: envUser.nombre, role: envUser.role },
    };
  }

  return reply.code(401).send({ error: 'Operador o clave incorrectos' });
});

// CRUD de Operadores (protegido para Gerente)
app.get('/api/operadores', { preHandler: requireGerente }, async () => repo.getOperadores());

app.post('/api/operadores', { preHandler: requireGerente }, async (req, reply) => {
  try {
    const nuevo = await repo.createOperador(req.body || {});
    return reply.code(201).send(nuevo);
  } catch (err) {
    return reply.code(400).send({ error: err?.message || 'No se pudo crear el operador' });
  }
});

app.patch('/api/operadores/:id', { preHandler: requireGerente }, async (req, reply) => {
  try {
    const updated = await repo.updateOperador(req.params.id, req.body || {}, req.user);
    if (!updated) return reply.code(404).send({ error: 'Operador no encontrado' });
    return updated;
  } catch (err) {
    return reply.code(400).send({ error: err?.message || 'No se pudo actualizar el operador' });
  }
});

app.get('/api/auth/me', async (req, reply) => {
  const user = verifyAuthToken(extractBearerToken(req));
  if (!user) return reply.code(401).send({ error: 'Sesión inválida o expirada' });
  return user;
});

// ============================================================================
// NORA VENDEDORA DE CLASE MUNDIAL (Chat público conectado a Neon + store_settings)
// ============================================================================
app.post('/api/nora/chat', async (req) => {
  const { message = '', history = [], productSlug = null, cp = '' } = req.body || {};
  const [activos, cfg, storeSettings] = await Promise.all([
    repo.getProductos(),
    repo.getConfig(),
    repo.getStoreSettings(),
  ]);

  // 1. Intentar Nexora One Engine (:3020) si está configurado y online
  const nexoraReply = await askNexoraNoraChat({
    message,
    history,
    productSlug,
    cp,
    catalogCount: activos.length,
    storeSettings,
  });
  if (nexoraReply) return nexoraReply;

  // 2. Motor determinístico con datos reales en vivo de Neon PostgreSQL
  return buildDeterministicNoraReply({
    message,
    productSlug,
    cp,
    productos: activos,
    config: cfg,
    storeSettings,
  });
});

// ============================================================================
// NORA COPILOT INTERNO DEL NOC (POST /api/nora/copilot — solo ventas/gerente)
// ============================================================================
function fmtARS(val) {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(Number(val || 0));
}

app.post('/api/nora/copilot', { preHandler: requireStaff }, async (req) => {
  const text = String(req.body?.message || '').trim();
  const lower = text.toLowerCase();
  const isGerente = req.user?.role === 'gerente';

  // 1. Guías de uso del sistema
  if (lower.includes('csv') || lower.includes('importar') || lower.includes('planilla') || lower.includes('excel')) {
    return {
      reply:
        `📋 **Cómo importar un CSV de proveedor paso a paso:**\n` +
        `1. En **Gerencia / NOC**, bajá a la sección **Importar / Cargar Catálogo** y hacé clic en **Descargar plantilla CSV**.\n` +
        `2. Cargá los productos en Excel (acepta coma \`,\` o punto y coma \`;\` y precios como \`$ 846.000,00\`).\n` +
        `3. Subí el archivo: si trae códigos del proveedor, elegí si **Conservar código de origen** o **Generar código interno (TIPO-MARCA-MODELO)** (en ambos casos el código original se guarda en \`sku_origen\`).\n` +
        `4. Revisá la vista previa (Crear / Actualizar / Errores) y confirmá. Nunca se borran productos existentes.`,
    };
  }

  if (lower.includes('operador') || lower.includes('usuario') || lower.includes('clave')) {
    return {
      reply:
        `👤 **Cómo crear o gestionar operadores:**\n` +
        `1. En **Gerencia / NOC**, abrí la sección **Usuarios y Operadores**.\n` +
        `2. Hacé clic en **+ Nuevo operador**, ingresá **Nombre de operador**, **Clave** (mín. 4 caracteres) y elegí el rol (**Ventas** o **Gerente**). No requiere correo.\n` +
        `3. En cada fila podés **Cambiar clave** o **Activar / Desactivar** al instante.`,
    };
  }

  if (lower.includes('telefono') || lower.includes('teléfono') || lower.includes('contacto') || lower.includes('footer')) {
    const stg = await repo.getStoreSettings();
    return {
      reply:
        `📞 **Datos de contacto actuales (editables en "Datos de contacto de la tienda"):**\n` +
        `• Ventas y soporte: ${stg.sales_phone}\n` +
        `• Administración: ${stg.admin_phone}\n` +
        `• Correo: ${stg.contact_email}\n` +
        `• WhatsApp de Nora: ${stg.whatsapp_number}\n\n` +
        `Podés editarlos en **Gerencia / NOC → Datos de contacto de la tienda** y se reflejan en vivo en el Footer y en Nora.`,
    };
  }

  // 2. Alertas de auditoría de catálogo
  if (lower.includes('alerta') || lower.includes('auditor') || lower.includes('duplicad') || lower.includes('error')) {
    const audit = await repo.auditProductos();
    if (audit.total_alertas === 0) {
      return {
        reply: `✅ **Auditoría limpia:** revisé los **${audit.total_activos} productos activos** y no encontré duplicados, precios ilógicos ni datos incompletos.`,
      };
    }
    const list = audit.alerts
      .slice(0, 8)
      .map((a) => `• **${a.sku}** (${a.nombre}): ${a.issues.join(', ')}`)
      .join('\n');
    return {
      reply: `⚠️ Encontré **${audit.total_alertas} alerta(s)** sobre ${audit.total_activos} productos activos:\n${list}`,
    };
  }

  // 3. Stock bajo / stock valorizado
  if (lower.includes('stock bajo') || lower.includes('critico') || lower.includes('crítico') || lower.includes('reponer')) {
    const stk = await repo.getStockValorizado();
    if (stk.stock_critico.length === 0) {
      return {
        reply: `✅ No hay productos en stock crítico. Tenés **${stk.productos_activos} productos activos** (${stk.unidades_totales} unidades totales).`,
      };
    }
    const list = stk.stock_critico
      .slice(0, 10)
      .map((p) => `• **${p.sku}** — ${p.nombre} (${p.marca}): **${p.stock_actual} u.** (mínimo ${p.stock_minimo})`)
      .join('\n');
    return {
      reply: `📦 **Stock bajo / crítico (${stk.stock_critico.length} productos):**\n${list}`,
    };
  }

  // 4. Facturación / ventas del día / caja
  if (lower.includes('venta') || lower.includes('caja') || lower.includes('factur') || lower.includes('ingreso') || lower.includes('ganancia')) {
    if (!isGerente) {
      const peds = await repo.getPedidos();
      return {
        reply:
          `📊 Hay **${peds.length} pedido(s)** registrados en el sistema. El detalle financiero de caja, costos y ganancia neta está restringido al rol **Gerente**.`,
      };
    }
    const caja = await repo.getCaja();
    const r = caja.resumen;
    return {
      reply:
        `💰 **Resumen de Ventas y Caja en vivo:**\n` +
        `• Total vendido: **${fmtARS(r.total_vendido)}**\n` +
        `• Total gastos: **${fmtARS(r.total_gastos)}**\n` +
        `• Caja disponible: **${fmtARS(r.caja_disponible)}**\n` +
        `• Ganancia bruta: **${fmtARS(r.ganancia_bruta)}** | Neta: **${fmtARS(r.ganancia_neta)}**\n` +
        `• Movimientos registrados: **${caja.movimientos.length}**`,
    };
  }

  // 5. Estado de pedidos / envíos / entregas
  if (lower.includes('pedido') || lower.includes('envio') || lower.includes('envío') || lower.includes('entrega') || lower.includes('despacho')) {
    const peds = await repo.getPedidos();
    if (peds.length === 0) {
      return {
        reply: '📦 Todavía no hay pedidos ni envíos cargados en la base de datos.',
      };
    }
    const list = peds
      .slice(0, 6)
      .map((p) => `• **${p.codigo}** — ${p.cliente_nombre} · Estado: **${p.estado}** · ${fmtARS(p.total)} (${p.zona_envio})`)
      .join('\n');
    return {
      reply: `🚚 **Últimos pedidos y envíos (${peds.length} en total):**\n${list}`,
    };
  }

  // 6. Búsqueda de producto por nombre, marca, SKU interno o sku_origen
  const activos = await repo.getProductos();
  const tokens = lower
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9-]+/)
    .filter((t) => t.length >= 2 && !['stock', 'precio', 'buscar', 'producto', 'cuanto', 'tiene', 'dame', 'ver'].includes(t));

  if (tokens.length > 0) {
    const matches = activos.filter((p) => {
      const hay = `${p.nombre} ${p.marca} ${p.sku} ${p.sku_origen || ''} ${p.categoria_nombre}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return tokens.some((t) => hay.includes(t));
    });
    if (matches.length > 0) {
      const list = matches
        .slice(0, 6)
        .map(
          (p) =>
            `• **${p.sku}**${p.sku_origen ? ` (origen: ${p.sku_origen})` : ''} — ${p.nombre} (${p.marca}): Contado **${fmtARS(p.precio_contado)}** | Lista **${fmtARS(p.precio_lista_web)}** | Stock: **${p.stock_actual} u.**`
        )
        .join('\n');
      return {
        reply: `🔎 **Resultados en catálogo (${matches.length}):**\n${list}`,
      };
    }
  }

  return {
    reply:
      `Hola ${req.user?.nombre || 'operador'} 👋 Soy **Nora Copilot** conectada en vivo a Neon.\n\n` +
      `Podés preguntarme por:\n` +
      `• **Stock bajo** o buscar un producto por nombre, marca, SKU o \`sku_origen\`\n` +
      `• **Alertas de catálogo** (auditoría real)\n` +
      `• **Ventas del día** y caja\n` +
      `• **Estado de pedidos / envíos**\n` +
      `• **Guías:** cómo importar CSV, editar teléfonos de contacto o crear operadores`,
  };
});

// Crear Pedido desde Tienda / Nora (estado pendiente de pago/WhatsApp)
app.post('/api/pedidos', async (req, reply) => {
  const result = await repo.createPedido(req.body || {});
  if (!result) return reply.code(400).send({ error: 'Producto inválido para crear el pedido' });

  notifyNexoraEvent('pedido.creado_nora', {
    codigo: result.pedido.codigo,
    total: result.pedido.total,
    producto: result.producto.nombre,
  });
  return reply.code(201).send(result.pedido);
});

// Configuración global de precios y comisiones
app.get('/api/config', async () => repo.getConfig());

app.put('/api/config', { preHandler: requireGerente }, async (req) => {
  return repo.updateConfig(req.body || {});
});

// Datos de contacto de la tienda (editable desde Gerencia/NOC)
app.get('/api/settings', async () => repo.getStoreSettings());

app.put('/api/settings', { preHandler: requireGerente }, async (req) => {
  return repo.updateStoreSettings(req.body || {});
});

app.get('/api/shipping-config', async () => repo.getShippingConfig());

app.put('/api/shipping-config', { preHandler: requireGerente }, async (req) => {
  return repo.updateShippingConfig(req.body || {});
});

app.patch('/api/shipping-config', { preHandler: requireGerente }, async (req) => {
  return repo.updateShippingConfig(req.body || {});
});

// Importación masiva / upsert de catálogo por SKU (CSV)
app.post('/api/products/import', { preHandler: requireGerente }, async (req, reply) => {
  const items = req.body?.items;
  if (!Array.isArray(items) || items.length === 0) {
    return reply.code(400).send({ error: 'Enviá un listado válido de productos para importar.' });
  }
  return repo.importProductos(items);
});

// Auditoría de catálogo (Alertas de Nora)
app.get('/api/products/audit', { preHandler: requireStaff }, async () => repo.auditProductos());

// Categorías
app.get('/api/categorias', async () => repo.getCategorias());

// Simulador en vivo de Triple Precio
app.post('/api/precios/simular', { preHandler: requireStaff }, async (req) => {
  const { costo_proveedor, precio_lista_web, margen_pct, categoria_id } = req.body || {};
  const [cats, cfg] = await Promise.all([repo.getCategorias(), repo.getConfig()]);
  const cat = cats.find((c) => c.id === categoria_id);
  return calcularTriplePrecio({
    costo_proveedor,
    precio_lista_web,
    margen_pct,
    config: cfg,
    recargo_meli_override: cat?.recargo_mercadolibre_override ?? null,
  });
});

// CRUD Productos
app.get('/api/productos', async (req) => repo.getProductos(req.query || {}));

app.get('/api/productos/:idOrSlug', async (req, reply) => {
  const prod = await repo.getProductoByIdOrSlug(req.params.idOrSlug);
  if (!prod) return reply.code(404).send({ error: 'Producto no encontrado' });
  return prod;
});

app.post('/api/productos', { preHandler: requireStaff }, async (req, reply) => {
  const body = req.body || {};
  if (!body.nombre || body.costo_proveedor == null) {
    return reply.code(400).send({ error: 'Faltan datos obligatorios: nombre y costo_proveedor' });
  }

  const nuevo = await repo.createProducto(body);
  notifyNexoraEvent('producto.creado', { id: nuevo.id, nombre: nuevo.nombre, precio_contado: nuevo.precio_contado });
  return reply.code(201).send(nuevo);
});

app.put('/api/productos/:id', { preHandler: requireStaff }, async (req, reply) => {
  const prod = await repo.updateProducto(req.params.id, req.body || {});
  if (!prod) return reply.code(404).send({ error: 'Producto no encontrado' });
  return prod;
});

app.delete('/api/productos/:id', { preHandler: requireStaff }, async (req, reply) => {
  const ok = await repo.deleteProducto(req.params.id);
  if (!ok) return reply.code(404).send({ error: 'Producto no encontrado' });
  return { ok: true };
});

// Stock Valorizado (Capital Exhibido)
app.get('/api/stock/valorizado', { preHandler: requireStaff }, async () => repo.getStockValorizado());

// Caja Diaria Inmutable + Resumen en tiempo real
app.get('/api/caja', { preHandler: requireGerente }, async () => repo.getCaja());

app.post('/api/caja/gastos', { preHandler: requireGerente }, async (req, reply) => {
  const { categoria_movimiento, descripcion, medio_pago, monto } = req.body || {};
  if (!descripcion || !monto || Number(monto) <= 0) {
    return reply.code(400).send({ error: 'Ingresá una descripción y un monto válido en ARS' });
  }
  const nuevo = await repo.createGasto({ categoria_movimiento, descripcion, medio_pago, monto });
  return reply.code(201).send(nuevo);
});

// Pedidos & Control de Calidad
app.get('/api/pedidos', { preHandler: requireStaff }, async () => repo.getPedidos());

app.patch('/api/pedidos/:id/calidad', { preHandler: requireStaff }, async (req, reply) => {
  const ped = await repo.updatePedidoCalidad(req.params.id, req.body || {});
  if (!ped) return reply.code(404).send({ error: 'Pedido no encontrado' });

  notifyNexoraEvent('pedido.calidad_actualizada', {
    codigo: ped.codigo,
    estado: ped.estado,
  });

  return ped;
});

// Comisiones
app.get('/api/comisiones', { preHandler: requireStaff }, async () => repo.getComisiones());

app.post('/api/comisiones/liquidar', { preHandler: requireGerente }, async () => repo.liquidarComisiones());

// Webhooks base para Mercado Pago y Mercado Libre
app.post('/api/webhooks/mercadopago', async (req) => {
  await notifyNexoraEvent('webhook.mercadopago', req.body || {});
  return { received: true };
});

app.post('/api/webhooks/mercadolibre', async (req) => {
  await notifyNexoraEvent('webhook.mercadolibre', req.body || {});
  return { received: true };
});

// ============================================================================
// GESTIÓN DE CATÁLOGO DE PRUEBA (is_demo)
// ============================================================================
app.get('/api/demo/summary', { preHandler: requireStaff }, async () => repo.getDemoSummary());

app.delete('/api/demo/purge', { preHandler: requireGerente }, async () => {
  const res = await repo.purgeDemo();
  notifyNexoraEvent('demo.purged', {
    deletedProductos: res.deleted.productos,
    deletedPedidos: res.deleted.pedidos,
  });
  return res;
});

// ============================================================================
// PANEL DE WHATSAPP DE NORA (/api/whatsapp/*) — Pareo real con QR (Baileys)
// ============================================================================
let lastOfferSentAt = 0;
let lastTipSentAt = 0;
const COOLDOWN_MS = 15000;
const whatsappOutbox = [];

app.get('/api/whatsapp/status', { preHandler: requireStaff }, async () => {
  const cfg = await repo.getStoreSettings();
  return wa.getWhatsappStatus(cfg.whatsapp_number);
});

app.post('/api/whatsapp/connect', { preHandler: requireStaff }, async (req, reply) => {
  try {
    return await wa.connectWhatsapp();
  } catch (err) {
    return reply.code(500).send({
      error: 'No se pudo iniciar la vinculación de WhatsApp',
      details: err?.message || String(err),
    });
  }
});

app.post('/api/whatsapp/logout', { preHandler: requireStaff }, async (req, reply) => {
  try {
    return await wa.logoutWhatsapp();
  } catch (err) {
    return reply.code(500).send({
      error: 'No se pudo desvincular la sesión de WhatsApp',
      details: err?.message || String(err),
    });
  }
});

app.get('/api/whatsapp/groups', { preHandler: requireStaff }, async () => {
  return wa.getWhatsappGroups();
});

app.post('/api/whatsapp/send-offer', { preHandler: requireStaff }, async (req, reply) => {
  const now = Date.now();
  if (now - lastOfferSentAt < COOLDOWN_MS) {
    const waitSec = Math.ceil((COOLDOWN_MS - (now - lastOfferSentAt)) / 1000);
    return reply.code(429).send({ error: `Cooldown activo. Esperá ${waitSec}s antes de enviar otra oferta.` });
  }

  if (!wa.isWhatsappConnected()) {
    return reply.code(400).send({ error: 'WhatsApp no está conectado. Vinculá tu número con el QR primero.' });
  }

  const { producto_id, group_ids = [], modo = 'contado' } = req.body || {};
  const prod = await repo.getProductoByIdOrSlug(producto_id);
  if (!prod || !prod.activo) return reply.code(400).send({ error: 'Seleccioná un producto activo del catálogo.' });
  if (!group_ids.length) return reply.code(400).send({ error: 'Seleccioná al menos un grupo de WhatsApp.' });

  lastOfferSentAt = now;
  const shortUrl = `https://huertahogar.ar/p/${prod.slug}`;
  const precio = modo === 'contado' ? fmtARS(prod.precio_contado) : fmtARS(prod.precio_lista_web);
  const textoOferta =
    `🔥 *${prod.nombre}* (${prod.marca})\n` +
    `• ${modo === 'contado' ? 'Contado / Transferencia' : 'Lista / Cuotas'}: *${precio}*\n` +
    `• Ver ficha: ${shortUrl}`;

  for (let i = 0; i < group_ids.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, COOLDOWN_MS));
    await wa.sendWhatsappMessage(group_ids[i], textoOferta);
  }

  const entry = {
    id: randomUUID(),
    tipo: 'oferta_placa_9_16',
    producto: prod.nombre,
    modo,
    shortUrl,
    grupos: group_ids.length,
    timestamp: new Date().toISOString(),
  };
  whatsappOutbox.unshift(entry);
  await notifyNexoraEvent('whatsapp.offer_dispatched', entry);
  return { ok: true, entry };
});

app.post('/api/whatsapp/tips', { preHandler: requireStaff }, async (req, reply) => {
  const now = Date.now();
  if (now - lastTipSentAt < COOLDOWN_MS) {
    const waitSec = Math.ceil((COOLDOWN_MS - (now - lastTipSentAt)) / 1000);
    return reply.code(429).send({ error: `Cooldown activo. Esperá ${waitSec}s antes de enviar otro tip.` });
  }

  if (!wa.isWhatsappConnected()) {
    return reply.code(400).send({ error: 'WhatsApp no está conectado. Vinculá tu número con el QR primero.' });
  }

  const { titulo, texto, group_ids = [] } = req.body || {};
  if (!texto || !group_ids.length) {
    return reply.code(400).send({ error: 'Ingresá el texto del tip y seleccioná al menos un grupo.' });
  }

  lastTipSentAt = now;
  for (let i = 0; i < group_ids.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, COOLDOWN_MS));
    await wa.sendWhatsappMessage(group_ids[i], texto);
  }

  const entry = {
    id: randomUUID(),
    tipo: 'tip_compra',
    titulo: titulo || 'Tip Huerta Hogar',
    texto,
    grupos: group_ids.length,
    timestamp: new Date().toISOString(),
  };
  whatsappOutbox.unshift(entry);
  await notifyNexoraEvent('whatsapp.tip_dispatched', entry);
  return { ok: true, entry };
});

// ============================================================================
// PLANIFICADOR AUTOMÁTICO DE WHATSAPP (Modo Nora Market)
// ============================================================================
function getArgentinaNowParts() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const hm = `${parts.hour}:${parts.minute}`;
  return { now, dateStr, hm };
}

function estimateNextRun(sched) {
  if (!sched?.enabled) return null;
  const intervalMs = Math.max(1, Number(sched.interval_hours || 4)) * 3600 * 1000;
  if (!sched.last_run_at) {
    return new Date(Date.now() + 10 * 60 * 1000).toISOString();
  }
  const next = new Date(new Date(sched.last_run_at).getTime() + intervalMs);
  return next.toISOString();
}

const AUTO_TIPS = [
  'Tip Huerta Hogar: Equipos Inverter reducen hasta un 35% el consumo eléctrico mensual. Consultale a Nora por modelos en stock.',
  'Antes de despachar tu electrodoméstico te enviamos 2 fotos reales de control de calidad. Envíos asegurados a todo el país.',
  'Pagando por transferencia o efectivo tenés descuento directo sobre precio lista en todo el catálogo de Huerta Hogar.',
];

let schedulerBusy = false;

async function runWhatsappSchedulerTick() {
  if (schedulerBusy) return { ran: false, reason: 'already_running' };
  schedulerBusy = true;
  try {
    const sched = await repo.getWhatsappSchedule();
    if (!sched.enabled) return { ran: false, reason: 'disabled' };

    const { now, dateStr, hm } = getArgentinaNowParts();
    const postsToday = sched.posts_today_date === dateStr ? sched.posts_sent_today : 0;

    if (hm < sched.window_start || hm > sched.window_end) {
      return { ran: false, reason: 'outside_window', hm, window: `${sched.window_start}-${sched.window_end}` };
    }

    if (postsToday >= sched.max_posts_per_day) {
      return { ran: false, reason: 'daily_limit_reached', postsToday, max: sched.max_posts_per_day };
    }

    if (sched.last_run_at) {
      const elapsedMs = now.getTime() - new Date(sched.last_run_at).getTime();
      const requiredMs = Math.max(1, Number(sched.interval_hours || 4)) * 3600 * 1000;
      if (elapsedMs < requiredMs) {
        return { ran: false, reason: 'interval_not_elapsed' };
      }
    }

    // Verificar que el socket de Baileys esté conectado
    if (!wa.isWhatsappConnected()) {
      return { ran: false, reason: 'whatsapp_not_connected' };
    }

    const targets = [...(sched.target_groups || [])];
    if (sched.include_status) targets.push('status@broadcast');
    if (targets.length === 0) {
      return { ran: false, reason: 'no_targets' };
    }

    const rotation = sched.content_rotation?.length ? sched.content_rotation : ['oferta', 'lanzamiento', 'tip'];
    const tipo = rotation[postsToday % rotation.length];

    let chosenProd = null;
    let detalle = '';

    if (tipo === 'tip') {
      detalle = AUTO_TIPS[postsToday % AUTO_TIPS.length];
    } else {
      const activos = (await repo.getProductos()).filter((p) => p.stock_actual > 0);
      if (activos.length === 0) {
        return { ran: false, reason: 'no_stock_products' };
      }
      const candidates =
        activos.length > 1 && sched.last_product_id
          ? activos.filter((p) => p.id !== sched.last_product_id)
          : activos;
      chosenProd = tipo === 'lanzamiento' ? candidates[0] : candidates[postsToday % candidates.length];
      detalle = `${chosenProd.nombre} (${chosenProd.marca}) · Contado ${fmtARS(chosenProd.precio_contado)} · https://huertahogar.ar/p/${chosenProd.slug}`;
    }

    for (let i = 0; i < targets.length; i++) {
      const destino = targets[i];
      if (i > 0) {
        await new Promise((r) => setTimeout(r, COOLDOWN_MS));
      }
      let ok = false;
      try {
        await wa.sendWhatsappMessage(destino, detalle);
        ok = true;
      } catch {
        ok = false;
      }
      await repo.addWhatsappBroadcastLog({
        tipo,
        destino,
        detalle,
        resultado: ok ? 'ok' : 'error',
      });
    }

    await repo.updateWhatsappSchedule({
      last_run_at: now.toISOString(),
      last_product_id: chosenProd ? chosenProd.id : sched.last_product_id,
      posts_sent_today: postsToday + 1,
      posts_today_date: dateStr,
    });

    return { ran: true, tipo, targets: targets.length, producto: chosenProd?.nombre || null };
  } finally {
    schedulerBusy = false;
  }
}

app.get('/api/whatsapp/schedule', { preHandler: requireStaff }, async () => {
  const [sched, logs] = await Promise.all([repo.getWhatsappSchedule(), repo.getWhatsappBroadcastLogs(15)]);
  const { dateStr } = getArgentinaNowParts();
  const normalized = {
    ...sched,
    posts_sent_today: sched.posts_today_date === dateStr ? sched.posts_sent_today : 0,
  };
  return {
    config: normalized,
    nextRunEstimated: estimateNextRun(normalized),
    logs,
  };
});

app.put('/api/whatsapp/schedule', { preHandler: requireStaff }, async (req) => {
  const updated = await repo.updateWhatsappSchedule(req.body || {});
  const logs = await repo.getWhatsappBroadcastLogs(15);
  return {
    config: updated,
    nextRunEstimated: estimateNextRun(updated),
    logs,
  };
});

app.post('/api/whatsapp/scheduler/tick', async (req, reply) => {
  const cronSecret = process.env.CRON_SECRET || AUTH_SECRET;
  const headerSecret = String(req.headers['x-cron-secret'] || '');
  const bearerUser = verifyAuthToken(extractBearerToken(req));
  if (!bearerUser && (!headerSecret || !safeCompareStrings(headerSecret, cronSecret))) {
    return reply.code(401).send({ error: 'No autorizado para ejecutar scheduler tick' });
  }
  return runWhatsappSchedulerTick();
});

// Worker liviano cada 10 minutos (no bloquea cierre del proceso)
setInterval(() => {
  runWhatsappSchedulerTick().catch((err) => app.log.warn({ err: err?.message }, 'Error en tick de WhatsApp scheduler'));
}, 10 * 60 * 1000).unref();

// Registrar rutas de derivación e integración con Mercado Libre
registerMercadoLibreRoutes(app, { repo, preHandler: requireStaff });

const PORT = Number(process.env.PORT || 4000);
try {
  await repo.initStorage(app.log);
  await app.listen({ port: PORT, host: '0.0.0.0' });
  console.log(`Huerta Hogar API escuchando en http://localhost:${PORT}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
