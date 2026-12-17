// Provedor: Epic Games Store
//
// Fontes de dados (todas da própria Epic, chamadas do seu navegador):
//   - Lista pública de promoções grátis (não precisa de login).
//   - GraphQL da loja para descobrir o jogo real por trás da página,
//     detalhes (desenvolvedora, editora, preço original) e se o jogo
//     já está na sua biblioteca (este último usa a sua sessão da loja).

import { getJson, postJson, fetchTextInTab } from '../lib/transport.js';
import { runInNewTab } from '../lib/tabs.js';

export const STORE_ORIGIN = 'https://store.epicgames.com';
const PROMOTIONS_URL = 'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions';
const GRAPHQL_URL = `${STORE_ORIGIN}/graphql`;

const Q_MAPPING = `query getMappingByPageSlug($pageSlug: String!) {
  StorePageMapping { mapping(pageSlug: $pageSlug) { pageSlug pageType sandboxId mappings { offerId } } }
}`;

const Q_OFFER = `query getCatalogOffer($sandboxId: String!, $offerId: String!, $locale: String, $country: String!) {
  Catalog { catalogOffer(namespace: $sandboxId, id: $offerId, locale: $locale) {
    title offerType developerDisplayName publisherDisplayName releaseDate description
    keyImages { type url }
    price(country: $country) { totalPrice { fmtPrice(locale: $locale) { originalPrice discountPrice } } }
  } }
}`;

const Q_ENTITLED = `query getEntitledOfferItems($namespace: String!, $offerId: String!) {
  Launcher { entitledOfferItems(namespace: $namespace, offerId: $offerId) {
    namespace offerId entitledToAllItemsInOffer entitledToAnyItemInOffer
  } }
}`;

// ---------------------------------------------------------------------------
// Helpers puros (sem rede) — exportados para teste
// ---------------------------------------------------------------------------

const BAD_SLUGS = new Set(['', '[]', 'null', 'undefined']);

export function cleanSlug(slug) {
  if (typeof slug !== 'string') return null;
  const s = slug.trim().replace(/\/home$/, '');
  return BAD_SLUGS.has(s) ? null : s;
}

export function findPageSlug(e) {
  return (
    cleanSlug(e.offerMappings?.[0]?.pageSlug) ||
    cleanSlug(e.catalogNs?.mappings?.[0]?.pageSlug) ||
    cleanSlug(e.productSlug) ||
    cleanSlug(e.customAttributes?.find((a) => a.key === 'com.epicgames.app.productSlug')?.value) ||
    null
  );
}

function pickImage(images, order) {
  for (const type of order) {
    const hit = images?.find((k) => k.type === type && k.url);
    if (hit) return hit.url;
  }
  return images?.find((k) => k.url)?.url || null;
}

function firstOffer(groups) {
  const offers = (groups || []).flatMap((g) => g?.promotionalOffers || []);
  // discountPercentage === 0 significa "100% de desconto" na convenção da Epic
  return offers.find((o) => o?.discountSetting?.discountPercentage === 0) || null;
}

/**
 * Converte a resposta de freeGamesPromotions em uma lista normalizada.
 * Retorna apenas jogos grátis agora ("free") ou grátis em breve ("upcoming").
 */
