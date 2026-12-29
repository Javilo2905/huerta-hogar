const DEFAULT_PROD_API_URL = 'https://huerta-hogar-api.onrender.com';

function normalizeApiUrl(raw) {
  const fallback = process.env.NODE_ENV === 'production' ? DEFAULT_PROD_API_URL : 'http://localhost:4000';
  const cleaned = String(raw || fallback)
    .trim()
    .replace(/^https\/\//i, 'https://')
    .replace(/^http\/\//i, 'http://')
    .replace(/\/+$/, '');
  return cleaned || fallback;
}

export const API_URL = normalizeApiUrl(process.env.NEXT_PUBLIC_API_URL);
export const NORA_WHATSAPP = process.env.NEXT_PUBLIC_NORA_WHATSAPP || '5491155550199';
export const SHORT_DOMAIN = 'huertahogar.ar';

const DEFAULT_TIMEOUT_MS = 20000;
const DEFAULT_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 2500;
const RETRYABLE_STATUS = new Set([502, 503, 504]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function formatARS(value) {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

export async function apiFetch(path, options = {}) {
  let authHeader = {};
  if (typeof window !== 'undefined' && !options.headers?.Authorization) {
    try {
      const raw = window.localStorage.getItem('hh_admin_session');
      const session = raw ? JSON.parse(raw) : null;
      if (session?.token) {
        authHeader = { Authorization: `Bearer ${session.token}` };
      }
    } catch {
      // ignore storage errors
    }
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const {
    retries = DEFAULT_RETRIES,
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    ...fetchOptions
  } = options;

  const hasBody = fetchOptions.body !== undefined && fetchOptions.body !== null;
  let lastError;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(`${API_URL}${normalizedPath}`, {
        ...fetchOptions,
        signal: fetchOptions.signal || controller.signal,
        headers: {
          ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
          ...authHeader,
          ...(fetchOptions.headers || {}),
        },
        cache: 'no-store',
      });
      clearTimeout(timer);

      if (!res.ok) {
        if (RETRYABLE_STATUS.has(res.status) && attempt < retries) {
          await sleep(retryDelayMs);
          continue;
        }
        const err = await res.json().catch(() => ({ error: 'Error de conexión con la API' }));
        throw new Error(err.error || err.message || `HTTP ${res.status}`);
      }
      return res.json();
    } catch (err) {
      clearTimeout(timer);
      const isAbort = err?.name === 'AbortError';
      const isNetworkError = isAbort || err instanceof TypeError || /failed to fetch|network|load failed/i.test(err?.message || '');
      lastError = isAbort
        ? new Error(`Tiempo de espera agotado al conectar con la API (${API_URL})`)
        : isNetworkError
          ? new Error(`No se pudo conectar con la API (${API_URL}): ${err?.message || 'error de red o CORS'}`)
          : err;

      if (isNetworkError && attempt < retries) {
        await sleep(retryDelayMs);
        continue;
      }
      throw lastError;
    }
  }

  throw lastError || new Error(`No se pudo conectar con la API (${API_URL})`);
}

export function buildNoraWhatsAppUrl(producto = null, cp = '', phoneOverride = '') {
  const phone = String(phoneOverride || NORA_WHATSAPP).replace(/\D/g, '') || NORA_WHATSAPP;
  if (!producto) {
    const msg = 'Hola Nora! Quiero consultar por electrodomésticos en Huerta Hogar.';
    return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
  }
  const cpText = cp ? `\n• Código Postal: ${cp}` : '';
  const msg =
    `Hola Nora! Te consulto por *${producto.nombre}* (${producto.marca}).\n` +
    `• Contado / Transferencia: ${formatARS(producto.precio_contado)}\n` +
    `• Lista / Cuotas: ${formatARS(producto.precio_lista_web)}\n` +
    `• Link: https://${SHORT_DOMAIN}/p/${producto.slug}${cpText}\n` +
    `¿Tienen stock para envío?`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}

/**
 * Simulador de envío por Código Postal (Argentina)
 * CABA: 1000-1499 | GBA: 1600-1899 | Interior: resto
 */
export function simularEnvioPorCP(cpRaw) {
  const digits = String(cpRaw || '').replace(/\D/g, '');
  if (digits.length < 4) return null;
  const cp = Number(digits.slice(0, 4));

  if (cp >= 1000 && cp <= 1499) {
    return {
      zona: 'CABA — Envío coordinado Huerta Hogar',
      demora: 'Entrega en 24 a 48 hs hábiles',
      costo: 18000,
      tipo: 'propio',
    };
  }
  if (cp >= 1600 && cp <= 1899) {
    return {
      zona: 'GBA — Envío coordinado Huerta Hogar',
      demora: 'Entrega en 24 a 72 hs hábiles',
      costo: 24000,
      tipo: 'propio',
    };
  }
  return {
    zona: 'Interior del País — Despacho por Expreso / Transporte',
    demora: 'Despacho en 24 hs + tránsito 3 a 6 días hábiles',
    costo: 39000,
    tipo: 'interior',
  };
}
