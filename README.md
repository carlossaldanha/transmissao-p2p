# Transmissão P2P

Compartilhamento de tela direto entre computadores — **sem servidor**, **sem abrir portas**, **sem código**.

- Site / download: https://carlossaldanha.github.io/transmissao-p2p/
- Download direto: https://github.com/carlossaldanha/transmissao-p2p/releases/latest

O app é um Electron portátil para Windows x64: baixe o ZIP da release, extraia e rode `Transmissao P2P.exe`.

Sinalização por relays públicos (Trystero/Nostr); a mídia vai P2P via WebRTC (DTLS).

## Codigo

- **Aplicativo desktop** (esta pasta, `app/`): Electron + Trystero, sem servidor.
  O `.zip` de cada release ja traz uma copia exata do que esta aqui.
- **Versao web** (navegador, com servidor so de sinalizacao): nao publicada neste
  repositorio.