export function parsePromotions(json, { locale = 'pt-BR', now = Date.now() } = {}) {
  const elements = json?.data?.Catalog?.searchStore?.elements || [];
  const games = [];
  for (const e of elements) {
    const active = firstOffer(e.promotions?.promotionalOffers);
    const upcoming = firstOffer(e.promotions?.upcomingPromotionalOffers);
    const pageSlug = findPageSlug(e);
    const mystery = !pageSlug && /myster|misteri/i.test(e.title || '');

    let status = null;
    let window = null;
    if (active) {
      const start = Date.parse(active.startDate);
      const end = Date.parse(active.endDate);
      const priceIsZero = (e.price?.totalPrice?.discountPrice ?? 0) === 0;
      if (priceIsZero && start <= now && now < end) {
        status = 'free';
        window = { start, end };
      }
    }
    if (!status && upcoming) {
      status = 'upcoming';
      window = { start: Date.parse(upcoming.startDate), end: Date.parse(upcoming.endDate) };
    }
    if (!status) continue;

    const isBundle = e.offerType === 'BUNDLE';
    const url = pageSlug
      ? `${STORE_ORIGIN}/${locale}/${isBundle ? 'bundles' : 'p'}/${pageSlug}`
      : `${STORE_ORIGIN}/${locale}/free-games`;

    games.push({
      key: `epic:${e.namespace}:${e.id}`,
      provider: 'epic',
      providerName: 'Epic Games Store',
      title: mystery ? 'Jogo misterioso' : e.title,
      mystery,
      status,
      claimMode: pageSlug && !mystery ? 'auto' : 'none',
      startDate: window.start,
      endDate: window.end,
      pageSlug,
      url,
      image: mystery
        ? pickImage(e.keyImages, ['VaultClosed', 'OfferImageWide', 'DieselStoreFrontWide'])
        : pickImage(e.keyImages, ['OfferImageWide', 'DieselStoreFrontWide', 'featuredMedia', 'Thumbnail']),
      imageTall: pickImage(e.keyImages, ['OfferImageTall', 'DieselStoreFrontTall', 'Thumbnail']),
      logo: e.keyImages?.find((k) => k.type === 'ProductLogo')?.url || null,
      description: mystery || e.description === e.title ? null : e.description || null,
      offerType: e.offerType || null,
      // Identificadores reais (preenchidos no enriquecimento). Para semanas
      // normais o id/namespace da promoção já é o da oferta real.
      namespace: e.offerType && e.offerType !== 'OTHERS' ? e.namespace : null,
      offerId: e.offerType && e.offerType !== 'OTHERS' ? e.id : null,
      originalPrice: e.price?.totalPrice?.fmtPrice?.originalPrice || null,
      developer: null,
      publisher: e.seller?.name && !/test account/i.test(e.seller.name) ? e.seller.name : null,
      releaseDate: null,
      owned: null, // null = não verificado | true | false
    });
  }
  // Grátis agora primeiro, depois por data de início
  games.sort((a, b) => (a.status === b.status ? a.startDate - b.startDate : a.status === 'free' ? -1 : 1));
  return games;
}

/** Interpreta a resposta da consulta de biblioteca. */
export function interpretEntitlement(json) {
  const err = json?.errors?.[0];
  if (err) {
    const raw = `${err.message || ''} ${err.serviceResponse || ''}`;
    if (/401|authentication_failed|authentication failed|1032/i.test(raw)) return { session: 'logged_out' };
    return { session: 'unknown', error: err.message || 'Erro desconhecido' };
  }
  const item = json?.data?.Launcher?.entitledOfferItems;
  if (!item) return { session: 'unknown', error: 'Resposta inesperada da loja' };
  return {
    session: 'logged_in',
    owned: !!item.entitledToAllItemsInOffer,
    partial: !item.entitledToAllItemsInOffer && !!item.entitledToAnyItemInOffer,
  };
}

