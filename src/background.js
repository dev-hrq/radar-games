// Service worker: agenda verificações, valida acessos, consulta as lojas,
// faz os resgates ligados por você, atualiza o contador do ícone e mostra
// notificações. Toda a informação fica em chrome.storage.local.

import { providers, getProvider } from './providers/index.js';
import {
  getSettings, saveSettings, setSite, getState, saveProviderState,
  getNotified, saveNotified, wipeAll, addHistory,
} from './lib/storage.js';

const ALARM = 'radar-refresh';
let running = null;
let stopRequested = false;

const RESULT_TEXT = {
  claimed: 'Resgatado',
  already_owned: 'Já estava na biblioteca',
  login_required: 'Sem acesso (credenciais)',
  captcha: 'A loja pediu CAPTCHA',
  manual: 'Precisa concluir manualmente',
  not_free: 'Não estava grátis — nada foi feito',
  unverified: 'Não confirmado',
  error: 'Erro',
  stopped: 'Interrompido (resgate desligado)',
};

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

/** Uma verificação automática por dia. */
async function scheduleAlarm() {
  const { lastCycleAt = 0 } = await chrome.storage.local.get('lastCycleAt');
  const dueIn = Math.max(1, Math.ceil((lastCycleAt + DAY_MS - Date.now()) / 60000));
  await chrome.alarms.clear(ALARM);
  chrome.alarms.create(ALARM, { delayInMinutes: dueIn, periodInMinutes: 24 * 60 });
}

async function dailyCycleIsDue() {
  const { lastCycleAt = 0 } = await chrome.storage.local.get('lastCycleAt');
  return Date.now() - lastCycleAt >= DAY_MS - 5 * 60 * 1000;
}

