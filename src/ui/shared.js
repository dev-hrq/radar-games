// Utilidades compartilhadas entre o painel e o popup.

export const send = (type, extra = {}) => chrome.runtime.sendMessage({ type, ...extra });

export async function loadState() {
  const { state } = await chrome.storage.local.get('state');
  return state || { providers: {} };
}

export function allGames(state) {
  return Object.values(state.providers || {}).flatMap((p) => p.games || []);
}

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

/** Só permite URLs https (imagens vindas da API). */
export function safeUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

const MONTHS = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
const pad = (n) => String(n).padStart(2, '0');

/** "18 de dez. às 13:00" no fuso do seu computador */
export function fmtShort(ts) {
  const d = new Date(ts);
  return `${d.getDate()} de ${MONTHS[d.getMonth()]} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "18/12/2026 às 13:00" */
export function fmtLong(ts) {
  const d = new Date(ts);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "25/05/22" */
export function fmtDate(ts) {
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return null;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)}`;
}

export function tzLabel() {
  try {
    return new Intl.DateTimeFormat('pt-BR', { timeZoneName: 'short' })
      .formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || '';
  } catch {
    return '';
  }
}

/** "00:22:50:58" (dias:horas:min:seg) */
export function countdown(ts, now = Date.now()) {
  let s = Math.max(0, Math.floor((ts - now) / 1000));
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  return `${pad(d)}:${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function timeAgo(ts) {
  if (!ts) return 'nunca';
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return 'agora mesmo';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dia(s)`;
}

/** Texto e classe do selo de biblioteca */
export function ownershipBadge(game, session) {
  if (game.status !== 'free') return null;
  if (game.owned === true) return { cls: 'own', text: 'Na biblioteca' };
  if (game.owned === false) return { cls: 'missing', text: game.partial ? 'Parcialmente na biblioteca' : 'Não está na biblioteca' };
  if (session === 'logged_out') return { cls: 'unknown', text: 'Entre na loja para verificar' };
  if (game.mystery) return null;
  return { cls: 'unknown', text: 'Não verificado' };
}

/** Atualiza todos os elementos [data-countdown] a cada segundo */
export function startTicker(root = document) {
  const tick = () => {
    const now = Date.now();
    root.querySelectorAll('[data-countdown]').forEach((el) => {
      el.textContent = countdown(Number(el.dataset.countdown), now);
    });
  };
  tick();
  return setInterval(tick, 1000);
}

export const RESULT_TEXT = {
  claimed: 'Resgatado',
  already_owned: 'Já estava na biblioteca',
  login_required: 'Sem acesso (credenciais)',
  captcha: 'A loja pediu CAPTCHA',
  manual: 'Concluir manualmente',
  not_free: 'Não estava grátis — nada foi feito',
  unverified: 'Não confirmado',
  error: 'Erro',
  stopped: 'Interrompido (resgate desligado)',
};
