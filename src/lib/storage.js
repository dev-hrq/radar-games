// Armazenamento 100% local (chrome.storage.local).
// Nada aqui é sincronizado com a sua conta Google nem enviado a servidores.

export const DEFAULT_SETTINGS = {
  locale: 'pt-BR',
  country: 'BR',
  intervalHours: 24, // fixo: uma verificação por dia
  notifications: true,
  allowBackgroundTab: true,
  // Por site: monitor = consultar a loja; autoClaim = resgatar sozinho.
  // O resgate começa DESLIGADO: você liga site por site.
  sites: {
    epic: { monitor: true, autoClaim: false },
    gog: { monitor: true, autoClaim: false },
    amazon: { monitor: true, autoClaim: false },
    steam: { monitor: true, autoClaim: false },
  },
};

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  const merged = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  merged.sites = { ...DEFAULT_SETTINGS.sites };
  for (const [id, v] of Object.entries(settings?.sites || {})) {
    merged.sites[id] = { ...(DEFAULT_SETTINGS.sites[id] || {}), ...v };
  }
  return merged;
}

export async function setSite(id, patch) {
  const s = await getSettings();
  s.sites[id] = { ...(s.sites[id] || { monitor: true, autoClaim: false }), ...patch };
  await chrome.storage.local.set({ settings: s });
  return s;
}

export async function saveSettings(patch) {
  const next = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}

export async function getState() {
  const { state } = await chrome.storage.local.get('state');
  return state || { providers: {} };
}

export async function saveProviderState(id, providerState) {
  const state = await getState();
  state.providers[id] = providerState;
  await chrome.storage.local.set({ state });
  return state;
}

export async function getNotified() {
  const { notified } = await chrome.storage.local.get('notified');
  return new Set(notified || []);
}

export async function saveNotified(set) {
  // Mantém só os 200 mais recentes
  await chrome.storage.local.set({ notified: [...set].slice(-200) });
}

export async function getHistory() {
  const { history } = await chrome.storage.local.get('history');
  return history || [];
}

export async function addHistory(entries) {
  if (!entries.length) return;
  const history = [...entries, ...(await getHistory())].slice(0, 150);
  await chrome.storage.local.set({ history });
}

/** Apaga absolutamente tudo que a extensão guardou. */
export async function wipeAll() {
  await chrome.storage.local.clear();
}
