import {
  send, loadState, allGames, esc, safeUrl, fmtShort, fmtLong, fmtDate, tzLabel,
  countdown, timeAgo, ownershipBadge, startTicker, RESULT_TEXT,
} from './shared.js';

const view = document.getElementById('view');
const banner = document.getElementById('banner');
const updatedEl = document.getElementById('updated');
const refreshBtn = document.getElementById('refresh');

const SITE_INFO = {
  epic: { name: 'Epic Games Store', desc: 'Jogo grátis da semana e jogos misteriosos. Resgate pela página do jogo; para se a loja pedir CAPTCHA.' },
  gog: { name: 'GOG', desc: 'Brinde da página inicial (resgate automático) e jogos com 100% de desconto (abre a página para você concluir).' },
  amazon: { name: 'Amazon Luna', desc: 'Jogos da página "Resgatar jogos" (Prime). Experimental: o site muda com frequência.' },
  steam: { name: 'Steam', desc: 'Promoções grátis para sempre ("Adicionar à conta"). Jogos Free to Play aparecem só para consulta.' },
};

let state = { providers: {} };
let settings = null;
let loading = false;

// ---------------------------------------------------------------------------
// Componentes
// ---------------------------------------------------------------------------

function img(url, alt = '', id = '') {
  const src = safeUrl(url);
  return src
    ? `<img ${id ? `id="${id}"` : ''} src="${esc(src)}" alt="${esc(alt)}" loading="lazy">`
    : `<div style="aspect-ratio:16/9;background:linear-gradient(135deg,#25252b,#16161a)"></div>`;
}

function freeUntil(g) {
  return g.endDate ? `Grátis - ${fmtShort(g.endDate)}` : 'Grátis por tempo limitado';
}

function cardHtml(g, session) {
  const badge = ownershipBadge(g, session);
  const chip = badge ? `<span class="chip ${badge.cls}">${esc(badge.text)}</span>` : '';
  const href = `#/jogo/${encodeURIComponent(g.key)}`;

  if (g.status === 'upcoming' && g.mystery) {
    return `
      <a class="card mystery" href="${href}">
        <div class="card-media">${img(g.image, 'Jogo misterioso')}<div class="card-bar">Jogo misterioso</div></div>
        <div class="card-sub">Desbloqueando em <span data-countdown="${g.startDate}">${countdown(g.startDate)}</span></div>
      </a>`;
  }
  if (g.status === 'upcoming') {
    return `
      <a class="card" href="${href}">
        <div class="card-media">${img(g.image, g.title)}<div class="card-bar">Em breve</div></div>
        <div class="card-title">${esc(g.title)}</div>
        <div class="card-sub">Grátis de ${esc(fmtShort(g.startDate))} até ${esc(fmtShort(g.endDate))}</div>
      </a>`;
  }
  if (g.status === 'f2p') {
    const own = g.owned === true ? '<span class="chip own">Na biblioteca</span>' : '';
    return `
      <a class="card" href="${href}">
        <div class="card-media">${img(g.image, g.title)}${own}<div class="card-bar">Free to Play</div></div>
        <div class="card-title">${esc(g.title)}</div>
      </a>`;
  }
  const sub = g.platform ? `${freeUntil(g)} · resgate na ${g.platform}` : freeUntil(g);
  return `
    <a class="card" href="${href}">
      <div class="card-media">${img(g.image, g.title)}${chip}<div class="card-bar free">${g.claimMode === 'manual' ? 'Grátis · manual' : 'Grátis'}</div></div>
      <div class="card-title">${esc(g.title)}</div>
      <div class="card-sub">${esc(sub)}</div>
    </a>`;
}