function notify(id, title, message, hash = '') {
  chrome.notifications.create(`app|${hash}|${id}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title,
    message,
    priority: 1,
  });
}

async function updateBadge() {
  const state = await getState();
  const list = Object.values(state.providers);
  const pending = list.flatMap((p) => p.games || []).filter((g) => g.status === 'free' && g.owned === false).length;
  const loggedOut = list.some((p) => p.session === 'logged_out');
  await chrome.action.setBadgeBackgroundColor({ color: loggedOut && !pending ? '#b7791f' : '#2563eb' });
  await chrome.action.setBadgeText({ text: pending ? String(pending) : loggedOut ? '!' : '' });
}

function baseInfo(p) {
  return { id: p.id, name: p.name, storeUrl: p.storeUrl, loginUrl: p.loginUrl, claimSupport: p.claimSupport };
}

// ---------------------------------------------------------------------------
// Etapas
// ---------------------------------------------------------------------------

/** 1. Valida o acesso de cada loja monitorada. */
async function validateSessions(list, settings) {
  const sessions = {};
  for (const p of list) {
    try {
      sessions[p.id] = { ...(await p.checkSession(settings)), checkedAt: Date.now() };
    } catch (err) {
      sessions[p.id] = { session: 'unknown', error: err.message, checkedAt: Date.now() };
    }
  }
  return sessions;
}

/** 2. Lista os jogos grátis e confere a biblioteca. */
async function refreshProvider(p, settings, sessionInfo) {
  const previous = (await getState()).providers[p.id];
  try {
    const games = await p.listFreeGames(settings);
    let { session, error } = sessionInfo || {};
    if (session === 'logged_in' || session === 'unknown' || !session) {
      const r = await p.checkOwnership(games, settings);
      session = r.session === 'unknown' && session ? session : r.session;
      error = r.error || error;
    }
    const state = {
      ...baseInfo(p), games, session: session || 'unknown', sessionError: error || null,
      updatedAt: Date.now(), error: null, lastClaim: previous?.lastClaim || null,
    };
    await saveProviderState(p.id, state);
    return state;
  } catch (err) {
    const state = {
      ...baseInfo(p), ...(previous || {}), games: previous?.games || [],
      session: sessionInfo?.session || previous?.session || 'unknown',
      error: err.message || String(err), failedAt: Date.now(),
    };
    await saveProviderState(p.id, state);
    return state;
  }
}

/** 3. Resgata os jogos de uma loja, parando se o resgate for desligado. */
async function claimProvider(p, state, { requireToggle }) {
  const entries = [];
  const targets = (state.games || []).filter((g) => g.status === 'free' && g.owned === false && g.claimMode === 'auto');
  for (const g of targets) {
    const settings = await getSettings();
    if (stopRequested || (requireToggle && !settings.sites[p.id]?.autoClaim)) {
      entries.push({ at: Date.now(), provider: p.id, providerName: p.name, title: g.title, key: g.key, result: 'stopped' });
      break;
    }
    let r;
    try {
      r = (await p.claim(g)) || { result: 'unverified' };
    } catch (err) {
      r = { result: 'error', message: err.message };
    }
    entries.push({ at: Date.now(), provider: p.id, providerName: p.name, title: g.title, key: g.key, url: g.url, ...r });
    if (r.result === 'login_required') break; // sem sessão, não adianta continuar nesta loja
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Ciclo completo
// ---------------------------------------------------------------------------

/**
 * @param {object} opts
 * @param {string} opts.reason
 * @param {'auto'|string|null} opts.claim  'auto' = lojas com resgate ligado;
 *        id de loja = resgatar só nela; null = só atualizar
 */
async function runCycle({ reason = 'manual', claim = null } = {}) {
  if (running) return running;
  stopRequested = false;
  running = (async () => {
    const settings = await getSettings();
    const list = providers.filter((p) => settings.sites[p.id]?.monitor !== false || p.id === claim);

    // 1) Valida TODOS os acessos antes de qualquer resgate
    const sessions = await validateSessions(list, settings);

    // 2) Atualiza listas e bibliotecas
    const states = {};
    for (const p of list) states[p.id] = await refreshProvider(p, settings, sessions[p.id]);

    // 3) Resgates
    const claimList = list.filter((p) => (claim === 'auto' ? settings.sites[p.id]?.autoClaim : claim === p.id));
    const history = [];
    const failedCreds = [];
    for (const p of claimList) {
      if (states[p.id].session !== 'logged_in') {
        failedCreds.push(p);
        history.push({ at: Date.now(), provider: p.id, providerName: p.name, title: '—', result: 'login_required',
          message: `Não foi possível acessar ${p.name}: você não está conectado neste Chrome.` });
        continue;
      }
      const entries = await claimProvider(p, states[p.id], { requireToggle: claim === 'auto' || claim === p.id });
      history.push(...entries);
      if (entries.length) {
        // 4) Confere de novo a biblioteca para confirmar o que foi resgatado
        states[p.id] = await refreshProvider(p, settings, { session: 'logged_in' });
        for (const e of entries) {
          const g = states[p.id].games.find((x) => x.key === e.key);
          if (g?.owned === true && ['unverified', 'claimed', 'error'].includes(e.result)) e.result = 'claimed';
        }
        await saveProviderState(p.id, { ...states[p.id], lastClaim: { at: Date.now(), count: entries.filter((e) => e.result === 'claimed').length } });
      }
    }
    await addHistory(history);
    if (reason !== 'manual') await chrome.storage.local.set({ lastCycleAt: Date.now() });
    await updateBadge();
    await notifyCycle({ states, history, failedCreds, settings });
    console.info('[radar] ciclo concluído:', reason);
    return { state: await getState(), history };
  })().finally(() => { running = null; });
  return running;
}

async function notifyCycle({ states, history, failedCreds, settings }) {
  if (!settings.notifications) return;
  const notified = await getNotified();

  // Falhas de credencial: uma notificação por loja a cada 12 h
  for (const p of failedCreds) {
    const id = `cred:${p.id}:${Math.floor(Date.now() / (12 * 3600e3))}`;
    if (notified.has(id)) continue;
    notified.add(id);
    notify(id, `Não deu certo na ${p.name}`,
      `Motivo: credenciais — você não está conectado na ${p.name} neste Chrome. Os outros sites foram resgatados normalmente.`,
      '#/sites');
  }

  // Resultado de cada resgate
  for (const e of history) {
    if (e.title === '—') continue;
    if (e.result === 'claimed') notify(`ok:${e.key}`, `Resgatado na ${e.providerName}`, `${e.title}${e.code ? ` — código: ${e.code}` : ''}`, '#/historico');
    else if (['captcha', 'manual', 'error', 'unverified'].includes(e.result)) {
      notify(`warn:${e.key}:${e.at}`, `${e.providerName}: ${RESULT_TEXT[e.result]}`,
        `${e.title}${e.message ? ` — ${e.message}` : ''}`, `#/jogo/${encodeURIComponent(e.key)}`);
    }
  }

  // Jogos novos fora da biblioteca (quando não há resgate automático)
  for (const p of Object.values(states)) {
    if (settings.sites[p.id]?.autoClaim) continue;
    for (const g of p.games || []) {
      if (g.status !== 'free' || g.owned === true || g.mystery) continue;
      const id = `new:${g.key}:${g.endDate || ''}`;
      if (notified.has(id)) continue;
      notified.add(id);
      notify(id, `Grátis na ${p.name}: ${g.title}`,
        g.owned === false ? 'Ainda não está na sua biblioteca.' : 'Clique para ver.',
        `#/jogo/${encodeURIComponent(g.key)}`);
    }
  }
  await saveNotified(notified);
}

