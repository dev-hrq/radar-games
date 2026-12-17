import { send, loadState, esc, safeUrl, fmtShort, ownershipBadge } from '../ui/shared.js';

const NAMES = { epic: 'Epic', gog: 'GOG', amazon: 'Amazon', steam: 'Steam' };
const $ = (id) => document.getElementById(id);

function msg(text) {
  $('msg').textContent = text;
  $('msg').hidden = !text;
}

async function render() {
  const state = await loadState();
  const settings = await send('getSettings');

  $('sites').innerHTML = Object.keys(NAMES).map((id) => {
    const p = state.providers[id] || {};
    const site = settings.sites[id] || {};
    const label = site.monitor === false ? 'desligado' : site.autoClaim ? 'resgate ligado' : 'só monitorar';
    return `<div class="site" title="${esc(p.session || 'não verificado')}">
      <span class="dot ${esc(site.monitor === false ? '' : p.session || '')}"></span>${NAMES[id]}<small>${label}</small></div>`;
  }).join('');

  const games = Object.values(state.providers)
    .filter((p) => settings.sites[p.id]?.monitor !== false)
    .flatMap((p) => (p.games || []).filter((g) => g.status === 'free').map((g) => ({ g, session: p.session })))
    .sort((a, b) => (a.g.owned === false ? -1 : 0) - (b.g.owned === false ? -1 : 0));

  $('list').innerHTML = games.length
    ? games.map(({ g, session }) => {
      const b = ownershipBadge(g, session);
      const src = safeUrl(g.image);
      return `<div class="item" data-key="${esc(g.key)}">
        ${src ? `<img src="${esc(src)}" alt="">` : '<div class="ph"></div>'}
        <div><div class="t">${esc(g.title)}</div>
          <div class="s">${esc(g.providerName)}${g.endDate ? ` · até ${esc(fmtShort(g.endDate))}` : ''}</div>
          ${b ? `<span class="badge ${b.cls}">${esc(b.text)}</span>` : ''}</div>
      </div>`;
    }).join('')
    : '<div class="empty">Nenhum jogo grátis no momento — ou clique em “Abrir painel” para atualizar.</div>';

  const out = Object.values(state.providers).filter((p) => p.session === 'logged_out' && settings.sites[p.id]?.monitor !== false);
  msg(out.length ? `Sem acesso (credenciais) em: ${out.map((p) => p.name).join(', ')}. Entre nesses sites neste Chrome.` : '');
}

$('open').addEventListener('click', () => { send('openApp'); window.close(); });
$('list').addEventListener('click', (e) => {
  const item = e.target.closest('[data-key]');
  if (item) { send('openApp', { hash: `#/jogo/${encodeURIComponent(item.dataset.key)}` }); window.close(); }
});
$('validate').addEventListener('click', async () => {
  $('validate').disabled = true;
  const res = await send('validate');
  $('validate').disabled = false;
  await render();
  const bad = (res || []).filter((r) => r.session !== 'logged_in');
  if (!bad.length) msg('Todos os acessos confirmados ✓');
});
$('claim').addEventListener('click', async () => {
  $('claim').disabled = true;
  msg('Validando acessos e resgatando… pode fechar este popup, o resultado chega por notificação.');
  const res = await send('claimAll');
  $('claim').disabled = false;
  await render();
  const ok = (res?.history || []).filter((h) => h.result === 'claimed').length;
  msg(res?.history?.length ? `${ok} resgatado(s). Detalhes no Histórico do painel.` : 'Nada para resgatar agora (ou nenhum site com resgate ligado).');
});

$('ver').textContent = `v${chrome.runtime.getManifest().version}`;
render();
