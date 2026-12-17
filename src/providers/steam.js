// Provedor: Steam
//
// - "Grátis para sempre": promoções com 100% de desconto que podem ser
//   adicionadas à conta (botão "Adicionar à conta"). Estas podem ser
//   resgatadas automaticamente.
// - "Free to Play": jogos sempre gratuitos (página Free to Play). Não há o que
//   resgatar — aparecem só para consulta.

import { runInNewTab } from '../lib/tabs.js';
import { fetchTextInTab, fetchJsonInTab } from '../lib/transport.js';

const STORE = 'https://store.steampowered.com';
const header = (appid) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`;

function decodeHtml(s) {
  return String(s || '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** Extrai as linhas do HTML devolvido por /search/results (sem DOMParser, que não existe no service worker). */
export function parseSearchRows(html) {
  const rows = [];
  const parts = String(html || '').split(/<a\s+href="/).slice(1);
  for (const part of parts) {
    const href = part.slice(0, part.indexOf('"'));
    const appid = part.match(/data-ds-appid="(\d+)/)?.[1];
    const title = part.match(/<span class="title">([\s\S]*?)<\/span>/)?.[1];
    if (!appid || !title) continue;
    rows.push({
      appid,
      title: decodeHtml(title).trim(),
      url: href.split('?')[0],
      discount: part.match(/class="discount_pct">\s*(-?\d+%)/)?.[1] || null,
    });
  }
  return rows;
}

export function parseLoggedIn(html) {
  const raw = String(html || '').match(/data-userinfo="([^"]*)"/)?.[1];
  if (!raw) return null;
  try {
    return !!JSON.parse(decodeHtml(raw)).logged_in;
  } catch {
    return null;
  }
}

// Roda dentro da página do app na Steam (mundo MAIN, para o botão funcionar).
export async function steamClaimScript() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
  const cfg = document.getElementById('application_config');
  let info = {};
  try { info = JSON.parse(cfg?.dataset?.userinfo || '{}'); } catch { /* ignora */ }
  if (!info.logged_in) return { result: 'login_required' };
  if (document.querySelector('.game_area_already_owned')) return { result: 'already_owned' };
  if (document.querySelector('#app_agegate, .agegate_birthday_selector')) {
    return { result: 'manual', message: 'A Steam pediu verificação de idade.' };
  }
  const block = [...document.querySelectorAll('.game_area_purchase_game')].find((b) => {
    const price = text(b.querySelector('.discount_final_price, .game_purchase_price'));
    const isZero = /(^|\D)0([.,]00)?(\D|$)/.test(price) || /grátis|free/i.test(price);
    const hasAdd = [...b.querySelectorAll('a, button')].some((a) => /adicionar à conta|add to account/i.test(text(a)));
    return isZero && hasAdd;
  });
  if (!block) return { result: 'not_free', message: 'Nenhuma oferta grátis "Adicionar à conta" na página.' };
  const btn = [...block.querySelectorAll('a, button')].find((a) => /adicionar à conta|add to account/i.test(text(a)));
  btn.click();
  for (let i = 0; i < 30; i++) {
    await sleep(500);
    if (document.querySelector('.game_area_already_owned')) return { result: 'claimed' };
    if (/foi adicionado|added to your account|agora está na sua|now in your library/i.test(text(document.body))) return { result: 'claimed' };
  }
  return { result: 'unverified' };
}

export function createSteamProvider() {
  async function fetchSearch(params) {
    const qs = new URLSearchParams({ infinite: '1', l: 'portuguese', ...params });
    const res = await fetch(`${STORE}/search/results/?${qs}`, { credentials: 'omit', cache: 'no-store' });
    if (!res.ok) throw new Error(`Steam: HTTP ${res.status}`);
    const json = await res.json();
    return parseSearchRows(json.results_html);
  }

  async function details(appid, cc) {
    try {
      const res = await fetch(`${STORE}/api/appdetails?appids=${appid}&cc=${cc}&l=portuguese`, { credentials: 'omit' });
      const d = (await res.json())?.[appid]?.data;
      return d || null;
    } catch {
      return null;
    }
  }

  return {
    id: 'steam',
    name: 'Steam',
    claimSupport: 'auto',
    storeUrl: `${STORE}/genre/Free%20to%20Play/`,
    loginUrl: `${STORE}/login/`,

    async listFreeGames({ country = 'BR' } = {}) {
      const cc = country.toLowerCase();
      const [keep, f2p] = await Promise.all([
        fetchSearch({ maxprice: 'free', specials: '1', cc }),
        fetchSearch({ genre: 'Free to Play', filter: 'topsellers', cc }).catch(() => []),
      ]);
      const games = [];
      for (const r of keep) {
        const d = await details(r.appid, cc);
        games.push({
          key: `steam:${r.appid}`,
          provider: 'steam',
          providerName: 'Steam',
          title: d?.name || r.title,
          status: 'free',
          claimMode: 'auto',
          appid: r.appid,
          url: `${STORE}/app/${r.appid}/?l=portuguese`,
          image: d?.header_image || header(r.appid),
          description: d?.short_description ? decodeHtml(d.short_description) : null,
          developer: d?.developers?.join(', ') || null,
          publisher: d?.publishers?.join(', ') || null,
          releaseText: d?.release_date?.date || null,
          originalPrice: d?.price_overview?.initial_formatted || null,
          offerType: d?.type === 'dlc' ? 'ADD_ON' : 'BASE_GAME',
          startDate: null,
          endDate: null,
          owned: null,
        });
      }
      for (const r of f2p.slice(0, 24)) {
        games.push({
          key: `steam:f2p:${r.appid}`,
          provider: 'steam',
          providerName: 'Steam',
          title: r.title,
          status: 'f2p',
          claimMode: 'none',
          appid: r.appid,
          url: `${STORE}/app/${r.appid}/?l=portuguese`,
          image: header(r.appid),
          owned: null,
        });
      }
      return games;
    },

    async checkSession({ allowBackgroundTab = true } = {}) {
      this._viaTab = false;
      try {
        let logged = null;
        try {
          const res = await fetch(`${STORE}/?l=portuguese`, { credentials: 'include', cache: 'no-store' });
          logged = parseLoggedIn(await res.text());
        } catch { /* tenta pela aba */ }
        if (logged === true) return { session: 'logged_in' };
        // Direto disse "desconectado" (ou falhou): confirma dentro de uma aba da Steam
        logged = parseLoggedIn(await fetchTextInTab({ origin: STORE, url: '/?l=portuguese', allowBackgroundTab }));
        if (logged === null) return { session: 'unknown', error: 'Não consegui ler o estado de login da Steam.' };
        this._viaTab = logged;
        return { session: logged ? 'logged_in' : 'logged_out' };
      } catch (err) {
        return { session: 'unknown', error: err.message };
      }
    },

    async checkOwnership(games, settings = {}) {
      const s = await this.checkSession(settings);
      if (s.session !== 'logged_in') return s;
      try {
        const path = `/dynamicstore/userdata/?t=${Date.now()}`;
        const data = this._viaTab
          ? await fetchJsonInTab({ origin: STORE, url: path, allowBackgroundTab: settings.allowBackgroundTab !== false })
          : await fetch(`${STORE}${path}`, { credentials: 'include', cache: 'no-store' }).then((r) => r.json());
        const owned = new Set((data.rgOwnedApps || []).map(String));
        for (const g of games) {
          g.owned = owned.has(String(g.appid));
          g.ownedCheckedAt = Date.now();
        }
        return { session: 'logged_in' };
      } catch (err) {
        return { session: 'logged_in', error: err.message };
      }
    },

    async claim(game) {
      if (game.claimMode !== 'auto') return { result: 'manual', message: 'Jogo Free to Play: não precisa resgatar.' };
      return runInNewTab(game.url, steamClaimScript, [], { world: 'MAIN', settleMs: 2000 });
    },
  };
}

export const steamProvider = createSteamProvider();
