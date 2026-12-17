// Provedor: Amazon Luna (jogos inclusos no Prime) — EXPERIMENTAL
//
// A Amazon não tem API pública para isso. A extensão abre
// https://luna.amazon.com/claims/home numa aba sem foco e lê os cartões
// "Resgatar jogo". O layout da página muda com frequência; se algo falhar,
// a extensão avisa em vez de insistir.

import { runInNewTab } from '../lib/tabs.js';

const CLAIMS_URL = 'https://luna.amazon.com/claims/home';
const CLAIM_RE = /^(resgatar jogo|resgatar|claim game|claim|get game|obter jogo)$/i;
const DONE_RE = /^(resgatado|claimed|ver código|view code|copiar código|copy code|jogar|play|na biblioteca|in library)$/i;

// Lê os cartões da página de resgates (mundo isolado).
export async function amazonListScript() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
  const CLAIM = /^(resgatar jogo|resgatar|claim game|claim|get game|obter jogo)$/i;
  const DONE = /^(resgatado|claimed|ver código|view code|copiar código|copy code|jogar|play|na biblioteca|in library)$/i;
  const isSignin = () => /\/ap\/signin|signin|\/login/i.test(location.href) ||
    !!document.querySelector('#ap_email, input[name="email"][type="email"]');

  let buttons = [];
  for (let i = 0; i < 40; i++) {
    if (isSignin()) return { session: 'logged_out' };
    buttons = [...document.querySelectorAll('button, a')].filter((b) => CLAIM.test(text(b)) || DONE.test(text(b)));
    if (buttons.length) break;
    await sleep(500);
  }
  if (!buttons.length) {
    const signInBtn = [...document.querySelectorAll('button, a')].some((b) => /^(entrar|sign in|fazer login)$/i.test(text(b)));
    return signInBtn ? { session: 'logged_out' } : { session: 'unknown', error: 'Nenhum cartão de resgate encontrado na página.' };
  }

  const items = [];
  for (const b of buttons) {
    let card = b.parentElement;
    for (let i = 0; i < 8 && card && !card.querySelector('img'); i++) card = card.parentElement;
    if (!card) continue;
    const imgs = [...card.querySelectorAll('img')];
    const cover = imgs.sort((a, c) => (c.naturalWidth * c.naturalHeight) - (a.naturalWidth * a.naturalHeight))[0];
    const titleEl = card.querySelector('[data-a-target*="title" i], h2, h3, h4, [class*="title" i]');
    const title = text(titleEl) || cover?.alt || '';
    if (!title || items.some((x) => x.title === title)) continue;
    const badge = imgs.find((i) => /epic|gog|steam|legacy|ubisoft|ea\b|origin|battle/i.test(`${i.alt} ${i.src}`));
    items.push({
      title,
      image: cover?.src || null,
      claimed: DONE.test(text(b)),
      platform: badge ? (badge.alt || badge.src.match(/epic|gog|steam|legacy|ubisoft|ea|origin/i)?.[0] || '') : '',
    });
  }
  return { session: 'logged_in', items };
}

// Resgata um jogo pelo título (mundo isolado).
export async function amazonClaimScript(title) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
  const CLAIM = /^(resgatar jogo|resgatar|claim game|claim|get game|obter jogo|resgatar agora|claim now)$/i;
  const DONE = /^(resgatado|claimed|ver código|view code|copiar código|copy code|jogar|play)$/i;
  if (/\/ap\/signin|signin/i.test(location.href)) return { result: 'login_required' };

  let btn = null;
  for (let i = 0; i < 40 && !btn; i++) {
    btn = [...document.querySelectorAll('button, a')].find((b) => {
      if (!(CLAIM.test(text(b)) || DONE.test(text(b)))) return false;
      let card = b.parentElement;
      for (let j = 0; j < 8 && card; j++, card = card.parentElement) {
        if (text(card).includes(title)) return true;
      }
      return false;
    });
    if (!btn) await sleep(500);
  }
  if (!btn) return { result: 'error', message: 'Cartão do jogo não encontrado na página da Amazon.' };
  if (DONE.test(text(btn))) return { result: 'already_owned' };
  btn.click();

  // Pode abrir um detalhe/diálogo com um segundo botão de confirmação
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    const body = text(document.body);
    if (/\/ap\/signin|signin/i.test(location.href)) return { result: 'login_required' };
    if (/vincul|link (your )?account|conectar (sua )?conta|connect (your )?account/i.test(body)) {
      return { result: 'manual', message: 'A Amazon pediu para vincular a conta da loja do jogo. Conclua manualmente uma vez.' };
    }
    if (document.querySelector('iframe[src*="captcha"], [id*="captcha" i]')) return { result: 'captcha' };
    const code = body.match(/\b([A-Z0-9]{4,6}(?:-[A-Z0-9]{4,6}){2,4})\b/)?.[1];
    if (code) return { result: 'claimed', code };
    if (/resgatado com sucesso|successfully claimed|você resgatou|you claimed|claimed!/i.test(body)) return { result: 'claimed' };
    // Só confirma dentro de um diálogo ou na página de detalhe do próprio jogo,
    // nunca no botão de outro cartão da lista.
    const onDetail = !/\/claims\/home/.test(location.pathname) && body.includes(title);
    const scope = onDetail ? 'button' : '[role="dialog"] button, [aria-modal="true"] button';
    const confirm = [...document.querySelectorAll(scope)].find((b) => CLAIM.test(text(b)) && b !== btn && !b.disabled);
    if (confirm && i % 4 === 0) confirm.click();
  }
  return { result: 'unverified' };
}

export function createAmazonProvider() {
  let cache = null; // resultado da última leitura da página (vale 2 min)

  async function read() {
    if (cache && Date.now() - cache.at < 120000) return cache.data;
    const data = (await runInNewTab(CLAIMS_URL, amazonListScript, [], { settleMs: 3000 })) || { session: 'unknown' };
    if (data.result === 'unverified') data.session = 'unknown';
    cache = { at: Date.now(), data };
    return data;
  }

  return {
    id: 'amazon',
    name: 'Amazon Luna',
    claimSupport: 'experimental',
    storeUrl: CLAIMS_URL,
    loginUrl: CLAIMS_URL,

    async listFreeGames() {
      const data = await read();
      return (data.items || []).map((it) => ({
        key: `amazon:${it.title}`,
        provider: 'amazon',
        providerName: 'Amazon Luna',
        title: it.title,
        status: 'free',
        claimMode: 'auto',
        platform: it.platform || null,
        url: CLAIMS_URL,
        image: it.image,
        startDate: null,
        endDate: null,
        owned: data.session === 'logged_in' ? !!it.claimed : null,
      }));
    },

    async checkSession() {
      cache = null;
      const data = await read();
      return { session: data.session || 'unknown', error: data.error };
    },

    async checkOwnership() {
      const data = await read();
      return { session: data.session || 'unknown', error: data.error };
    },

    async claim(game) {
      cache = null;
      return runInNewTab(CLAIMS_URL, amazonClaimScript, [game.title], { settleMs: 3000 });
    },
  };
}

export const amazonProvider = createAmazonProvider();

// Exportados para testes
export const _patterns = { CLAIM_RE, DONE_RE };
