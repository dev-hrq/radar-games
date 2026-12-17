// Execução de scripts dentro de abas das lojas.
//
// Usado para (a) ler páginas que não têm API pública e (b) fazer o resgate
// clicando nos mesmos botões que você clicaria. As abas são abertas em
// segundo plano (sem foco) e fechadas ao final.

export function waitForTabComplete(tabId, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('A página da loja demorou demais para carregar'));
    }, timeoutMs);
    function listener(id, info) {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then((t) => {
      if (t.status === 'complete') listener(tabId, { status: 'complete' });
    }).catch(() => {});
  });
}

/**
 * Abre `url` numa aba sem foco, roda `func(...args)` nela e fecha a aba.
 * `world: 'MAIN'` dá acesso às funções da própria página (necessário para
 * alguns botões); o padrão é o mundo isolado.
 */
export async function runInNewTab(url, func, args = [], { world = 'ISOLATED', settleMs = 1500 } = {}) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await waitForTabComplete(tab.id);
    await new Promise((r) => setTimeout(r, settleMs));
    try {
      const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world, func, args });
      return injection?.result ?? { result: 'unverified' };
    } catch (err) {
      // A página navegou (ex.: formulário enviado) antes do script terminar.
      // Quem chamou deve conferir a biblioteca para saber se deu certo.
      return { result: 'unverified', message: err.message };
    }
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}
