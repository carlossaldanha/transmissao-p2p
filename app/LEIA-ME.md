# Fonte do z3r0 P2P Share

Codigo do aplicativo desktop (Electron). O pacote `.zip` de cada release ja vem
com uma copia exata disto dentro de `resources/app/` — esta pasta existe para o
codigo ficar no git, com historico e diff.

## Arquivos

| Arquivo | O que e' |
|---|---|
| `main.js` | processo principal: janela, IPC, envio/recepcao de arquivos, gravacao, auto-update |
| `preload.js` | ponte `window.ssp` (metricas, arquivos, fontes, update) |
| `renderer/index.html` | o app inteiro: HTML + CSS + JS num arquivo |
| `renderer/trystero.bundle.js` | Trystero 0.27 (P2P, sinalizacao por Nostr) — sem servidor |
| `build/` | icone (.ico/.png) e o script que o gera |

## Rodar sem empacotar

O app precisa do runtime do Electron. O jeito pratico aqui foi empacotar uma vez
e editar por cima:

1. baixe o zip de uma release e descompacte
2. copie estes arquivos para `resources/app/` (sobrescrevendo)
3. abra o executavel

## Empacotar

O `.exe` nao e' gerado por bundler: e' o binario do Electron renomeado, com
icone e metadados ajustados (`rcedit`), e estes arquivos em `resources/app/`.

## Sala

O `APP_ID` dentro de `renderer/index.html` define o namespace de sinalizacao.
Dois apps com `APP_ID` diferente nunca se encontram, mesmo com o mesmo codigo de
sala — e' assim que o fork ZeroSquad fica isolado.