function renderBanner() {
  const list = Object.values(state.providers).filter((p) => settings?.sites?.[p.id]?.monitor !== false);
  const loggedOut = list.filter((p) => p.session === 'logged_out');
  const failed = list.filter((p) => p.error);
  if (loggedOut.length) {
    banner.className = 'banner';
    banner.innerHTML = `
      <div class="banner-text">
        <strong>Sem acesso à sua biblioteca em: ${esc(loggedOut.map((p) => p.name).join(', '))}.</strong>
        Você não está conectado ${loggedOut.length > 1 ? 'nessas lojas' : 'nessa loja'} neste Chrome. Entre pelo site da loja e
        depois clique em <em>Validar acessos</em>. Já entrou? Confira se foi <strong>neste mesmo perfil do Chrome</strong>
        (cada perfil tem seus próprios logins). Os outros sites continuam funcionando normalmente.
      </div>
      <div class="banner-actions">
        <a class="btn primary small" href="#/sites">Ver sites</a>
        <button class="btn ghost small" data-action="validate">Validar acessos</button>
      </div>`;
    banner.hidden = false;
  } else if (failed.length) {
    banner.className = 'banner error';
    banner.innerHTML = `
      <div class="banner-text"><strong>Não foi possível atualizar ${esc(failed.map((p) => p.name).join(', '))}.</strong> ${esc(failed[0].error)}</div>
      <div class="banner-actions"><button class="btn ghost small" data-action="refresh">Tentar de novo</button></div>`;
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }
}

// ---------------------------------------------------------------------------
// Tela: lista ("Jogos grátis")
// ---------------------------------------------------------------------------

function renderList() {
  const list = Object.values(state.providers).filter((p) => settings?.sites?.[p.id]?.monitor !== false);
  let html = `
    <p class="eyebrow">Jogue mais</p>
    <h1>Jogos grátis</h1>
    <p class="lead">O que as lojas estão dando agora e o que vem a seguir. Os jogos que ainda não estão
      na sua biblioteca ficam marcados em laranja. Clique em um jogo para ver os detalhes e resgatar.</p>`;

  if (!list.length) {
    html += loading
      ? `<div class="grid skeleton">${'<div class="card"><div class="card-media"></div></div>'.repeat(3)}</div>`
      : `<div class="empty">Nenhuma informação ainda. Clique em <strong>Atualizar</strong>.</div>`;
    view.innerHTML = html;
    return;
  }

  for (const p of list) {
    const games = p.games || [];
    const free = games.filter((g) => g.status === 'free');
    const upcoming = games.filter((g) => g.status === 'upcoming');
    const f2p = games.filter((g) => g.status === 'f2p');
    const missing = free.filter((g) => g.owned === false).length;
    const auto = settings?.sites?.[p.id]?.autoClaim;
    html += `<h2 class="section-title">${esc(p.name)}
      <small>${free.length} grátis agora${missing ? ` · ${missing} fora da sua biblioteca` : ''}${auto ? ' · resgate automático ligado' : ''}</small></h2>`;
    if (!free.length && !upcoming.length) {
      const why = p.error ? `Erro ao consultar: ${esc(p.error)}`
        : p.session === 'logged_out' && p.id === 'amazon' ? 'Entre na sua conta Amazon neste Chrome para ver os jogos para resgatar.'
          : 'Nenhum jogo para resgatar nesta loja agora.';
      html += `<div class="empty">${why}</div>`;
    } else {
      html += `<div class="grid">${[...free, ...upcoming].map((g) => cardHtml(g, p.session)).join('')}</div>`;
    }
    if (f2p.length) {
      html += `<p class="subsection">Free to Play populares — sempre grátis, não precisa resgatar</p>
        <div class="grid compact">${f2p.map((g) => cardHtml(g, p.session)).join('')}</div>`;
    }
  }
  view.innerHTML = html;
}

// ---------------------------------------------------------------------------
// Tela: detalhe (estilo página de produto; destaque quando falta na biblioteca)
// ---------------------------------------------------------------------------

