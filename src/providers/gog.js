// Provedor: GOG
//
// - Brinde (giveaway) da página inicial: resgate automático.
// - Jogos com 100% de desconto no catálogo: listados; o resgate passa pelo
//   carrinho da GOG, então a extensão abre a página para você concluir.

import { runInNewTab } from '../lib/tabs.js';
import { fetchJsonInTab } from '../lib/transport.js';

const SITE = 'https://www.gog.com';
const CURRENCY = { BR: 'BRL', US: 'USD', PT: 'EUR', DE: 'EUR', GB: 'GBP', AR: 'USD', MX: 'USD' };

/** Procura o bloco de brinde no HTML da página inicial (formato sujeito a mudanças). */
export function parseGiveaway(html) {
  const s = String(html || '');
  const i = s.search(/id="giveaway"|<giveaway|class="[^"]*giveaway/i);
  if (i < 0) return null;
  const chunk = s.slice(i, i + 12000);
  const slug = chunk.match(/\/(?:[a-z]{2}\/)?game\/([a-z0-9_]+)/i)?.[1];
  const id = chunk.match(/(?:product-id|productId|data-product-id)["=:\s]+"?(\d{6,})/i)?.[1] || null;
  const image = chunk.match(/(https:\/\/images\.gog-statics\.com\/[^"'\s,)]+?\.(?:jpg|png|webp))/i)?.[1] || null;
  const title =
    chunk.match(/giveaway[^>]*title[^>]*>\s*([^<]{3,120})</i)?.[1] ||
    chunk.match(/alt="([^"]{3,120})"/)?.[1] ||
    (slug ? slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : null);
  if (!title && !slug) return null;
  return { title: title.trim(), slug, id, image };
}

// Roda na página inicial da GOG (mundo isolado, mesma origem).
export async function gogGiveawayClaimScript() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
  let ud;
  try { ud = await fetch('/userData.json', { credentials: 'include' }).then((r) => r.json()); } catch { /* ignora */ }
  if (!ud?.isLoggedIn) return { result: 'login_required' };

  const area = document.querySelector('#giveaway, giveaway, [class*="giveaway"]');
  const btn = area && [...area.querySelectorAll('button, a')].find((b) =>
    /add to library|claim|get it free|adicionar à biblioteca|resgatar|obter/i.test(text(b)));
  if (btn) {
    btn.click();
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      if (/in library|na biblioteca|claimed|resgatado|added to your library/i.test(text(area))) return { result: 'claimed' };
    }
  }
  try {
    const r = await fetch('/giveaway/claim', { credentials: 'include' });
    if (r.status === 200 || r.status === 201) return { result: 'claimed' };
    if (r.status === 409) return { result: 'already_owned' };
    if (r.status === 401 || r.status === 403) return { result: 'login_required' };
    if (r.status === 404) return { result: 'not_free', message: 'Não há brinde ativo na GOG agora.' };
    return { result: btn ? 'unverified' : 'error', message: `GOG respondeu HTTP ${r.status}` };
  } catch (e) {
    return { result: 'error', message: String(e) };
  }
}

export function createGogProvider() {
  let viaTab = false; // true quando só a aba da loja enxerga a sua sessão

  async function getAuthed(path, { allowBackgroundTab = true } = {}) {
    if (!viaTab) {
      try {
        const res = await fetch(`${SITE}${path}`, { credentials: 'include', cache: 'no-store' });
        if (res.ok) return await res.json();
      } catch { /* tenta pela aba */ }
    }
    return fetchJsonInTab({ origin: SITE, url: path, allowBackgroundTab });
  }

  return {
    id: 'gog',
    name: 'GOG',
    claimSupport: 'auto',
    storeUrl: `${SITE}/en/`,
    loginUrl: `${SITE}/en/#openlogin`,

    async listFreeGames({ country = 'BR' } = {}) {
      const games = [];
      // 1) Brinde da página inicial
      try {
        const html = await fetch(`${SITE}/en/`, { credentials: 'omit', cache: 'no-store' }).then((r) => r.text());
        const g = parseGiveaway(html);
        if (g) {
          games.push({
            key: `gog:giveaway:${g.slug || g.title}`,
            provider: 'gog',
            providerName: 'GOG',
            title: g.title,
            status: 'free',
            claimMode: 'auto',
            giveaway: true,
            gogId: g.id,
            url: g.slug ? `${SITE}/en/game/${g.slug}` : `${SITE}/en/`,
            image: g.image,
            startDate: null,
            endDate: null,
            owned: null,
          });
        }
      } catch (err) {
        console.warn('[radar] GOG página inicial:', err.message);
      }
      // 2) Catálogo com 100% de desconto
      const params = new URLSearchParams({
        limit: '48', price: 'between:0,0', discounted: 'eq:true', productType: 'in:game,pack,dlc',
        countryCode: country, locale: 'en-US', currencyCode: CURRENCY[country] || 'USD',
      });
      const res = await fetch(`https://catalog.gog.com/v1/catalog?${params}`, { credentials: 'omit', cache: 'no-store' });
      if (!res.ok) throw new Error(`GOG: HTTP ${res.status}`);
      const json = await res.json();
      for (const p of json.products || []) {
        if (games.some((g) => g.gogId === String(p.id))) continue;
        games.push({
          key: `gog:${p.id}`,
          provider: 'gog',
          providerName: 'GOG',
          title: p.title,
          status: 'free',
          claimMode: 'manual',
          gogId: String(p.id),
          url: p.storeLink || `${SITE}/en/game/${p.slug}`,
          image: p.coverHorizontal || null,
          developer: p.developers?.join(', ') || null,
          publisher: p.publishers?.join(', ') || null,
          releaseText: p.releaseDate || null,
          originalPrice: p.price?.base || null,
          offerType: p.productType === 'dlc' ? 'ADD_ON' : p.productType === 'pack' ? 'BUNDLE' : 'BASE_GAME',
          startDate: null,
          endDate: null,
          owned: null,
        });
      }
      return games;
    },

    async checkSession({ allowBackgroundTab = true } = {}) {
      viaTab = false;
      try {
        let ud = null;
        try {
          ud = await fetch(`${SITE}/userData.json`, { credentials: 'include', cache: 'no-store' }).then((r) => r.json());
        } catch { /* tenta pela aba */ }
        if (ud?.isLoggedIn) return { session: 'logged_in' };
        // Direto disse "desconectado" (ou falhou): confirma dentro de uma aba da GOG
        ud = await fetchJsonInTab({ origin: SITE, url: '/userData.json', allowBackgroundTab });
        viaTab = !!ud?.isLoggedIn;
        return { session: ud?.isLoggedIn ? 'logged_in' : 'logged_out' };
      } catch (err) {
        return { session: 'unknown', error: err.message };
      }
    },

    async checkOwnership(games, settings = {}) {
      const s = await this.checkSession(settings);
      if (s.session !== 'logged_in') return s;
      try {
        const data = await getAuthed('/user/data/games', settings);
        const owned = new Set((data?.owned || []).map(String));
        for (const g of games) {
          if (g.gogId) {
            g.owned = owned.has(g.gogId);
            g.ownedCheckedAt = Date.now();
          }
        }
        return { session: 'logged_in' };
      } catch (err) {
        return { session: 'logged_in', error: err.message };
      }
    },

    async claim(game) {
      if (game.giveaway) return runInNewTab(`${SITE}/en/`, gogGiveawayClaimScript, [], { settleMs: 2500 });
      return { result: 'manual', message: 'Na GOG este jogo passa pelo carrinho. Abra a página e conclua por lá.' };
    },
  };
}

export const gogProvider = createGogProvider();
