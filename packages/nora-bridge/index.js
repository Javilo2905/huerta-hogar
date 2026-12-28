/**
 * @huerta-hogar/nora-bridge
 * Adaptador modular para comunicar Huerta Hogar con Nexora One Engine (http://localhost:3020)
 * y ejecutar la lógica de Nora Vendedora / Nora Market (WhatsApp).
 */

const DEFAULT_NEXORA_URL = process.env.NEXORA_ENGINE_URL || 'http://localhost:3020';
const DEFAULT_NORA_WHATSAPP = process.env.NORA_WHATSAPP_NUMBER || '5491155550199';
const SHORT_DOMAIN = process.env.SHORT_DOMAIN || 'https://huertahogar.ar';

export function formatARS(amount) {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(Number(amount || 0));
}

export function buildShortProductUrl(slug) {
  return `${SHORT_DOMAIN}/p/${slug}`;
}

export function buildWhatsAppProductLink(producto, options = {}) {
  const phone = options.phone || DEFAULT_NORA_WHATSAPP;
  const cpText = options.cp ? `\n• Código Postal: ${options.cp}` : '';
  const pedidoText = options.codigoPedido ? `\n• Código de reserva: ${options.codigoPedido}` : '';
  const shortUrl = producto ? buildShortProductUrl(producto.slug) : 'https://huertahogar.com.ar';

  if (!producto) {
    return `https://wa.me/${phone}?text=${encodeURIComponent(
      'Hola Nora! Vengo de la tienda Huerta Hogar y quiero asesoramiento para comprar.'
    )}`;
  }

  const message =
    `Hola Nora! Te escribo desde Huerta Hogar por *${producto.nombre}* (${producto.marca}).\n` +
    `• Precio Contado/Transferencia: ${formatARS(producto.precio_contado)}\n` +
    `• Precio Lista/Cuotas: ${formatARS(producto.precio_lista_web)}\n` +
    `• Link: ${shortUrl}${cpText}${pedidoText}\n` +
    `Quiero avanzar con la compra.`;

  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export function calcularEnvioCP(cpRaw) {
  const digits = String(cpRaw || '').replace(/\D/g, '');
  if (digits.length < 4) return null;
  const cp = Number(digits.slice(0, 4));

  if (cp >= 1000 && cp <= 1499) {
    return {
      cp: String(cp),
      zona: 'CABA (Flete propio Huerta Hogar)',
      demora: '24 a 48 hs hábiles',
      costo: 18000,
    };
  }
  if (cp >= 1600 && cp <= 1899) {
    return {
      cp: String(cp),
      zona: 'GBA (Flete propio Huerta Hogar)',
      demora: '24 a 72 hs hábiles',
      costo: 24000,
    };
  }
  return {
    cp: String(cp),
    zona: 'Interior del país (Expreso / Transporte asegurado)',
    demora: 'Despacho en 24 hs + 3 a 6 días hábiles',
    costo: 39000,
  };
}

/**
 * Envía un evento operativo a Nexora One Engine (:3020).
 */
export async function notifyNexoraEvent(eventType, payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1500);

  try {
    const res = await fetch(`${DEFAULT_NEXORA_URL}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'huerta-hogar',
        eventType,
        timestamp: new Date().toISOString(),
        payload,
      }),
      signal: controller.signal,
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, offline: true, reason: err.name === 'AbortError' ? 'timeout' : 'unreachable' };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Intenta consultar a Nexora One Engine (:3020) para la respuesta de Nora.
 * Si no responde, retorna null para que actúe el motor determinístico de respaldo.
 */
export async function askNexoraNoraChat(payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1500);

  try {
    const res = await fetch(`${DEFAULT_NEXORA_URL}/api/nora/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data && data.reply) return { ...data, engine: 'nexora-one' };
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Motor determinístico de respaldo "Nora Vendedora de Clase Mundial" (es-AR)
 * Lee catálogo real, stock, triple precio y calcula envío por CP.
 */
export function buildDeterministicNoraReply({ message, productSlug, cp, productos, config }) {
  const text = String(message || '').trim();
  const lower = text.toLowerCase();
  const cuotas = config?.cuotas_sin_interes || 6;
  const descPct = config?.descuento_contado_pct || 10;

  // 1. Detectar Código Postal en el mensaje o en el parámetro
  const cpMatch = text.match(/\b(\d{4})\b/);
  const detectedCp = cpMatch ? cpMatch[1] : cp || '';
  const envio = detectedCp ? calcularEnvioCP(detectedCp) : null;

  // 2. Identificar producto en contexto o mencionado
  const activos = (productos || []).filter((p) => p.activo);
  let producto = productSlug ? activos.find((p) => p.slug === productSlug) : null;

  if (!producto) {
    const keywords = [
      { keys: ['heladera', 'whirlpool', 'freezer'], slug: 'heladeras' },
      { keys: ['lavarropas', 'drean', 'lavar'], slug: 'lavarropas' },
      { keys: ['cocina', 'longvie', 'hornalla', 'horno'], slug: 'cocinas' },
      { keys: ['aire', 'split', 'bgh', 'inverter', 'frio', 'frío'], slug: 'aires-acondicionados' },
      { keys: ['microondas', 'atma', 'grill'], slug: 'microondas' },
      { keys: ['tv', 'tele', 'televisor', 'samsung', '55', 'smart'], slug: 'tv-audio' },
    ];
    for (const kw of keywords) {
      if (kw.keys.some((k) => lower.includes(k))) {
        producto = activos.find((p) => p.categoria_slug === kw.slug) || null;
        if (producto) break;
      }
    }
  }

  // 3. Respuestas a dudas frecuentes (garantía, factura, devoluciones)
  if (lower.includes('garant') || lower.includes('falla') || lower.includes('service')) {
    return {
      engine: 'nora-local-fallback',
      reply:
        'Todos los productos de Huerta Hogar son nuevos, en caja cerrada y cuentan con **garantía oficial de fábrica de 12 meses** en todo el país. Además, antes de despachar te enviamos **2 fotos reales de control de calidad** para que veas tu equipo impecable.',
      recommendedProduct: producto,
      shippingEstimate: envio,
      readyToClose: Boolean(producto),
      quickReplies: producto
        ? ['Calcular envío con mi CP', '¿Cómo pago contado?', 'Quiero confirmar el pedido']
        : ['Ver heladeras', 'Ver lavarropas', 'Ver aires acondicionados'],
    };
  }

  if (lower.includes('factura') || lower.includes('iva') || lower.includes('responsable')) {
    return {
      engine: 'nora-local-fallback',
      reply:
        'Emitimos **Factura A y Factura B** electrónica en todas las compras. Si necesitás Factura A, solo nos pasás tu CUIT al confirmar el pedido.',
      recommendedProduct: producto,
      shippingEstimate: envio,
      readyToClose: Boolean(producto),
      quickReplies: ['¿Cómo son los envíos?', 'Ver precio contado', 'Seguir por WhatsApp'],
    };
  }

  if (lower.includes('cambio') || lower.includes('devoluc')) {
    return {
      engine: 'nora-local-fallback',
      reply:
        'Tenés **10 días corridos** desde que recibís tu compra para cambios o devoluciones sin vueltas (Ley de Defensa del Consumidor), siempre con el producto y embalaje original.',
      recommendedProduct: producto,
      shippingEstimate: envio,
      readyToClose: Boolean(producto),
      quickReplies: ['¿Tienen garantía oficial?', 'Calcular envío', 'Ver catálogo'],
    };
  }

  // 4. Si hay producto identificado: asesoramiento completo + ahorro contado vs cuotas + CP
  if (producto) {
    const ahorro = producto.precio_lista_web - producto.precio_contado;
    const valorCuota = Math.round(producto.precio_lista_web / cuotas);

    let reply = `¡Excelente elección! Tengo stock inmediato del **${producto.nombre} (${producto.marca})** (${producto.stock_actual} unidades disponibles).\n\n`;
    reply += `• **Contado / Transferencia (${descPct}% OFF):** ${formatARS(producto.precio_contado)} *(te ahorrás ${formatARS(ahorro)})*\n`;
    reply += `• **Lista / Tarjeta:** ${formatARS(producto.precio_lista_web)} — hasta **${cuotas} cuotas sin interés de ${formatARS(valorCuota)}**\n`;

    if (envio) {
      reply += `\n🚚 **Envío a CP ${envio.cp}:** ${envio.zona} · **${formatARS(envio.costo)}** (${envio.demora}).\n`;
      reply += `\n¿Querés que te lo reserve ahora mismo o seguimos por WhatsApp?`;
    } else {
      reply += `\nDecime tu **Código Postal** (ej: 1425, 1642 o 5000) y te confirmo al toque si va con flete propio o expreso asegurado.`;
    }

    return {
      engine: 'nora-local-fallback',
      reply,
      recommendedProduct: producto,
      shippingEstimate: envio,
      readyToClose: true,
      quickReplies: envio
        ? ['Confirmar pedido ahora', '¿Tienen garantía oficial?', 'Emiten Factura A?']
        : ['CP 1425 (CABA)', 'CP 1642 (GBA)', 'CP 5000 (Córdoba)'],
    };
  }

  // 5. Si solo preguntó por envío / CP sin producto
  if (envio) {
    return {
      engine: 'nora-local-fallback',
      reply:
        `Para el **CP ${envio.cp}** aplicamos **${envio.zona}** por **${formatARS(envio.costo)}** (${envio.demora}).\n\n` +
        `¿Qué electrodoméstico estás buscando hoy? Tenemos heladeras, lavarropas, cocinas, aires acondicionados, microondas y Smart TVs con ${descPct}% OFF por transferencia.`,
      recommendedProduct: null,
      shippingEstimate: envio,
      readyToClose: false,
      quickReplies: ['Heladera No Frost', 'Lavarropas Inverter', 'Aire Split 3500W', 'Smart TV 55"'],
    };
  }

  // 6. Saludo / asesoramiento general con catálogo real
  const destacados = activos.filter((p) => p.destacado).slice(0, 3);
  const listaDestacados = destacados
    .map((p) => `• **${p.nombre}** (${p.marca}): ${formatARS(p.precio_contado)} contado`)
    .join('\n');

  return {
    engine: 'nora-local-fallback',
    reply:
      `¡Hola! Soy **Nora**, tu asesora de ventas en **Huerta Hogar** 👋\n\n` +
      `Hoy tenemos **${descPct}% OFF por transferencia/efectivo** y hasta **${cuotas} cuotas sin interés**. Estos son algunos de los más buscados con stock hoy:\n${listaDestacados}\n\n` +
      `Contame qué estás buscando o pasame tu **Código Postal** para cotizarte el envío.`,
    recommendedProduct: null,
    shippingEstimate: null,
    readyToClose: false,
    quickReplies: ['Heladera No Frost', 'Lavarropas Inverter', 'Aire Split 3500W', '¿Cómo son los envíos?'],
  };
}

export async function requestInvoiceOCR(imagePayload) {
  return notifyNexoraEvent('nora.invoice_ocr.requested', {
    hasImage: Boolean(imagePayload),
    status: 'pending_ocr_pipeline',
  });
}