function libraryCallout(g, provider) {
  if (g.status === 'f2p') {
    return `<div class="callout unknown"><span class="dot"></span><div>
      <strong>Jogo Free to Play</strong>Sempre gratuito: é só instalar pela loja quando quiser.</div></div>`;
  }
  if (g.status !== 'free') {
    return `<div class="callout unknown"><span class="dot"></span><div>
      <strong>${g.mystery ? 'Jogo ainda não revelado' : 'Ainda não está grátis'}</strong>
      ${g.mystery ? 'A loja revela o jogo quando a promoção começa.' : `Fica grátis a partir de ${esc(fmtLong(g.startDate))}.`}
    </div></div>`;
  }
  if (g.owned === true) {
    return `<div class="callout own"><span class="dot"></span><div>
      <strong>Já está na sua biblioteca</strong>Você já resgatou este jogo. Nada a fazer.</div></div>`;
  }
  if (g.owned === false) {
    return `<div class="callout missing"><span class="dot"></span><div>
      <strong>Este jogo ainda não está na sua biblioteca</strong>
      ${g.endDate ? `Resgate antes de ${esc(fmtLong(g.endDate))} para ficar com ele para sempre.` : 'Resgate enquanto a promoção estiver ativa.'}
      ${g.claimMode === 'manual' ? '<br>Nesta loja o resgate é concluído por você na página do jogo.' : ''}</div></div>`;
  }
  if (provider?.session === 'logged_out') {
    return `<div class="callout unknown"><span class="dot"></span><div>
      <strong>Não consegui ver sua biblioteca</strong>
      Entre na sua conta da ${esc(provider.name)} neste Chrome e valide o acesso novamente.</div></div>`;
  }
  return `<div class="callout unknown"><span class="dot"></span><div>
    <strong>Biblioteca não verificada</strong>Clique em “Verificar novamente”.</div></div>`;
}