// ---------------------------------------------------------------------------
// Provedor
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Script de resgate — roda DENTRO da página do jogo na loja (aba sem foco).
// Autocontido: não pode usar nada de fora desta função.
// Regras de segurança:
//   - só confirma o pedido se o TOTAL do checkout for zero;
//   - não resolve CAPTCHA: se aparecer, para e devolve "captcha";
//   - não aceita termos/EULA sozinho: devolve "manual".
// ---------------------------------------------------------------------------
export async function epicClaimScript() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
  const waitFor = async (fn, ms = 20000, step = 500) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try { const v = fn(); if (v) return v; } catch { /* continua */ }
      await sleep(step);
    }
    return null;
  };
  const OWNED = /^(na biblioteca|in library|possuído|owned|instalar|install)$/i;
  const GET = /^(obter|get|resgatar|claim)$/i;
  const ORDER = /^(fazer pedido|realizar pedido|place order|finalizar pedido)$/i;
  const CAPTCHA_SEL = 'iframe[src*="hcaptcha"], iframe[src*="captcha"], iframe[title*="captcha" i], #talon_frame_checkout_free_prod, [id*="captcha" i]';
  const hasCaptcha = (doc) => !!doc?.querySelector(CAPTCHA_SEL);
  const zeroAmount = (s) => /^0+([.,]0+)?$/.test(s.replace(/\s/g, ''));

  const nav = await waitFor(() => document.querySelector('egs-navigation'), 15000);
  if (nav && nav.getAttribute('isloggedin') !== 'true') return { result: 'login_required' };
  if (/data de nascimento|date of birth|verificação de idade|age verification/i.test(text(document.body)) &&
      !document.querySelector('button')) return { result: 'manual', message: 'A loja pediu verificação de idade.' };

  const btn = await waitFor(() => [...document.querySelectorAll('button')].find((b) => OWNED.test(text(b)) || GET.test(text(b))), 25000);
  if (!btn) return { result: 'error', message: 'Botão "Obter" não encontrado na página.' };
  if (OWNED.test(text(btn))) return { result: 'already_owned' };
  if (!/-100%|grátis|gratuito|free/i.test(text(btn.closest('aside') || document.body))) {
    return { result: 'not_free', message: 'A página não mostra o jogo como grátis.' };
  }
  btn.click();

  // Checkout abre num iframe do mesmo domínio (store.epicgames.com/purchase)
  const frame = await waitFor(() => document.querySelector('#webPurchaseContainer iframe, iframe[src*="/purchase"]'), 25000);
  if (!frame) {
    if (hasCaptcha(document)) return { result: 'captcha' };
    if (/contrato de licença|license agreement|eula|aceito|i accept/i.test(text(document.body))) {
      return { result: 'manual', message: 'A loja pediu para aceitar termos (EULA). Conclua manualmente.' };
    }
    const nowOwned = [...document.querySelectorAll('button')].some((b) => OWNED.test(text(b)));
    return nowOwned ? { result: 'claimed' } : { result: 'error', message: 'O checkout não abriu.' };
  }
  let doc = null;
  await waitFor(() => { doc = frame.contentDocument; return doc && doc.readyState === 'complete' && doc.querySelector('button'); }, 30000);
  if (!doc) return { result: 'manual', message: 'Não foi possível acessar a tela de pedido.' };

  const orderBtn = await waitFor(() => {
    if (hasCaptcha(doc) || hasCaptcha(document)) return 'captcha';
    return [...doc.querySelectorAll('button')].find((b) => ORDER.test(text(b)) && !b.disabled);
  }, 30000);
  if (orderBtn === 'captcha') return { result: 'captcha' };
  if (!orderBtn) return { result: 'error', message: 'Botão "Fazer pedido" não encontrado.' };

  // Confere o TOTAL antes de confirmar
  const body = text(doc.body);
  const total = body.match(/total[^0-9]{0,40}?([0-9][0-9.,]*)/i);
  if (!total) return { result: 'manual', message: 'Não consegui ler o total do pedido; não confirmei nada.' };
  if (!zeroAmount(total[1])) return { result: 'not_free', message: `O total do pedido não é zero (${total[1]}). Nada foi comprado.` };

  orderBtn.click();
  const outcome = await waitFor(() => {
    if (hasCaptcha(doc) || hasCaptcha(document)) return 'captcha';
    if (/obrigado|thank you|thanks for your order|pedido realizado/i.test(text(doc.body))) return 'claimed';
    if ([...document.querySelectorAll('button')].some((b) => OWNED.test(text(b)))) return 'claimed';
    if (!document.contains(frame)) return 'closed';
    return null;
  }, 45000);
  if (outcome === 'captcha') return { result: 'captcha' };
  if (outcome === 'claimed' || outcome === 'closed') return { result: 'claimed' };
  return { result: 'error', message: 'Não houve confirmação do pedido a tempo.' };
}

