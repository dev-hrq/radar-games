// Transporte de rede da extensão.
//
// Toda requisição sai direto do seu Chrome para o site da loja. Não existe
// servidor intermediário: a extensão não tem back-end próprio.
//
// Estratégia:
//   1. "direto": o service worker faz o fetch com as credenciais do navegador
//      (os cookies de login que você já tem na loja). Os cookies nunca são
//      lidos nem copiados pela extensão; é o próprio Chrome que os anexa.
//   2. "via aba": se a loja bloquear a chamada direta (ex.: proteção anti-bot),
//      a mesma chamada é executada dentro de uma aba da própria loja. Se não
//      houver aba aberta, uma é aberta em segundo plano e fechada em seguida
//      (pode ser desligado nas configurações).

import { waitForTabComplete } from './tabs.js';

export class TransportError extends Error {
  constructor(message, { status, cause } = {}) {
    super(message);
    this.name = 'TransportError';
    this.status = status;
    this.cause = cause;
  }
}

/** POST JSON a partir do service worker, com os cookies do navegador. */
export async function postJsonDirect(url, body, { timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new TransportError(`Resposta não-JSON (HTTP ${res.status})`, { status: res.status });
    }
    return json;
  } catch (err) {
    if (err instanceof TransportError) throw err;
    throw new TransportError(`Falha de rede: ${err.message}`, { cause: err });
  } finally {
    clearTimeout(timer);
  }
}

/** GET JSON simples (endpoints públicos, sem login). */
export async function getJson(url, { timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: ctrl.signal });
    if (!res.ok) throw new TransportError(`HTTP ${res.status}`, { status: res.status });
    return await res.json();
  } catch (err) {
    if (err instanceof TransportError) throw err;
    throw new TransportError(`Falha de rede: ${err.message}`, { cause: err });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Executa um POST JSON dentro de uma aba do domínio da loja.
 * A função injetada é autocontida (exigência do chrome.scripting).
 */
export async function postJsonViaTab({ origin, url, body, allowBackgroundTab }) {
  const tabs = await chrome.tabs.query({ url: `${origin}/*` });
  let tab = tabs.find((t) => t.status === 'complete' && !t.discarded);
  let created = false;
  if (!tab) {
    if (!allowBackgroundTab) {
      throw new TransportError('Chamada direta bloqueada e abertura de aba em segundo plano desativada');
    }
    tab = await chrome.tabs.create({ url: `${origin}/`, active: false });
    created = true;
    await waitForTabComplete(tab.id);
  }
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [url, body],
      func: async (u, b) => {
        try {
          const r = await fetch(u, {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(b),
          });
          return { ok: true, status: r.status, text: await r.text() };
        } catch (e) {
          return { ok: false, error: String(e) };
        }
      },
    });
    const out = injection?.result;
    if (!out?.ok) throw new TransportError(`Falha na aba da loja: ${out?.error || 'sem resposta'}`);
    try {
      return JSON.parse(out.text);
    } catch {
      throw new TransportError(`Resposta não-JSON na aba da loja (HTTP ${out.status})`, { status: out.status });
    }
  } finally {
    if (created) chrome.tabs.remove(tab.id).catch(() => {});
  }
}

/**
 * Faz um fetch DENTRO de uma aba do site (mesma origem), onde o Chrome sempre
 * envia os cookies da sua sessão. Usado para confirmar o login quando a
 * chamada do service worker volta como "desconectado" — algo comum quando
 * o Chrome bloqueia cookies de terceiros.
 * Retorna o corpo como texto, ou lança TransportError.
 */
export async function fetchTextInTab({ origin, url, method = 'GET', body = null, allowBackgroundTab = true }) {
  const tabs = await chrome.tabs.query({ url: `${origin}/*` });
  let tab = tabs.find((t) => t.status === 'complete' && !t.discarded);
  let created = false;
  if (!tab) {
    if (!allowBackgroundTab) throw new TransportError('Abertura de aba em segundo plano desativada');
    tab = await chrome.tabs.create({ url: `${origin}/`, active: false });
    created = true;
    await waitForTabComplete(tab.id);
  }
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [url, method, body],
      func: async (u, m, b) => {
        try {
          const r = await fetch(u, {
            method: m,
            credentials: 'include',
            cache: 'no-store',
            headers: b ? { 'content-type': 'application/json' } : undefined,
            body: b ? JSON.stringify(b) : undefined,
          });
          return { ok: true, status: r.status, text: await r.text() };
        } catch (e) {
          return { ok: false, error: String(e) };
        }
      },
    });
    const out = injection?.result;
    if (!out?.ok) throw new TransportError(`Falha na aba da loja: ${out?.error || 'sem resposta'}`);
    return out.text;
  } finally {
    if (created) chrome.tabs.remove(tab.id).catch(() => {});
  }
}

/** Igual a fetchTextInTab, mas devolve JSON. */
export async function fetchJsonInTab(opts) {
  const text = await fetchTextInTab(opts);
  try {
    return JSON.parse(text);
  } catch {
    throw new TransportError('Resposta não-JSON na aba da loja');
  }
}

/** POST JSON tentando o caminho direto e caindo para a aba da loja se preciso. */
export async function postJson({ origin, url, body, allowBackgroundTab = true }) {
  try {
    return await postJsonDirect(url, body);
  } catch (directErr) {
    console.warn('[radar] chamada direta falhou, tentando via aba da loja:', directErr.message);
    return postJsonViaTab({ origin, url, body, allowBackgroundTab });
  }
}