function renderDetail(key) {
  const g = allGames(state).find((x) => x.key === key);
  if (!g) {
    view.innerHTML = `<a class="back" href="#/">← Voltar para jogos grátis</a>
      <div class="empty">Este jogo não está mais na lista de jogos grátis.</div>`;
    return;
  }
  const provider = state.providers[g.provider];
  const free = g.status === 'free';
  const canAutoClaim = free && g.owned !== true && g.claimMode === 'auto';

  const images = [...new Set([g.image, g.imageTall].map(safeUrl).filter(Boolean))];
  const thumbs = images.length > 1
    ? `<div class="thumbs">${images.map((u, i) => `<img src="${esc(u)}" alt="" data-thumb="${i}" class="${i ? '' : 'active'}">`).join('')}</div>`
    : '';

  let priceBlock = '';
  if (free) {
    priceBlock = `<div class="price-row">
        <span class="discount">-100%</span>
        ${g.originalPrice ? `<span class="strike">${esc(g.originalPrice)}</span>` : ''}
        <span class="price-now">Grátis</span>
      </div>
      ${g.endDate ? `<div class="ends">A promoção termina ${esc(fmtLong(g.endDate))} ${esc(tzLabel())}</div>` : ''}`;
  } else if (g.status === 'upcoming') {
    priceBlock = `<div class="ends">${g.mystery ? 'Desbloqueia em' : 'Grátis a partir de'} ${
      g.mystery ? `<span data-countdown="${g.startDate}">${countdown(g.startDate)}</span>` : esc(fmtLong(g.startDate))}</div>`;
  } else {
    priceBlock = '<div class="price-row"><span class="price-now">Gratuito para jogar</span></div>';
  }

  const buttons = [];
  if (canAutoClaim) {
    buttons.push(`<button class="btn primary block" data-action="claim" data-key="${esc(g.key)}">Resgatar agora</button>`);
    buttons.push(`<button class="btn block" data-action="open" data-url="${esc(g.url)}" data-provider="${esc(g.provider)}">Abrir na ${esc(g.providerName)}</button>`);
  } else if (free && g.owned !== true) {
    buttons.push(`<button class="btn primary block" data-action="open" data-url="${esc(g.url)}" data-provider="${esc(g.provider)}">Resgatar na ${esc(g.providerName)}</button>`);
  } else {
    buttons.push(`<button class="btn block" data-action="open" data-url="${esc(g.url)}" data-provider="${esc(g.provider)}">Ver na ${esc(g.providerName)}</button>`);
  }
  if (free) buttons.push(`<button class="btn block" data-action="validate">${g.owned === false ? 'Já resgatei — verificar de novo' : 'Verificar novamente'}</button>`);

  const facts = [
    ['Loja', g.providerName],
    ['Resgate em', g.platform],
    ['Desenvolvedor', g.developer],
    ['Editora', g.publisher],
    ['Data de lançamento', g.releaseDate ? fmtDate(g.releaseDate) : g.releaseText ? fmtDate(Date.parse(g.releaseText)) || g.releaseText : null],
    ['Grátis até', free && g.endDate ? fmtLong(g.endDate) : null],
  ].filter(([, v]) => v && !/NaN/.test(v));

  const kind = g.offerType === 'BUNDLE' ? 'Pacote' : g.offerType === 'ADD_ON' ? 'Complemento' : 'Jogo Base';

  view.innerHTML = `
    <a class="back" href="#/">← Voltar para jogos grátis</a>
    <h1 class="detail-title">${esc(g.title)}</h1>
    <div class="detail-meta">
      <span>${esc(g.providerName)}</span>
      ${free ? '<span>Grátis por tempo limitado</span>' : g.status === 'f2p' ? '<span>Free to Play</span>' : '<span>Em breve</span>'}
      ${g.owned === true ? '<span style="color:var(--ok)">● Na sua biblioteca</span>' : ''}
      ${g.owned === false ? '<span style="color:var(--warn)">● Fora da sua biblioteca</span>' : ''}
    </div>
    <div class="detail-tabs"><span class="active">Visão geral</span></div>
    <div class="detail">
      <section>
        <div class="hero">${img(images[0] || g.image, g.title, 'hero')}</div>
        ${thumbs}
        ${g.description ? `<p class="description">${esc(g.description)}</p>` : ''}
      </section>
      <aside class="side">
        <div class="side-logo">${safeUrl(g.logo)
          ? `<img src="${esc(safeUrl(g.logo))}" alt="${esc(g.title)}">`
          : `<div class="logo-text">${esc(g.title)}</div>`}</div>
        ${libraryCallout(g, provider)}
        <span class="pill">${esc(kind)}</span>
        ${priceBlock}
        ${buttons.join('')}
        <dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      </aside>
    </div>`;

  view.querySelectorAll('[data-thumb]').forEach((t) => t.addEventListener('click', () => {
    const hero = document.getElementById('hero');
    if (hero) hero.src = images[Number(t.dataset.thumb)];
    view.querySelectorAll('[data-thumb]').forEach((x) => x.classList.toggle('active', x === t));
  }));
}

// ---------------------------------------------------------------------------
// Tela: sites e resgates (validar acessos + liga/desliga por site)
// ---------------------------------------------------------------------------

const STATUS_TEXT = {
  logged_in: 'Conectado',
  logged_out: 'Desconectado (credenciais)',
  unknown: 'Não verificado',
};