/** Lê `isloggedin` do componente de navegação no HTML da loja. */
export function parseEpicLoggedIn(html) {
  const v = String(html || '').match(/<egs-navigation[^>]*\sisloggedin="(true|false)"/i)?.[1];
  return v ? v === 'true' : null;
}

/**
 * Roda na página do jogo (aba sem foco) e lê o botão de compra que a loja
 * mostra para você: "Obter"/"Comprar" = fora da biblioteca;
 * "Na biblioteca"/"Instalar" = já é seu. Autocontido.
 */
export async function epicPageStateScript() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
  const OWNED = /^(na biblioteca|in library|possuído|owned|instalar|install|jogar|play)$/i;
  const NOT_OWNED = /^(obter|get|resgatar|claim|comprar|comprar agora|buy now|buy|pré-venda|pre-purchase)$/i;
  for (let i = 0; i < 50; i++) {
    const nav = document.querySelector('egs-navigation');
    const logged = nav ? nav.getAttribute('isloggedin') === 'true' : null;
    if (logged === false) return { loggedIn: false, owned: null };
    const btn = [...document.querySelectorAll('aside button, button')].find((b) => OWNED.test(text(b)) || NOT_OWNED.test(text(b)));
    if (btn && logged !== null) return { loggedIn: logged, owned: OWNED.test(text(btn)), button: text(btn) };
    await sleep(400);
  }
  return { loggedIn: null, owned: null, error: 'Botão de compra não encontrado na página do jogo.' };
}

