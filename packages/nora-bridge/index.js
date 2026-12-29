/**
 * @huerta-hogar/nora-bridge
 * Adaptador modular para comunicar Huerta Hogar con Nexora One Engine (http://localhost:3020)
 * y ejecutar la lógica de Nora Vendedora / Nora Market (WhatsApp).
 */

const DEFAULT_NEXORA_URL = process.env.NEXORA_ENGINE_URL || 'http://localhost:3020';
const DEFAULT_NORA_WHATSAPP = (process.env.NORA_WHATSAPP_NUMBER || '').trim();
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
      zona: 'CABA (Envío coordinado Huerta Hogar)',
      demora: '24 a 48 hs hábiles',
      costo: 18000,
    };
  }
  if (cp >= 1600 && cp <= 1899) {
    return {
      cp: String(cp),
      zona: 'GBA (Envío coordinado Huerta Hogar)',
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
 * Lee catálogo real en vivo, stock, triple precio, store_settings y calcula envío por CP.
 * Reglas: nunca inventa precios/specs, nunca menciona "flete propio".
 */
export function buildDeterministicNoraReply({ message, productSlug, cp, productos, config, storeSettings }) {
  const text = String(message || '').trim();
  const lower = text.toLowerCase();
  const cuotas = config?.cuotas_sin_interes || 6;
  const descPct = config?.descuento_contado_pct || 10;
  const salesPhone = String(storeSettings?.sales_phone || '').trim();
  const adminPhone = String(storeSettings?.admin_phone || '').trim();
  const contactEmail = String(storeSettings?.contact_email || '').trim();
  const waNumber = String(storeSettings?.whatsapp_number || DEFAULT_NORA_WHATSAPP || '').replace(/\D/g, '');

  // 1. Detectar Código Postal en el mensaje o en el parámetro
  const cpMatch = text.match(/\b(\d{4})\b/);
  const detectedCp = cpMatch ? cpMatch[1] : cp || '';
  const envio = detectedCp ? calcularEnvioCP(detectedCp) : null;

  // 2. Consultas de contacto directo
  if (
    lower.includes('telefono') ||
    lower.includes('teléfono') ||
    lower.includes('whatsapp') ||
    lower.includes('contacto') ||
    lower.includes('mail') ||
    lower.includes('correo')
  ) {
    const contactLines = [];
    if (salesPhone) contactLines.push(`• **Ventas y soporte:** ${salesPhone}`);
    if (adminPhone) contactLines.push(`• **Administración:** ${adminPhone}`);
    if (contactEmail) contactLines.push(`• **Correo:** ${contactEmail}`);
    if (waNumber) contactLines.push(`• **WhatsApp directo:** https://wa.me/${waNumber}`);

    const reply =
      contactLines.length > 0
        ? `Podés comunicarte directamente con **Huerta Hogar**:\n${contactLines.join('\n')}`
        : 'En este momento estamos habilitando nuestras líneas oficiales de atención. Podés dejarme tu consulta acá mismo en este chat o volver más tarde y con gusto te ayudo.';

    return {
      engine: 'nora-live-db',
      reply,
      recommendedProduct: null,
      shippingEstimate: envio,
      readyToClose: false,
      quickReplies: ['Ver catálogo', '¿Cómo son los envíos?', '¿Tienen garantía oficial?'],
    };
  }

  // 3. Búsqueda real en vivo por slug, SKU, sku_origen, nombre, marca o categoría
  const activos = (productos || []).filter((p) => p.activo);
  let producto = productSlug ? activos.find((p) => p.slug === productSlug) : null;
  let matches = [];

  if (!producto && text.length >= 2) {
    const tokens = lower
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9-]+/)
      .filter((t) => t.length >= 2 && !['hola', 'buenas', 'quiero', 'busco', 'precio', 'cuanto', 'sale', 'tienen', 'stock', 'para', 'envio', 'con', 'por', 'del', 'una', 'uno', 'los', 'las'].includes(t));

    if (tokens.length > 0) {
      matches = activos.filter((p) => {
        const hay = `${p.nombre} ${p.marca} ${p.categoria_nombre} ${p.categoria_slug} ${p.sku} ${p.sku_origen || ''}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        return tokens.some((t) => hay.includes(t));
      });
      if (matches.length === 1) {
        producto = matches[0];
      } else if (matches.length > 1) {
        // Priorizar coincidencia exacta de SKU o mayor cantidad de tokens
        const exactSku = matches.find(
          (p) =>
            lower.includes(String(p.sku || '').toLowerCase()) ||
            (p.sku_origen && lower.includes(String(p.sku_origen).toLowerCase()))
        );
        producto = exactSku || matches[0];
      }
    }
  }

  // 4. Respuestas a dudas frecuentes (garantía, factura, devoluciones, envíos)
  if (lower.includes('garant') || lower.includes('falla') || lower.includes('service')) {
    return {
      engine: 'nora-live-db',
      reply:
        'Todos los productos de Huerta Hogar son nuevos, en caja cerrada y cuentan con **garantía oficial de fábrica de 12 meses** en todo el país. Además, antes de despachar te enviamos **2 fotos reales de control de calidad** para que veas tu equipo impecable.',
      recommendedProduct: producto,
      shippingEstimate: envio,
      readyToClose: Boolean(producto && producto.stock_actual > 0),
      quickReplies: producto
        ? ['Calcular envío con mi CP', '¿Cómo pago contado?', 'Quiero confirmar el pedido']
        : ['Ver heladeras', 'Ver lavarropas', 'Ver aires acondicionados'],
    };
  }

  if (lower.includes('factura') || lower.includes('iva') || lower.includes('responsable')) {
    return {
      engine: 'nora-live-db',
      reply:
        'Emitimos **Factura A y Factura B** electrónica en todas las compras. Si necesitás Factura A, solo nos pasás tu CUIT al confirmar el pedido.',
      recommendedProduct: producto,
      shippingEstimate: envio,
      readyToClose: Boolean(producto && producto.stock_actual > 0),
      quickReplies: ['¿Cómo son los envíos?', 'Ver precio contado', 'Seguir por WhatsApp'],
    };
  }

  if (lower.includes('cambio') || lower.includes('devoluc')) {
    return {
      engine: 'nora-live-db',
      reply:
        'Tenés **10 días corridos** desde que recibís tu compra para cambios o devoluciones sin vueltas (Ley de Defensa del Consumidor), siempre con el producto y embalaje original.',
      recommendedProduct: producto,
      shippingEstimate: envio,
      readyToClose: Boolean(producto && producto.stock_actual > 0),
      quickReplies: ['¿Tienen garantía oficial?', 'Calcular envío', 'Ver catálogo'],
    };
  }

  // 5. Si hay producto identificado: asesoramiento con datos reales de DB
  if (producto) {
    if (producto.stock_actual <= 0) {
      return {
        engine: 'nora-live-db',
        reply:
          `Actualmente **${producto.nombre} (${producto.marca})** (SKU: ${producto.sku}) se encuentra **sin stock disponible**.\n\n` +
          `Si querés que te avisemos apenas ingrese o te pasemos una alternativa similar, escribinos directo por WhatsApp al **${salesPhone}** (https://wa.me/${waNumber}).`,
        recommendedProduct: producto,
        shippingEstimate: envio,
        readyToClose: false,
        quickReplies: ['Ver catálogo disponible', 'Contacto directo'],
      };
    }

    const ahorro = Math.max(0, producto.precio_lista_web - producto.precio_contado);
    const valorCuota = Math.round(producto.precio_lista_web / cuotas);

    let reply = `Tengo stock inmediato de **${producto.nombre} (${producto.marca})** · SKU: ${producto.sku} (${producto.stock_actual} u. disponibles).\n\n`;
    reply += `• **Contado / Transferencia (${descPct}% OFF):** ${formatARS(producto.precio_contado)}`;
    if (ahorro > 0) reply += ` *(te ahorrás ${formatARS(ahorro)})*`;
    reply += `\n• **Lista / Tarjeta:** ${formatARS(producto.precio_lista_web)} — hasta **${cuotas} cuotas sin interés de ${formatARS(valorCuota)}**\n`;

    if (matches.length > 1) {
      const otras = matches
        .filter((m) => m.id !== producto.id && m.stock_actual > 0)
        .slice(0, 2)
        .map((m) => `• ${m.nombre} (${m.marca}): ${formatARS(m.precio_contado)} contado / ${formatARS(m.precio_lista_web)} lista`)
        .join('\n');
      if (otras) {
        reply += `\nOtras opciones reales en stock:\n${otras}\n`;
      }
    }

    if (envio) {
      reply += `\n🚚 **Envío a CP ${envio.cp}:** ${envio.zona} · **${formatARS(envio.costo)}** (${envio.demora}).\n`;
      reply += `\n¿Querés que te lo reserve ahora mismo o seguimos por WhatsApp (${salesPhone})?`;
    } else {
      reply += `\nDecime tu **Código Postal** (ej: 1425, 1642 o 5000) y te confirmo el costo de envío coordinado en CABA/GBA o envío asegurado a todo el país.`;
    }

    return {
      engine: 'nora-live-db',
      reply,
      recommendedProduct: producto,
      shippingEstimate: envio,
      readyToClose: true,
      quickReplies: envio
        ? ['Confirmar pedido ahora', '¿Tienen garantía oficial?', 'Emiten Factura A?']
        : ['CP 1425 (CABA)', 'CP 1642 (GBA)', 'CP 5000 (Córdoba)'],
    };
  }

  // 6. Si preguntó por envío / CP sin producto
  if (envio) {
    return {
      engine: 'nora-live-db',
      reply:
        `Para el **CP ${envio.cp}** aplicamos **${envio.zona}** por **${formatARS(envio.costo)}** (${envio.demora}).\n\n` +
        `¿Qué producto estás buscando hoy? Contamos con envíos coordinados en CABA/GBA y envíos asegurados a todo el país.`,
      recommendedProduct: null,
      shippingEstimate: envio,
      readyToClose: false,
      quickReplies: ['Heladera No Frost', 'Lavarropas Inverter', 'Aire Split 3500W', 'Smart TV 55"'],
    };
  }

  // 7. Si buscó algo específico pero no está en el catálogo
  const isGreeting = /^(hola|buen|buenas|hey|que tal|qué tal|menu|menú|catalogo|catálogo|ver|ayuda)/.test(lower);
  if (text.length >= 3 && !isGreeting && !lower.includes('envio') && !lower.includes('envío')) {
    return {
      engine: 'nora-live-db',
      reply:
        `No encontré "${text}" en nuestro catálogo cargado actualmente.\n\n` +
        `Si buscás un modelo o marca específica, escribinos por WhatsApp al **${salesPhone}** (https://wa.me/${waNumber}) y un asesor verifica disponibilidad al instante.`,
      recommendedProduct: null,
      shippingEstimate: null,
      readyToClose: false,
      quickReplies: ['Ver catálogo disponible', '¿Cómo son los envíos?', 'Contacto directo'],
    };
  }

  // 8. Saludo / asesoramiento general con catálogo real
  const disponibles = activos.filter((p) => p.stock_actual > 0);
  const destacados = (disponibles.filter((p) => p.destacado).length > 0 ? disponibles.filter((p) => p.destacado) : disponibles).slice(0, 3);
  const listaDestacados =
    destacados.length > 0
      ? destacados
          .map((p) => `• **${p.nombre}** (${p.marca}): ${formatARS(p.precio_contado)} contado / ${formatARS(p.precio_lista_web)} lista`)
          .join('\n')
      : '• Consultanos por WhatsApp para recibir la lista actualizada de hoy.';

  return {
    engine: 'nora-live-db',
    reply:
      `¡Hola! Soy **Nora**, tu asesora de ventas en **Huerta Hogar** 👋\n\n` +
      `Hoy tenemos **${descPct}% OFF por transferencia/efectivo**, hasta **${cuotas} cuotas sin interés**, envíos coordinados en CABA/GBA y envíos asegurados a todo el país.\n\n` +
      `Algunos equipos con stock hoy:\n${listaDestacados}\n\n` +
      `Contame qué modelo, marca o SKU buscás, o pasame tu **Código Postal** para cotizar el envío.`,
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
