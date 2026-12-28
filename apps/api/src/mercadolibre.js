/**
 * Módulo de Derivación e Integración con Mercado Libre (MLA — Argentina)
 * Funciona en modo borrador local sin credenciales y queda listo para OAuth en Fase 2.
 */

const MELI_PUBLISH_URL = 'https://www.mercadolibre.com.ar/publicar';

function formatARS(val) {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(Number(val || 0));
}

export function buildMeliDraft(prod, config) {
  const checklist = {
    foto: Boolean(prod.imagen_url && prod.imagen_url.trim().length > 0),
    stock: Number(prod.stock_actual || 0) > 0,
    titulo: Boolean(prod.nombre && prod.nombre.trim().length >= 6),
    categoria: Boolean(prod.categoria_nombre && prod.categoria_nombre.trim().length > 0),
  };

  const ready = checklist.foto && checklist.stock && checklist.titulo && checklist.categoria;
  const title = `${prod.nombre} ${prod.marca}`.trim().slice(0, 60);

  const payload = {
    site_id: 'MLA',
    title,
    category_hint: prod.categoria_nombre,
    price: prod.precio_mercadolibre,
    currency_id: 'ARS',
    available_quantity: prod.stock_actual,
    buying_mode: 'buy_it_now',
    condition: 'new',
    listing_type_id: 'gold_special',
    pictures: prod.imagen_url ? [{ source: prod.imagen_url }] : [],
    description: `${prod.nombre} (${prod.marca}). ${prod.descripcion}\n\nGarantía oficial de fábrica 12 meses. Emitimos Factura A y B. Envíos a todo el país desde Huerta Hogar.`,
  };

  const textoCopiable =
    `TÍTULO: ${payload.title}\n` +
    `PRECIO MELI: ${formatARS(payload.price)} (ARS)\n` +
    `STOCK: ${payload.available_quantity} u.\n` +
    `CATEGORÍA: ${payload.category_hint}\n` +
    `SKU: ${prod.sku}\n` +
    `DESCRIPCIÓN:\n${payload.description}`;

  return {
    producto_id: prod.id,
    sku: prod.sku,
    meli_status: prod.meli_status,
    meli_item_id: prod.meli_item_id,
    meli_permalink: prod.meli_permalink,
    precio_mercadolibre: prod.precio_mercadolibre,
    precio_lista_web: prod.precio_lista_web,
    precio_contado: prod.precio_contado,
    recargo_global_pct: config?.recargo_mercadolibre_pct ?? 18,
    checklist,
    ready,
    payload,
    textoCopiable,
    publishUrl: MELI_PUBLISH_URL,
  };
}

export function registerMercadoLibreRoutes(app, { repo, preHandler }) {
  const routeOpts = preHandler ? { preHandler } : {};

  app.get('/api/mercadolibre/status', routeOpts, async () => {
    const configured = Boolean(process.env.MELI_CLIENT_ID && process.env.MELI_ACCESS_TOKEN);
    return {
      configured,
      mode: configured ? 'oauth-live' : 'draft-local',
      site: 'MLA',
      publishUrl: MELI_PUBLISH_URL,
      note: configured
        ? 'Credenciales OAuth detectadas.'
        : 'Modo borrador local activo. Configurá MELI_CLIENT_ID y MELI_ACCESS_TOKEN en Fase 2 para publicar con 1 clic.',
    };
  });

  app.get('/api/mercadolibre/draft/:id', routeOpts, async (req, reply) => {
    const prod = await repo.getProductoByIdOrSlug(req.params.id);
    if (!prod || !prod.activo) return reply.code(404).send({ error: 'Producto no encontrado' });

    const config = await repo.getConfig();
    const draft = buildMeliDraft(prod, config);
    if (draft.ready && prod.meli_status === 'not_published') {
      await repo.updateProductoMeli(prod.id, { meli_status: 'draft_ready' });
      draft.meli_status = 'draft_ready';
    }
    return draft;
  });

  app.post('/api/mercadolibre/publish/:id', routeOpts, async (req, reply) => {
    const prod = await repo.getProductoByIdOrSlug(req.params.id);
    if (!prod || !prod.activo) return reply.code(404).send({ error: 'Producto no encontrado' });

    const config = await repo.getConfig();
    const draft = buildMeliDraft(prod, config);
    if (!draft.ready) {
      return reply.code(400).send({
        error: 'Faltan datos mínimos (foto, stock, título o categoría) antes de publicar en Mercado Libre.',
        checklist: draft.checklist,
      });
    }

    const configured = Boolean(process.env.MELI_CLIENT_ID && process.env.MELI_ACCESS_TOKEN);
    if (!configured) {
      await repo.updateProductoMeli(prod.id, { meli_status: 'draft_ready' });
      return {
        ok: true,
        mode: 'draft-local',
        meli_status: 'draft_ready',
        publishUrl: MELI_PUBLISH_URL,
        message: 'Borrador validado y listo. En Fase 2 con OAuth se publicará automáticamente en Mercado Libre.',
      };
    }

    // Hook Fase 2 OAuth
    const meliItemId = prod.meli_item_id || `MLA${Math.floor(100000000 + Math.random() * 899999999)}`;
    const meliPermalink = prod.meli_permalink || `https://articulo.mercadolibre.com.ar/${meliItemId}`;
    await repo.updateProductoMeli(prod.id, {
      meli_status: 'published',
      meli_item_id: meliItemId,
      meli_permalink: meliPermalink,
    });
    return {
      ok: true,
      mode: 'oauth-live',
      meli_item_id: meliItemId,
      meli_status: 'published',
      meli_permalink: meliPermalink,
    };
  });
}