export function createEpicProvider({ post = postJson, get = getJson } = {}) {
  const gql = (query, variables, opts = {}) =>
    post({ origin: STORE_ORIGIN, url: GRAPHQL_URL, body: { query, variables }, ...opts });

  async function enrich(game, { locale, country, allowBackgroundTab }) {
    if (!game.pageSlug) return game;
    try {
      if (!game.offerId) {
        const m = await gql(Q_MAPPING, { pageSlug: game.pageSlug }, { allowBackgroundTab });
        const mapping = m?.data?.StorePageMapping?.mapping;
        if (mapping?.sandboxId && mapping?.mappings?.offerId) {
          game.namespace = mapping.sandboxId;
          game.offerId = mapping.mappings.offerId;
        }
      }
      if (game.offerId) {
        const o = await gql(Q_OFFER, { sandboxId: game.namespace, offerId: game.offerId, locale, country }, { allowBackgroundTab });
        const offer = o?.data?.Catalog?.catalogOffer;
        if (offer) {
          game.title = offer.title || game.title;
          game.offerType = offer.offerType || game.offerType;
          game.developer = offer.developerDisplayName || game.developer;
          game.publisher = offer.publisherDisplayName || game.publisher;
          game.releaseDate = offer.releaseDate ? Date.parse(offer.releaseDate) : null;
          game.description = offer.description || game.description;
          const fmt = offer.price?.totalPrice?.fmtPrice;
          if (fmt?.originalPrice && fmt.originalPrice !== '0') game.originalPrice = fmt.originalPrice;
          const logo = offer.keyImages?.find((k) => k.type === 'ProductLogo')?.url;
          if (logo) game.logo = logo;
          const wide = offer.keyImages?.find((k) => k.type === 'OfferImageWide' || k.type === 'DieselStoreFrontWide')?.url;
          if (wide && !game.image) game.image = wide;
          if (offer.offerType === 'BUNDLE') game.url = `${STORE_ORIGIN}/${locale}/bundles/${game.pageSlug}`;
        }
      }
    } catch (err) {
      console.warn('[radar] não foi possível detalhar', game.pageSlug, err.message);
    }
    if (game.originalPrice === '0') game.originalPrice = null;
    return game;
  }

  return {
    id: 'epic',
    name: 'Epic Games Store',
    claimSupport: 'auto',
    storeUrl: `${STORE_ORIGIN}/free-games`,
    loginUrl: `${STORE_ORIGIN}/login?lang=pt-BR&redirectUrl=${encodeURIComponent(`${STORE_ORIGIN}/pt-BR/free-games`)}`,

    /** Lista jogos grátis atuais e futuros, com detalhes. */
    async listFreeGames({ locale = 'pt-BR', country = 'BR', allowBackgroundTab = true } = {}) {
      const params = new URLSearchParams({ locale, country, allowCountries: country });
      const json = await get(`${PROMOTIONS_URL}?${params}`);
      const games = parsePromotions(json, { locale });
      // Detalha só o que tem página (jogos misteriosos ainda não revelados não têm)
      await Promise.all(games.map((g) => enrich(g, { locale, country, allowBackgroundTab })));
      return games;
    },

    /**
     * Verifica se você está conectado na loja neste navegador.
     * Usa uma consulta de biblioteca com ids fictícios: a loja responde
     * "authentication failed" quando não há sessão.
     */
    async checkSession({ allowBackgroundTab = true } = {}) {
      // A API de biblioteca da Epic não aceita mais o login do navegador
      // (responde 401 mesmo logado). O marcador isloggedin da página é confiável.
      try {
        let logged = null;
        try {
          const res = await fetch(`${STORE_ORIGIN}/pt-BR/`, { credentials: 'include', cache: 'no-store' });
          logged = parseEpicLoggedIn(await res.text());
        } catch { /* tenta pela aba */ }
        if (logged === true) return { session: 'logged_in' };
        logged = parseEpicLoggedIn(await fetchTextInTab({ origin: STORE_ORIGIN, url: '/pt-BR/', allowBackgroundTab }));
        if (logged === null) return { session: 'unknown', error: 'Não consegui ler o estado de login da Epic.' };
        return { session: logged ? 'logged_in' : 'logged_out' };
      } catch (err) {
        return { session: 'unknown', error: err.message };
      }
    },

    /**
     * Marca game.owned em cada jogo grátis. Retorna o estado da sessão.
     */
    async checkOwnership(games, settings = {}) {
      const s = await this.checkSession(settings);
      if (s.session !== 'logged_in') return s;
      let error = null;
      for (const g of games.filter((x) => x.status === 'free' && x.pageSlug)) {
        // 1) API (caso a Epic volte a aceitar o login do navegador)
        if (g.namespace && g.offerId) {
          try {
            const r = interpretEntitlement(await gql(Q_ENTITLED, { namespace: g.namespace, offerId: g.offerId }, settings));
            if (r.session === 'logged_in') {
              Object.assign(g, { owned: r.owned, partial: r.partial, ownedCheckedAt: Date.now() });
              continue;
            }
          } catch { /* usa a página */ }
        }
        // 2) Página do jogo: lê o botão que a loja mostra para você
        try {
          const st = await runInNewTab(g.url, epicPageStateScript, [], { settleMs: 1500 });
          if (st?.loggedIn === false) return { session: 'logged_out' };
          if (typeof st?.owned === 'boolean') Object.assign(g, { owned: st.owned, ownedCheckedAt: Date.now() });
          else error = st?.error || 'Não consegui ler a página do jogo.';
        } catch (err) {
          error = err.message;
        }
      }
      return { session: 'logged_in', error };
    },

    /** Resgata um jogo grátis abrindo a página dele numa aba sem foco. */
    async claim(game) {
      if (game.status !== 'free' || !game.pageSlug) return { result: 'manual', message: 'Jogo sem página de resgate.' };
      return runInNewTab(game.url, epicClaimScript, [], { world: 'ISOLATED', settleMs: 2500 });
    },
  };
}

export const epicProvider = createEpicProvider();