function renderSites() {
  const ids = Object.keys(SITE_INFO);
  const rows = ids.map((id) => {
    const info = SITE_INFO[id];
    const p = state.providers[id] || {};
    const site = settings.sites[id] || { monitor: true, autoClaim: false };
    const session = p.session || 'unknown';
    const free = (p.games || []).filter((g) => g.status === 'free');
    const missing = free.filter((g) => g.owned === false && g.claimMode === 'auto').length;
    return `
      <div class="site">
        <div>
          <div class="site-name">${esc(info.name)} ${p.claimSupport === 'experimental' || id === 'amazon' ? '<span class="tag">Experimental</span>' : ''}</div>
          <div class="site-sub">${esc(info.desc)}</div>
          <div class="site-sub" style="margin-top:8px">
            <span class="status ${esc(session)}">${esc(STATUS_TEXT[session] || session)}</span>
            ${p.sessionCheckedAt || p.updatedAt ? ` · verificado ${esc(timeAgo(p.sessionCheckedAt || p.updatedAt))}` : ''}
            ${missing ? ` · ${missing} para resgatar` : ''}
          </div>
          ${p.sessionError && session === 'unknown' ? `<div class="site-sub">Detalhe: ${esc(p.sessionError)}</div>` : ''}
        </div>
        <div class="site-toggles">
          <label class="switch"><input type="checkbox" data-site="${id}" data-field="autoClaim" ${site.autoClaim ? 'checked' : ''}
            ${site.monitor === false ? 'disabled' : ''}> Resgate automático ${site.autoClaim ? 'ligado' : 'desligado'}</label>
          <label class="switch"><input type="checkbox" data-site="${id}" data-field="monitor" ${site.monitor !== false ? 'checked' : ''}> Monitorar este site</label>
        </div>
        <div class="site-actions">
          ${session === 'logged_out' ? `<button class="btn primary small" data-action="login" data-provider="${id}">Entrar na loja</button>` : ''}
          <button class="btn small" data-action="claimSite" data-provider="${id}" ${site.autoClaim ? '' : 'disabled title="Ligue o resgate automático deste site primeiro"'}>Resgatar agora</button>
        </div>
      </div>`;
  }).join('');

  view.innerHTML = `
    <p class="eyebrow">Suas contas</p>
    <h1>Sites e resgates</h1>
    <p class="lead">Antes de qualquer resgate, a extensão valida o acesso a <strong>todos</strong> os sites.
      Se um site falhar por credenciais, ela resgata nos outros e te avisa qual não deu certo.
      A verificação e os resgates acontecem uma vez por dia. Ligue ou desligue o resgate de cada site quando quiser: ao desligar, o resgate em andamento para no próximo jogo.</p>
    <div class="toolbar">
      <button class="btn primary" data-action="validate">Validar todos os acessos</button>
      <button class="btn" data-action="claimAll">Resgatar em todos os sites ligados</button>
      <button class="btn ghost" data-action="stop">Parar resgates</button>
    </div>
    ${rows}
    <div class="panel" style="margin-top:20px;max-width:1100px">
      <h2>Segurança</h2>
      <ul class="privacy-list">
        <li>A extensão não pede nem guarda senha. Ela usa as sessões que já existem neste Chrome.</li>
        <li>Ela só confirma pedidos com total <strong>zero</strong>. Se aparecer qualquer preço, ela cancela.</li>
        <li>Ela não tenta resolver CAPTCHA nem aceita termos sozinha. Nesses casos, ela avisa para você concluir.</li>
        <li>Os resgates acontecem em abas sem foco, que são fechadas ao final.</li>
      </ul>
    </div>`;
}

// ---------------------------------------------------------------------------
// Tela: histórico
// ---------------------------------------------------------------------------

async function renderHistory() {
  const { history = [] } = await chrome.storage.local.get('history');
  view.innerHTML = `
    <p class="eyebrow">Registro local</p>
    <h1>Histórico de resgates</h1>
    <p class="lead">Fica só neste navegador. Mostra os últimos 150 eventos.</p>
    ${history.length ? `<table class="history">
      <thead><tr><th>Quando</th><th>Site</th><th>Jogo</th><th>Resultado</th><th>Detalhe</th></tr></thead>
      <tbody>${history.map((h) => `<tr>
        <td>${esc(fmtLong(h.at))}</td>
        <td>${esc(h.providerName || h.provider)}</td>
        <td>${h.key ? `<a href="#/jogo/${encodeURIComponent(h.key)}">${esc(h.title)}</a>` : esc(h.title)}</td>
        <td><span class="res ${esc(h.result)}">${esc(RESULT_TEXT[h.result] || h.result)}</span></td>
        <td>${h.code ? `Código: <span class="code">${esc(h.code)}</span> ` : ''}${esc(h.message || '')}</td>
      </tr>`).join('')}</tbody></table>`
    : '<div class="empty">Nenhum resgate ainda.</div>'}`;
}

