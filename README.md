# 🎮 Radar de Jogos Grátis

Extensão para Google Chrome que encontra jogos grátis na **Epic Games Store**, **GOG**, **Amazon Luna (Prime)** e **Steam**. Ela mostra quais desses jogos ainda **não estão na sua biblioteca** e pode **resgatá-los automaticamente** nos sites que você ligar.

> **Privacidade em primeiro lugar:** a extensão não tem servidor, não pede senha, não lê cookies e não envia nada para terceiros. Ela conversa só com os sites das lojas, direto do seu Chrome, usando as sessões que você já tem. Tudo o que ela guarda fica em `chrome.storage.local`, no seu computador.

![Tela de jogos grátis](docs/tela-jogos-gratis.png)

---

## Sumário

- [O que ela faz](#o-que-ela-faz)
- [Telas](#telas)
- [Instalação (modo desenvolvedor)](#instalação-modo-desenvolvedor)
- [Como usar](#como-usar)
- [Como funciona a validação de acessos](#como-funciona-a-validação-de-acessos)
- [Como funciona o resgate automático](#como-funciona-o-resgate-automático)
- [Lojas suportadas](#lojas-suportadas)
- [Segurança e privacidade](#segurança-e-privacidade)
- [Permissões pedidas e por quê](#permissões-pedidas-e-por-quê)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Como adicionar uma nova loja](#como-adicionar-uma-nova-loja)
- [Solução de problemas](#solução-de-problemas)
- [Limitações conhecidas](#limitações-conhecidas)
- [Aviso legal](#aviso-legal)

---

## O que ela faz

| Recurso | Detalhe |
|---|---|
| 🔎 **Varre as lojas** | Consulta **uma vez por dia** os jogos grátis atuais e os próximos, incluindo os "jogos misteriosos" da Epic, com contagem regressiva. |
| ✅ **Valida seus acessos** | Antes de qualquer resgate, testa se você está conectado em **cada** loja neste Chrome. |
| 📚 **Confere sua biblioteca** | Marca cada jogo como **Na biblioteca** (verde) ou **Não está na biblioteca** (laranja). |
| 🤖 **Resgate automático por site** | Liga e desliga por loja. Ao desligar, o resgate em andamento para no próximo jogo. |
| 🔔 **Notificações** | Avisa sobre jogos resgatados, jogos novos fora da biblioteca e falhas, por exemplo: *"Não deu certo na GOG — motivo: credenciais"*. |
| 🧾 **Histórico local** | Registra os últimos 150 resgates, com resultado e, na Amazon, o código recebido. |
| 🔢 **Contador no ícone** | Mostra quantos jogos grátis ainda faltam na sua biblioteca. Mostra `!` se alguma loja estiver sem acesso. |

## Telas

| Jogos grátis | Jogo fora da biblioteca |
|---|---|
| ![Lista](docs/tela-jogos-gratis.png) | ![Detalhe](docs/tela-jogo-fora-da-biblioteca.png) |

| Sites e resgates | Popup |
|---|---|
| ![Sites](docs/tela-sites-e-resgates.png) | ![Popup](docs/popup.png) |

> As capturas usam artes e nomes fictícios. Na extensão aparecem as capas reais vindas das lojas.

- **Jogos grátis (Descobrir):** vitrine no estilo da página de jogos grátis da Epic, com faixa **GRÁTIS**, **EM BREVE** ou **JOGO MISTERIOSO**, data de término e selo de biblioteca. É agrupada por loja.
- **Jogo fora da biblioteca:** página de detalhe no estilo de página de produto, com destaque laranja *"Este jogo ainda não está na sua biblioteca"*. Mostra preço original riscado, `-100%`, data de término, desenvolvedora, editora e os botões **Resgatar agora**, **Abrir na loja** e **Já resgatei — verificar de novo**.
- **Sites e resgates:** estado de cada loja (Conectado / Desconectado / Não verificado), com os interruptores **Resgate automático** e **Monitorar este site** e os botões **Validar todos os acessos**, **Resgatar em todos os sites ligados** e **Parar resgates**.
- **Histórico:** tudo o que foi tentado, com o resultado.
- **Configurações:** notificações, país da loja e botão para apagar todos os dados.

## Instalação (modo desenvolvedor)

A extensão não está na Chrome Web Store. Para instalar:

1. Baixe este repositório: **Code → Download ZIP**. Descompacte numa pasta que você não vá apagar.
   Ou clone: `git clone https://github.com/dev-hrq/radar-games.git`
2. Abra `chrome://extensions` no Chrome.
3. Ative o **Modo do desenvolvedor**, no canto superior direito.
4. Clique em **Carregar sem compactação** e selecione a pasta do projeto, a que contém o `manifest.json`.
5. Fixe o ícone 🧭 na barra do Chrome (ícone de quebra-cabeça → alfinete).

Requer Chrome 116 ou mais recente. Também funciona em Edge, Brave e Opera, que usam o mesmo motor.

A versão instalada aparece no rodapé do painel e no popup. As mudanças de cada versão estão no [CHANGELOG](CHANGELOG.md).

Para **atualizar**, baixe a nova versão por cima da pasta e clique em ↻ no card da extensão em `chrome://extensions`.

## Como usar

1. **Entre nas lojas neste Chrome**, normalmente: [Epic](https://store.epicgames.com), [GOG](https://www.gog.com), [Amazon Luna](https://luna.amazon.com/claims/home) e [Steam](https://store.steampowered.com). A extensão nunca pede sua senha.
2. Abra o painel (ícone → **Abrir painel**) e vá em **Sites e resgates**.
3. Clique em **Validar todos os acessos**. Cada loja deve aparecer como **Conectado**.
4. Ligue o **Resgate automático** nas lojas que quiser. O resgate acontece na verificação diária. Para não esperar, clique em **Resgatar agora**.
5. Para resgatar um jogo específico, abra-o em **Descobrir** e clique em **Resgatar agora**.

O resgate automático vem **desligado** em todas as lojas. Você decide site por site.

## Como funciona a validação de acessos

Antes de cada ciclo de resgate, a extensão valida **todas** as lojas monitoradas:

| Loja | Como sabe se você está conectado |
|---|---|
| Epic | Lê o marcador `isloggedin` do menu da loja (`<egs-navigation isloggedin="true">`). |
| GOG | Lê `https://www.gog.com/userData.json` → `isLoggedIn`. |
| Amazon Luna | Abre `luna.amazon.com/claims/home` numa aba sem foco e verifica se houve redirecionamento para o login. |
| Steam | Lê o atributo `data-userinfo` → `logged_in` da página inicial da loja. |

**Se uma loja falhar**, os resgates continuam nas outras. Ao final, você recebe uma notificação como:

> **Não deu certo na Amazon Luna**
> Motivo: credenciais — você não está conectado na Amazon Luna neste Chrome. Os outros sites foram resgatados normalmente.

O painel também mostra uma faixa com o botão **Entrar na loja**. Para não incomodar, a notificação de credencial se repete no máximo a cada 12 h por loja.

## Como funciona o resgate automático

```
Alarme (1x ao dia) ──────┐
Abrir o Chrome* ─────────┼─► 1. Valida TODOS os acessos
"Resgatar agora" ────────┘   2. Lista jogos grátis + confere a biblioteca
                              3. Para cada loja com resgate LIGADO e acesso OK:
                                   para cada jogo grátis fora da biblioteca:
                                     • o interruptor ainda está ligado? senão, PARA
                                     • abre a página do jogo numa aba sem foco
                                     • clica nos mesmos botões que você clicaria
                                     • fecha a aba
                              4. Confere a biblioteca de novo para CONFIRMAR
                              5. Notifica: resgatados, falhas e lojas sem acesso
```

\* Ao abrir o Chrome, a extensão só verifica se a verificação do dia ainda não aconteceu. Assim, as lojas são consultadas **no máximo uma vez a cada 24 h** automaticamente. Atualizações manuais (**Atualizar**, **Resgatar agora**) não contam para esse limite.

**Regras de segurança do resgate**

- **Só aceita pedidos de valor zero.** Na Epic, ela lê o **total** do checkout antes de clicar em *Fazer pedido*. Se não for zero, ou se não conseguir ler o total, ela não confirma nada.
- **Não resolve CAPTCHA.** Se a loja pedir CAPTCHA, o resgate daquele jogo fica como *"A loja pediu CAPTCHA"* e você recebe uma notificação para concluir manualmente.
- **Não aceita termos sozinha.** Se aparecer um contrato (EULA), vinculação de conta ou verificação de idade, ela para e avisa.
- **Confirma pelo resultado.** Um resgate só aparece como *Resgatado* quando a loja confirma ou quando a biblioteca mostra o jogo.

Resultados possíveis no histórico: `Resgatado`, `Já estava na biblioteca`, `Sem acesso (credenciais)`, `A loja pediu CAPTCHA`, `Concluir manualmente`, `Não estava grátis — nada foi feito`, `Não confirmado`, `Interrompido (resgate desligado)`, `Erro`.

## Lojas suportadas

### Epic Games Store — estável
- **Lista:** API pública `freeGamesPromotions` (jogos atuais, próximos e misteriosos).
- **Detalhes:** GraphQL da loja (`StorePageMapping` e `catalogOffer`): desenvolvedora, editora, lançamento, preço original e logo.
- **Biblioteca:** abre a página do jogo numa aba sem foco e lê o botão que a loja mostra para você: **Obter** = fora da biblioteca; **Na biblioteca** = já é seu. A API `Launcher.entitledOfferItems` não aceita mais o login do navegador (responde 401 mesmo logado). Ela só é usada se voltar a responder.
- **Resgate:** página do jogo → **Obter** → checkout (confere total zero) → **Fazer pedido**. A Epic costuma pedir CAPTCHA no checkout. Nesse caso o resgate é concluído por você.

### GOG — estável para brindes
- **Lista:** brinde (*giveaway*) da página inicial + catálogo com 100% de desconto (`catalog.gog.com`).
- **Biblioteca:** `gog.com/user/data/games`.
- **Resgate:** o **brinde** é resgatado automaticamente. Jogos com 100% de desconto passam pelo carrinho da GOG, então a extensão abre a página para você concluir.

### Amazon Luna (Prime) — experimental
- **Lista e biblioteca:** lê os cartões **Resgatar jogo** de `luna.amazon.com/claims/home` numa aba sem foco.
- **Resgate:** clica em **Resgatar jogo** e, se houver, no botão de confirmação do próprio jogo. Se a Amazon pedir para **vincular a conta** da loja (Epic, GOG etc.), ela avisa para você fazer isso uma vez. Códigos recebidos ficam no **Histórico**.
- Requer assinatura Prime. A Amazon muda o layout com frequência, então espere ajustes.

### Steam — estável
- **Grátis para sempre:** promoções com 100% de desconto e botão **Adicionar à conta**. São resgatadas automaticamente.
- **Free to Play:** os mais populares da [página Free to Play](https://store.steampowered.com/genre/Free%20to%20Play/) aparecem só para consulta. São sempre gratuitos e não há o que resgatar.
- **Biblioteca:** `dynamicstore/userdata` (`rgOwnedApps`).

## Segurança e privacidade

- ❌ **Sem servidor próprio, sem analytics, sem telemetria.**
- ❌ **Não lê, copia ou guarda** cookies, tokens ou senhas. Ela nem pede a permissão `cookies`. Quem anexa a sua sessão às requisições é o próprio Chrome.
- ✅ Guarda **apenas**, em `chrome.storage.local`: a última lista de jogos, o status de biblioteca, o histórico de resgates e as suas preferências. Nada vai para o `chrome.storage.sync`.
- ✅ Botão **Apagar todos os dados da extensão** em Configurações.
- ✅ CSP rígida: só executa os scripts do próprio pacote. Nada é carregado de CDN, nem fontes.
- ✅ As telas só abrem endereços do mesmo domínio da loja (validação no service worker).
- ✅ Código aberto e sem build: o que está no repositório é o que roda. Você pode auditar cada arquivo.

## Permissões pedidas e por quê

| Permissão | Para quê |
|---|---|
| `storage` | Guardar lista, histórico e preferências **localmente**. |
| `alarms` | Agendar a verificação diária. |
| `notifications` | Avisar sobre resgates e falhas. |
| `scripting` | Clicar nos botões de resgate e ler páginas sem API, dentro de abas das lojas. |
| `store.epicgames.com`, `store-site-backend-static-ipv4.ak.epicgames.com` | Lista, detalhes, biblioteca e resgate da Epic. |
| `www.gog.com`, `catalog.gog.com` | Lista, biblioteca e brinde da GOG. |
| `luna.amazon.com` | Página de resgates da Amazon. |
| `store.steampowered.com` | Lista, biblioteca e "Adicionar à conta" da Steam. |

A extensão não tem acesso a nenhum outro site.

## Estrutura do projeto

```
radar-jogos-gratis/
├── manifest.json            # Manifest V3
├── icons/                   # Ícones 16/32/48/128
├── _locales/pt_BR/          # Nome localizado
├── docs/                    # Capturas de tela do README
└── src/
    ├── background.js        # Service worker: ciclo validar → listar → resgatar → confirmar → notificar
    ├── lib/
    │   ├── storage.js       # chrome.storage.local (configurações, estado, histórico)
    │   ├── transport.js     # fetch direto com fallback "via aba" (Epic)
    │   └── tabs.js          # abre aba sem foco, injeta script, fecha
    ├── providers/
    │   ├── index.js         # registro e interface dos provedores
    │   ├── epic.js
    │   ├── gog.js
    │   ├── amazon.js
    │   └── steam.js
    ├── ui/                  # Painel (Descobrir, detalhe, Sites, Histórico, Configurações)
    │   ├── app.html / app.css / app.js
    │   └── shared.js        # formatação de datas, contagem regressiva, selos
    └── popup/               # Popup do ícone
```

Não há dependências nem etapa de build. É JavaScript puro com módulos ES.

## Como adicionar uma nova loja

1. Crie `src/providers/minha-loja.js` exportando um objeto com:

   ```js
   {
     id: 'minhaloja', name: 'Minha Loja', claimSupport: 'auto' | 'experimental',
     storeUrl, loginUrl,
     async listFreeGames(settings) { /* → Game[] */ },
     async checkSession(settings)  { /* → { session: 'logged_in' | 'logged_out' | 'unknown' } */ },
     async checkOwnership(games)   { /* preenche game.owned → { session } */ },
     async claim(game)             { /* → { result: 'claimed' | 'captcha' | 'manual' | ... } */ },
   }
   ```

2. Registre-o em `src/providers/index.js`.
3. Adicione o domínio em `host_permissions` no `manifest.json`.
4. Adicione nome e descrição em `SITE_INFO` (`src/ui/app.js`) e em `NAMES` (`src/popup/popup.js`), e o padrão em `DEFAULT_SETTINGS.sites` (`src/lib/storage.js`).

Campos principais de um `Game`: `key`, `provider`, `providerName`, `title`, `status` (`free` | `upcoming` | `f2p`), `claimMode` (`auto` | `manual` | `none`), `url`, `image`, `startDate`, `endDate`, `owned` (`true` | `false` | `null`).

## Solução de problemas

| Sintoma | O que fazer |
|---|---|
| Loja aparece **Desconectado (credenciais)** | Entre na loja **neste** Chrome e no **mesmo perfil** onde a extensão está instalada (cada perfil tem logins próprios), e clique em **Validar todos os acessos**. Antes de concluir "desconectado", a extensão confirma o login dentro de uma aba da própria loja. Por isso, bloquear cookies de terceiros não atrapalha. |
| Epic: *"A loja pediu CAPTCHA"* | Normal na Epic. Abra o jogo pelo botão **Abrir na Epic Games Store** e conclua manualmente. |
| Amazon: *"vincular a conta"* | Faça a vinculação uma vez no site da Amazon. Os próximos resgates daquela plataforma passam a funcionar. |
| Aparecem abas abrindo e fechando | São os resgates e a leitura da Amazon, sempre em abas sem foco. Desligue **Monitorar** no site para evitar. |
| Nada atualiza | `chrome://extensions` → **Radar de Jogos Grátis** → **service worker** → aba *Console*, para ver os erros (prefixo `[radar]`). |
| Quero começar do zero | **Configurações → Apagar todos os dados da extensão**. |

## Limitações conhecidas

- As lojas podem mudar páginas e APIs a qualquer momento. Os resgates por clique (Epic, Amazon, brinde da GOG) são os mais sensíveis a isso. Quando algo falha, a extensão registra o motivo em vez de insistir.
- O resgate automático na Epic **frequentemente** esbarra em CAPTCHA. Por decisão de projeto, a extensão não tenta contorná-lo.
- A verificação diária só roda com o Chrome aberto. Se o Chrome estiver fechado na hora, ela acontece quando você abrir o navegador.
- Os seletores de resgate não puderam ser testados com contas reais em todas as lojas durante o desenvolvimento. Relatos de problemas (issues) são bem-vindos.

## Aviso legal

Projeto independente, **sem vínculo** com Epic Games, GOG/CD PROJEKT, Amazon ou Valve. As marcas citadas pertencem aos seus donos. Use por sua conta e respeite os termos de uso de cada loja. Algumas lojas podem não permitir automação. A extensão age apenas na **sua** conta, com a **sua** sessão, e faz o mesmo que você faria clicando.

Licença: [MIT](LICENSE).