/** Resgata um único jogo (botão na tela de detalhe). */
async function claimOne(key) {
  const state = await getState();
  const game = Object.values(state.providers).flatMap((p) => p.games || []).find((g) => g.key === key);
  if (!game) return { result: 'error', message: 'Jogo não encontrado.' };
  const p = getProvider(game.provider);
  const settings = await getSettings();
  const s = await p.checkSession(settings);
  let entry;
  if (s.session !== 'logged_in') {
    entry = { result: 'login_required', message: `Você não está conectado na ${p.name} neste Chrome.` };
  } else {
    try {
      entry = (await p.claim(game)) || { result: 'unverified' };
    } catch (err) {
      entry = { result: 'error', message: err.message };
    }
    const fresh = await refreshProvider(p, settings, { session: 'logged_in' });
    const g = fresh.games.find((x) => x.key === key);
    if (g?.owned === true && ['unverified', 'claimed', 'error'].includes(entry.result)) entry.result = 'claimed';
  }
  const full = { at: Date.now(), provider: p.id, providerName: p.name, title: game.title, key, url: game.url, ...entry };
  await addHistory([full]);
  await updateBadge();
  return full;
}

function openApp(hash = '') {
  return chrome.tabs.create({ url: chrome.runtime.getURL(`src/ui/app.html${hash}`) });
}

// ---------------------------------------------------------------------------
// Eventos
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async () => {
  if (await dailyCycleIsDue()) await runCycle({ reason: 'install', claim: 'auto' });
  await scheduleAlarm();
});

// Ao abrir o Chrome, só verifica se a verificação do dia ainda não aconteceu
chrome.runtime.onStartup.addListener(async () => {
  if (await dailyCycleIsDue()) await runCycle({ reason: 'startup', claim: 'auto' });
  await scheduleAlarm();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM && (await dailyCycleIsDue())) runCycle({ reason: 'alarm', claim: 'auto' });
});

chrome.notifications.onClicked.addListener((id) => {
  const [, hash] = id.split('|');
  openApp(hash || '');
  chrome.notifications.clear(id);
});

// Mensagens das telas. Só aceita mensagens da própria extensão.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  (async () => {
    switch (msg?.type) {
      case 'refresh': return runCycle({ reason: 'manual' });
      case 'claimAll': return runCycle({ reason: 'manual-claim', claim: 'auto' });
      case 'claimSite': return runCycle({ reason: 'manual-claim-site', claim: msg.provider });
      case 'claimGame': return claimOne(msg.key);
      case 'stop': stopRequested = true; return true;
      case 'isRunning': return !!running;
      case 'validate': {
        const settings = await getSettings();
        const list = providers.filter((p) => settings.sites[p.id]?.monitor !== false);
        const sessions = await validateSessions(list, settings);
        const state = await getState();
        for (const p of list) {
          const prev = state.providers[p.id] || { ...baseInfo(p), games: [] };
          await saveProviderState(p.id, { ...prev, ...baseInfo(p), session: sessions[p.id].session, sessionError: sessions[p.id].error || null, sessionCheckedAt: Date.now() });
        }
        await updateBadge();
        return list.map((p) => ({ ...baseInfo(p), ...sessions[p.id] }));
      }
      case 'getSettings': return getSettings();
      case 'saveSettings': {
        const { intervalHours, ...patch } = msg.patch || {}; // intervalo é fixo (1x ao dia)
        return saveSettings(patch);
      }
      case 'setSite': {
        const s = await setSite(msg.provider, msg.patch || {});
        // Desligou: o ciclo em andamento para no próximo jogo.
        // Ligou: entra no próximo ciclo diário (ou use "Resgatar agora").
        return s;
      }
      case 'wipe': {
        await wipeAll();
        await chrome.action.setBadgeText({ text: '' });
        return true;
      }
      case 'openApp': return openApp(msg.hash || '');
      case 'openStore': {
        const p = getProvider(msg.provider);
        let url = p?.storeUrl;
        try {
          // Só abre endereços do mesmo site da loja
          const host = (u) => new URL(u).hostname.split('.').slice(-2).join('.');
          if (msg.url && p && host(msg.url) === host(p.storeUrl)) url = msg.url;
        } catch { /* mantém storeUrl */ }
        if (url) await chrome.tabs.create({ url });
        return true;
      }
      default: return null;
    }
  })().then(sendResponse, (err) => sendResponse({ error: err.message }));
  return true;
});