// ---------------------------------------------------------------------------
// Tela: configurações
// ---------------------------------------------------------------------------

function renderSettings() {
  const s = settings;
  view.innerHTML = `
    <p class="eyebrow">Preferências</p>
    <h1>Configurações</h1>
    <p class="lead">Tudo é salvo apenas neste navegador (chrome.storage.local). O liga/desliga de cada site fica em <a href="#/sites">Sites e resgates</a>.</p>
    <div class="panel">
      <div class="field">
        <label>Frequência<small>A extensão consulta as lojas (e resgata nos sites ligados) uma vez por dia. Use “Atualizar” se quiser ver antes.</small></label>
        <span>1x ao dia</span>
      </div>
      <div class="field">
        <label for="notifications">Notificações<small>Resgates feitos, falhas por credenciais e jogos novos fora da biblioteca.</small></label>
        <input type="checkbox" id="notifications" ${s.notifications ? 'checked' : ''}>
      </div>
      <div class="field">
        <label for="bgtab">Aba em segundo plano quando necessário<small>Se a Epic bloquear a consulta direta, abre a página da loja sem foco por alguns segundos e fecha em seguida.</small></label>
        <input type="checkbox" id="bgtab" ${s.allowBackgroundTab ? 'checked' : ''}>
      </div>
      <div class="field">
        <label for="country">País das lojas<small>Define preços e disponibilidade regional.</small></label>
        <select id="country">${[['BR', 'Brasil'], ['PT', 'Portugal'], ['US', 'Estados Unidos'], ['AR', 'Argentina'], ['MX', 'México'], ['GB', 'Reino Unido'], ['DE', 'Alemanha']]
          .map(([c, n]) => `<option value="${c}" ${s.country === c ? 'selected' : ''}>${n}</option>`).join('')}</select>
      </div>
    </div>
    <div class="panel">
      <h2>Seus dados</h2>
      <p>A extensão guarda só a última lista de jogos, o status de biblioteca, o histórico de resgates e estas preferências.</p>
      <button class="btn danger" data-action="wipe">Apagar todos os dados da extensão</button>
    </div>`;

  const save = async (patch) => { settings = await send('saveSettings', { patch }); toast('Configuração salva'); };
  view.querySelector('#notifications').addEventListener('change', (e) => save({ notifications: e.target.checked }));
  view.querySelector('#bgtab').addEventListener('change', (e) => save({ allowBackgroundTab: e.target.checked }));
  view.querySelector('#country').addEventListener('change', async (e) => {
    await save({ country: e.target.value, locale: e.target.value === 'PT' ? 'pt-PT' : 'pt-BR' });
    doRun('refresh', 'Atualizando…');
  });
}

// ---------------------------------------------------------------------------
// Roteamento e ações
// ---------------------------------------------------------------------------

function currentRoute() {
  const hash = location.hash || '#/';
  if (hash.startsWith('#/jogo/')) return 'detail';
  return { '#/sites': 'sites', '#/acessos': 'sites', '#/historico': 'history', '#/config': 'settings' }[hash] || 'list';
}

function route() {
  const name = currentRoute();
  document.querySelectorAll('.tabs a').forEach((a) =>
    a.classList.toggle('active', a.dataset.route === name || (name === 'detail' && a.dataset.route === 'list')));
  renderBanner();
  const latest = Math.max(0, ...Object.values(state.providers).map((p) => p.updatedAt || 0));
  updatedEl.textContent = latest ? `Atualizado ${timeAgo(latest)}` : '';
  if (name === 'detail') renderDetail(decodeURIComponent(location.hash.slice('#/jogo/'.length)));
  else if (name === 'sites') renderSites();
  else if (name === 'history') renderHistory();
  else if (name === 'settings') renderSettings();
  else renderList();
}

function toast(text, ms = 3200) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

