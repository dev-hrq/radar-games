# Changelog

Todas as mudanças da extensão. A versão fica em `manifest.json` e sobe a cada atualização do código.

## 1.1.0 — 2026-12-17
- **Epic:** o login agora é detectado pelo marcador `isloggedin` da loja. A biblioteca é lida pelo botão da página do jogo ("Obter" / "Na biblioteca"), porque a API de entitlements da Epic passou a responder 401 mesmo com você logado.
- **GOG e Steam:** antes de mostrar "sem acesso", a extensão confirma o login dentro de uma aba da própria loja. Isso corrige o falso "desconectado" quando o Chrome bloqueia cookies de terceiros.
- Verificação automática **1x ao dia** (antes era configurável). Abrir o Chrome só dispara a verificação se a do dia ainda não aconteceu.
- O aviso de "sem acesso" agora lembra de conferir o perfil do Chrome.
- A versão aparece no rodapé do painel e no popup.

## 1.0.0 — 2026-12-17
- Primeira versão: Epic Games Store, GOG, Amazon Luna (experimental) e Steam.
- Tela de jogos grátis, tela de jogo fora da biblioteca, sites e resgates (liga/desliga por site), histórico e configurações.
- Validação de todos os acessos antes dos resgates, com notificação por site que falhar.