function setBusy(busy) {
  loading = busy;
  refreshBtn.disabled = busy;
  refreshBtn.lastChild.textContent = busy ? ' Trabalhando…' : ' Atualizar';
  document.querySelectorAll('[data-action="validate"],[data-action="refresh"],[data-action="claimAll"],[data-action="claimSite"],[data-action="claim"]')
    .forEach((b) => { if (busy) b.disabled = true; });
}

async function reload() {
  state = await loadState();
  settings = await send('getSettings');
  route();
}

/** Executa uma ação longa no service worker e mostra o resumo. */
async function doRun(type, label, extra = {}) {
  setBusy(true);
  toast(label, 2000);
  let res;
  try {
    res = await send(type, extra);
  } finally {
    setBusy(false);
  }
  await reload();
  if (res?.error) return toast(`Erro: ${res.error}`, 5000);
  if (type === 'validate' && Array.isArray(res)) {
    const bad = res.filter((a) => a.session !== 'logged_in');
    toast(bad.length ? `Sem acesso: ${bad.map((b) => b.name).join(', ')}` : 'Todos os acessos confirmados ✓', 5000);
  }
  if ((type === 'claimAll' || type === 'claimSite') && res?.history) {
    const ok = res.history.filter((h) => h.result === 'claimed').length;
    const fail = res.history.filter((h) => !['claimed', 'already_owned'].includes(h.result));
    toast(res.history.length
      ? `${ok} resgatado(s)${fail.length ? ` · ${fail.length} com problema — veja o Histórico` : ''}`
      : 'Nada para resgatar agora', 6000);
  }
  if (type === 'claimGame' && res?.result) toast(`${res.title}: ${RESULT_TEXT[res.result] || res.result}${res.message ? ` — ${res.message}` : ''}`, 7000);
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  e.preventDefault();
  const { action } = el.dataset;
  if (action === 'refresh') doRun('refresh', 'Atualizando…');
  if (action === 'validate') doRun('validate', 'Validando acessos…');
  if (action === 'claimAll') doRun('claimAll', 'Validando acessos e resgatando…');
  if (action === 'claimSite') doRun('claimSite', `Resgatando em ${SITE_INFO[el.dataset.provider]?.name}…`, { provider: el.dataset.provider });
  if (action === 'claim') doRun('claimGame', 'Resgatando… (uma aba da loja abre em segundo plano)', { key: el.dataset.key });
  if (action === 'stop') { await send('stop'); toast('Os resgates vão parar no próximo jogo'); }
  if (action === 'open') send('openStore', { provider: el.dataset.provider, url: el.dataset.url });
  if (action === 'login') {
    const p = state.providers[el.dataset.provider];
    send('openStore', { provider: el.dataset.provider, url: p?.loginUrl });
  }
  if (action === 'wipe') {
    await send('wipe');
    toast('Todos os dados foram apagados');
    reload();
  }
});

document.addEventListener('change', async (e) => {
  const input = e.target.closest('input[data-site]');
  if (!input) return;
  const { site, field } = input.dataset;
  settings = await send('setSite', { provider: site, patch: { [field]: input.checked } });
  const name = SITE_INFO[site]?.name;
  if (field === 'autoClaim') toast(input.checked ? `Resgate ligado na ${name}: acontece na verificação diária (ou clique em Resgatar agora)` : `Resgate desligado na ${name}: para no próximo jogo`, 5000);
  route();
});

refreshBtn.addEventListener('click', () => doRun('refresh', 'Atualizando…'));
window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || loading) return;
  if (changes.state) state = changes.state.newValue || { providers: {} };
  if (changes.settings) settings = { ...settings, ...changes.settings.newValue };
  if ((changes.state || changes.history) && !['settings'].includes(currentRoute())) route();
});

document.getElementById('version').textContent = ` · v${chrome.runtime.getManifest().version}`;

(async function init() {
  await reload();
  startTicker();
  const latest = Math.max(0, ...Object.values(state.providers).map((p) => p.updatedAt || 0));
  if (Date.now() - latest > 24 * 60 * 60 * 1000 && !(await send('isRunning'))) doRun('refresh', 'Buscando jogos grátis…');
})();
