const { app, BrowserWindow, session, desktopCapturer, protocol, net, Menu, ipcMain, shell, clipboard, dialog, webUtils } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, spawnSync } = require('child_process');
const { pathToFileURL } = require('url');

const REPO = 'carlossaldanha/transmissao-p2p';
// Sala alternativa (testes/dev). Em uso normal fica vazio e vale o codigo
// salvo em disco (gerado no primeiro uso).
const ROOM_OVERRIDE = process.env.SSP2P_ROOM || '';

// ---- codigo da sala: gerado no primeiro uso e salvo em disco ----
const CONFIG_FILE = () => path.join(app.getPath('userData'), 'config.json');
function loadConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE(), 'utf8')) || {}; } catch (e) { return {}; }
}
function saveConfig(c) {
  try {
    fs.mkdirSync(path.dirname(CONFIG_FILE()), { recursive: true });
    fs.writeFileSync(CONFIG_FILE(), JSON.stringify(c, null, 2));
  } catch (e) {}
}
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';   // sem i/l/o/0/1 (evita confusao)
function newRoomCode() {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return 'sala-' + s;
}
function cleanRoom(v) {
  return String(v || '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-_]/g, '').slice(0, 40);
}
let CONFIG = {};
let ROOM_ID = '';

// Log do atualizador em %TEMP%\ssp-update.log (para diagnostico quando falha).
function updLog(msg) {
  try { fs.appendFileSync(path.join(app.getPath('temp'), 'ssp-update.log'), '[' + new Date().toISOString() + '] ' + msg + '\r\n'); } catch (e) {}
}

// Compara versoes "x.y.z" (aceita prefixo "v").
function cmpVer(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

// Baixa um arquivo com progresso (0..100).
function downloadTo(url, file, onPct) {
  return new Promise((resolve, reject) => {
    let req;
    try { req = net.request({ url, redirect: 'follow' }); } catch (e) { return reject(e); }
    req.on('response', (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error('HTTP ' + res.statusCode));
      const total = parseInt(res.headers['content-length'], 10) || 0;
      let got = 0;
      const ws = fs.createWriteStream(file);
      ws.on('error', reject);
      res.on('data', (chunk) => {
        got += chunk.length;
        ws.write(chunk);
        if (total && onPct) onPct(Math.min(100, Math.round(got * 100 / total)));
      });
      res.on('end', () => ws.end(() => resolve(file)));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

// Procura o executavel principal dentro da pasta extraida.
function findExe(dir, depth = 0) {
  if (depth > 3) return null;
  let items;
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
  for (const it of items) {
    if (it.isFile() && /^(z3r0|transmissao|z3r0 p2p).*\.exe$/i.test(it.name)) return path.join(dir, it.name);
  }
  for (const it of items) {
    if (it.isDirectory()) {
      const r = findExe(path.join(dir, it.name), depth + 1);
      if (r) return r;
    }
  }
  return null;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

// Scheme "app://" privilegiado: torna a pagina um contexto SEGURO, que e' o
// que o navegador (Chromium embutido) exige para getDisplayMedia. Sem isso a
// captura de tela nao funciona a partir de file://.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
]);

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 740,
    minWidth: 720, minHeight: 520,
    backgroundColor: '#08090B',
    autoHideMenuBar: true,
    title: 'z3r0 P2P Share',
    icon: path.join(__dirname, 'build', 'icone.ico'),
    webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false,
          preload: path.join(__dirname, 'preload.js'),
          backgroundThrottling: false
        }
  });
  Menu.setApplicationMenu(null);
  win.loadURL('app://local/index.html?room=' + encodeURIComponent(ROOM_ID));
}

app.whenReady().then(() => {
  // codigo da sala: env (testes) > salvo em disco > gerado agora
  CONFIG = loadConfig();
  ROOM_ID = cleanRoom(ROOM_OVERRIDE) || cleanRoom(CONFIG.room) || '';
  if (!ROOM_ID) {
    ROOM_ID = newRoomCode();
    CONFIG.room = ROOM_ID;
    saveConfig(CONFIG);
  }

  ipcMain.handle('get-room', () => ROOM_ID);
  ipcMain.handle('set-room', (_e, code) => {
    const c = cleanRoom(code);
    if (!c) return { ok: false, error: 'código vazio' };
    CONFIG = loadConfig();
    CONFIG.room = c;
    saveConfig(CONFIG);
    ROOM_ID = c;
    if (win) win.loadURL('app://local/index.html?room=' + encodeURIComponent(c));
    return { ok: true, room: c };
  });
  ipcMain.handle('copy-text', (_e, t) => {
    try { clipboard.writeText(String(t || '')); return true; } catch (e) { return false; }
  });

  // Limpa restos de atualizacoes: pastas temporarias, copias antigas e ZIPs.
  try {
    if (app.isPackaged) {
      const meuDir = path.resolve(path.dirname(process.execPath));
      const pai = path.dirname(meuDir);

      // pastas deixadas pelo atualizador (temporarias e do modelo antigo)
      for (const nome of fs.readdirSync(pai)) {
        if (!/^(\.ssp_upd_\d+|Transmissao_P2P_App_novo_\d+)$/.test(nome)) continue;
        const full = path.resolve(path.join(pai, nome));
        if (full === meuDir) continue;
        try { fs.rmSync(full, { recursive: true, force: true }); updLog('resto removido: ' + full); } catch (e) {}
      }

      // se estamos rodando de uma pasta _novo_ (updater antigo), apaga a versao antiga ao lado
      if (/_novo_\d+$/.test(path.basename(meuDir))) {
        const antigo = path.resolve(path.join(pai, 'Transmissao_P2P_App'));
        if (antigo !== meuDir && fs.existsSync(path.join(antigo, 'Transmissao P2P.exe'))) {
          try { fs.rmSync(antigo, { recursive: true, force: true }); updLog('versao antiga removida: ' + antigo); } catch (e) {}
        }
      }

      // ZIPs de atualizacao baixados em execucoes anteriores
      try {
        const tmpDir = app.getPath('temp');
        for (const f of fs.readdirSync(tmpDir)) {
          if (/^ssp-update-\d+\.zip$/.test(f)) {
            try { fs.unlinkSync(path.join(tmpDir, f)); } catch (e) {}
          }
        }
      } catch (e) {}
    }
  } catch (e) {}
  // Serve o renderer via app:// com Content-Type correto (modulos ESM exigem
  // text/javascript, senao o import do bundle falha).
  protocol.handle('app', async (req) => {
    const url = new URL(req.url);
    let p = decodeURIComponent(url.pathname);
    if (p === '/' || p === '') p = '/index.html';
    const file = path.join(__dirname, 'renderer', p);
    if (!file.startsWith(path.join(__dirname, 'renderer'))) {
      return new Response('forbidden', { status: 403 });
    }
    try {
      const body = await fs.promises.readFile(file);
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      return new Response(body, { status: 200, headers: { 'content-type': type } });
    } catch (e) {
      return new Response('not found', { status: 404 });
    }
  });

  // Captura de tela: o renderer escolhe a FONTE (tela inteira ou uma janela
    // especifica) pelo nosso seletor; aqui apenas entregamos a fonte escolhida.
    // Sem seletor escolhido, cai na primeira tela (util para testes).
  let pendingSourceId = null;
  ipcMain.handle('list-sources', async (_e, types) => {
    const t = (Array.isArray(types) && types.length) ? types : ['screen', 'window'];
    const list = await desktopCapturer.getSources({
      types: t, thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true
    });
    return list.map(s => ({
      id: s.id,
      name: s.name,
      thumb: (s.thumbnail && !s.thumbnail.isEmpty()) ? s.thumbnail.toDataURL() : '',
      icon: (s.appIcon && !s.appIcon.isEmpty()) ? s.appIcon.toDataURL() : ''
    }));
  });
  ipcMain.handle('set-source', (_e, id) => {
    pendingSourceId = (typeof id === 'string' && id) ? id : null;
    return true;
  });

  try {
    session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
      desktopCapturer.getSources({ types: ['screen', 'window'] })
        .then((sources) => {
          if (!sources || !sources.length) return callback({});
          const chosen = sources.find(s => s.id === pendingSourceId) || sources[0];
          const isWindow = String(chosen.id).startsWith('window:');
          // audio de sistema (loopback) so faz sentido ao compartilhar a tela inteira
          callback(isWindow ? { video: chosen } : { video: chosen, audio: 'loopback' });
        })
        .catch(() => callback({}));
    }, { useSystemPicker: false });
  } catch (e) {
    console.error('setDisplayMediaRequestHandler indisponivel:', e && e.message);
  }

  // Metricas reais do processo para o painel (CPU% e memoria do app).
  ipcMain.handle('metrics', () => {
    let cpu = 0, memKB = 0;
    for (const m of app.getAppMetrics()) {
      cpu += (m.cpu && m.cpu.percentCPUUsage) || 0;
      memKB += (m.memory && m.memory.workingSetSize) || 0;
    }
    return {
      cpu: Math.round(cpu * 10) / 10,
      memMB: Math.round(memKB / 1024),
      totalMB: Math.round(os.totalmem() / 1024 / 1024),
      version: app.getVersion()
    };
  });
  // Nome de usuario do sistema (para identificar o participante).
  ipcMain.handle('profile', () => {
    let user = '';
    try { user = os.userInfo().username || ''; } catch (e) {}
    return { user, version: app.getVersion() };
  });

  // ---- arquivos: ler no disco (envio) e gravar no disco (recebimento) ----
  // O renderer nunca toca em fs: ele pede blocos e escreve blocos por IPC.
  const RCV = {
    dir: null,
    abertos: new Map(),      // path -> fd (envio)
    recebendo: new Map()     // id -> {fd, tmp, final}
  };
  const MAX_ARQ = 4 * 1024 * 1024 * 1024;   // 4 GB por arquivo (guarda-corpo)

  function recvDir() {
    if (!RCV.dir) {
      RCV.dir = path.join(app.getPath('downloads'), 'z3r0 P2P Share');
      try { fs.mkdirSync(RCV.dir, { recursive: true }); } catch (e) {}
    }
    return RCV.dir;
  }

  // Nome relativo seguro: sem .. , sem separadores estranhos, sem caracteres
  // invalidos no Windows. Cada segmento e' limpo individualmente.
  function safeRel(rel) {
    const partes = String(rel || '').split(/[\\/]+/).map(function (s) {
      let t = s.replace(/[<>:"|?*\u0000-\u001f]/g, '_').trim();
      t = t.replace(/^\.+$/, '_');
      return t.slice(0, 120);
    }).filter(function (s) { return s && s !== '.' && s !== '..'; });
    return partes.join(path.sep) || 'arquivo';
  }

  // dirAtual = onde ler | relBase = caminho relativo que o outro lado vai recriar.
  // O nome da pasta escolhida entra em relBase, então a árvore chega inteira.
  function descarregar(dirAtual, relBase, out, nivel) {
    if (nivel > 12 || out.length > 20000) return;
    let lista;
    try { lista = fs.readdirSync(dirAtual); } catch (e) { return; }
    for (let i = 0; i < lista.length; i++) {
      const nome = lista[i];
      const full = path.join(dirAtual, nome);
      const rel = relBase ? path.join(relBase, nome) : nome;
      let st;
      try { st = fs.statSync(full); } catch (e) { continue; }
      if (st.isDirectory()) {
        descarregar(full, rel, out, nivel + 1);
      } else if (st.isFile() && st.size <= MAX_ARQ) {
        out.push({ path: full, rel: rel, size: st.size });
      }
    }
  }

  ipcMain.handle('files-pick', async (_e, kind) => {
    const props = kind === 'folder' ? ['openDirectory'] : ['openFile', 'multiSelections'];
    try {
      const r = await dialog.showOpenDialog(win, {
        title: kind === 'folder' ? 'Escolher pasta para enviar' : 'Escolher arquivos para enviar',
        buttonLabel: 'Enviar', properties: props
      });
      return r.canceled ? [] : r.filePaths;
    } catch (e) { return []; }
  });

  ipcMain.handle('files-list', (_e, caminhos) => {
    const out = [];
    for (const c of (caminhos || [])) {
      let st;
      try { st = fs.statSync(c); } catch (e) { continue; }
      if (st.isDirectory()) {
        descarregar(c, path.basename(c), out, 0);
      } else if (st.isFile() && st.size <= MAX_ARQ) {
        out.push({ path: c, rel: path.basename(c), size: st.size });
      }
    }
    return out;
  });

  ipcMain.handle('file-chunk', (_e, pedido) => {
    const p = pedido && pedido.path;
    const off = Number(pedido && pedido.offset) || 0;
    const len = Number(pedido && pedido.len) || 0;
    if (!p || len <= 0) return null;
    let fd = RCV.abertos.get(p);
    try {
      if (fd === undefined) {
        fd = fs.openSync(p, 'r');
        RCV.abertos.set(p, fd);
      }
      const buf = Buffer.allocUnsafe(len);
      const n = fs.readSync(fd, buf, 0, len, off);
      return buf.subarray(0, n);
    } catch (e) {
      return null;
    }
  });

  ipcMain.handle('file-chunk-close', (_e, caminho) => {
    const fd = RCV.abertos.get(caminho);
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch (e) {}
      RCV.abertos.delete(caminho);
    }
    return true;
  });

  ipcMain.handle('recv-dir', () => recvDir());

  ipcMain.handle('file-open', (_e, dados) => {
    const id = String((dados && dados.id) || '');
    const rel = safeRel(dados && dados.rel);
    if (!id) return { error: 'id' };
    const dir = recvDir();
    const tmpDir = path.join(dir, '.recebendo');
    try { fs.mkdirSync(tmpDir, { recursive: true }); } catch (e) {}
    const tmp = path.join(tmpDir, id + '.part');
    try {
      const fd = fs.openSync(tmp, 'w');
      RCV.recebendo.set(id, { fd: fd, tmp: tmp, final: path.join(dir, rel) });
      return { ok: true, dir: dir };
    } catch (e) {
      return { error: String(e && e.message) };
    }
  });

  ipcMain.handle('file-write', (_e, dados) => {
    const it = RCV.recebendo.get(String((dados && dados.id) || ''));
    if (!it) return false;
    try {
      fs.writeSync(it.fd, Buffer.from(dados.data));
      return true;
    } catch (e) { return false; }
  });

  ipcMain.handle('file-finish', (_e, dados) => {
    const id = String((dados && dados.id) || '');
    const it = RCV.recebendo.get(id);
    if (!it) return { error: 'nao encontrado' };
    try { fs.closeSync(it.fd); } catch (e) {}
    RCV.recebendo.delete(id);
    let alvo = it.final;
    try { fs.mkdirSync(path.dirname(alvo), { recursive: true }); } catch (e) {}
    // nome repetido: acrescenta (1), (2)...
    if (fs.existsSync(alvo)) {
      const base = alvo.replace(/\.[^.]+$/, '');
      const ext = (alvo.match(/\.[^.]+$/) || [''])[0];
      let k = 1;
      while (fs.existsSync(base + ' (' + k + ')' + ext)) k++;
      alvo = base + ' (' + k + ')' + ext;
    }
    try {
      fs.renameSync(it.tmp, alvo);
      return { ok: true, path: alvo };
    } catch (e) {
      return { error: String(e && e.message) };
    }
  });

  ipcMain.handle('file-cancel', (_e, dados) => {
    const id = String((dados && dados.id) || '');
    const it = RCV.recebendo.get(id);
    if (it) {
      try { fs.closeSync(it.fd); } catch (e) {}
      try { fs.unlinkSync(it.tmp); } catch (e) {}
      RCV.recebendo.delete(id);
    }
    return true;
  });

  // Gravação: o renderer manda os bytes e o processo principal escolhe onde
  // salvar (o download por <a download> com blob nao funciona neste Electron).
  ipcMain.handle('save-recording', async (_e, dados) => {
    const nome = String((dados && dados.nome) || 'gravacao.webm').replace(/[\/:*?"<>|]/g, '_');
    const bytes = (dados && dados.bytes) || [];
    // modo sem perguntar (usado em teste automatizado e por quem preferir)
    if (process.env.SSP2P_REC_QUIET === '1') {
      const dir = path.join(app.getPath('videos'), 'z3r0 P2P Share');
      fs.mkdirSync(dir, { recursive: true });
      const alvo = path.join(dir, nome);
      fs.writeFileSync(alvo, Buffer.from(bytes));
      return { ok: true, path: alvo, quiet: true };
    }
    const destinoPadrao = path.join(app.getPath('videos'), nome);
    try {
      const r = await dialog.showSaveDialog(win, {
        title: 'Salvar gravação',
        defaultPath: destinoPadrao,
        filters: [{ name: 'Vídeo WebM', extensions: ['webm'] }]
      });
      if (r.canceled || !r.filePath) return { canceled: true };
      fs.mkdirSync(path.dirname(r.filePath), { recursive: true });
      fs.writeFileSync(r.filePath, Buffer.from(bytes));
      return { ok: true, path: r.filePath, bytes: Buffer.from(bytes).length };
    } catch (e) {
      return { error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('save-recording-quiet', (_e, dados) => {
    // mesma coisa sem perguntar (usado se o usuario preferir salvar direto)
    const nome = String((dados && dados.nome) || 'gravacao.webm').replace(/[\/:*?"<>|]/g, '_');
    try {
      const dir = path.join(app.getPath('videos'), 'z3r0 P2P Share');
      fs.mkdirSync(dir, { recursive: true });
      const alvo = path.join(dir, nome);
      fs.writeFileSync(alvo, Buffer.from((dados && dados.bytes) || []));
      return { ok: true, path: alvo };
    } catch (e) { return { error: String((e && e.message) || e) }; }
  });

  ipcMain.handle('files-reveal', (_e, alvo) => {
    try {
      if (alvo && fs.existsSync(alvo)) shell.showItemInFolder(alvo);
      else shell.openPath(recvDir());
    } catch (e) {}
    return true;
  });

  ipcMain.on('close-app', () => { if (win) win.close(); });

  // ---- atualizacao direto pelo app (GitHub Releases) ----
  ipcMain.handle('check-update', async () => {
    try {
      const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { 'User-Agent': 'transmissao-p2p', 'Accept': 'application/vnd.github+json' }
      });
      if (!res.ok) return { error: 'HTTP ' + res.status };
      const j = await res.json();
      const latest = String(j.tag_name || '').replace(/^v/i, '');
      const current = app.getVersion();
      let asset = null;
      for (const a of (j.assets || [])) {
        if (/\.zip$/i.test(a.name || '')) { asset = a.browser_download_url; break; }
      }
      return { current, latest, hasUpdate: cmpVer(latest, current) > 0, url: j.html_url, asset };
    } catch (e) {
      return { error: String((e && e.message) || e) };
    }
  });

  // Baixa o pacote e SUBSTITUI a pasta atual (sem criar copias). O app fecha,
  // um script espera o processo sair, espelha os arquivos novos por cima com
  // robocopy e reabre. Se o pacote estiver incompleto, nada e' tocado.
  ipcMain.handle('apply-update', async (event, assetUrl) => {
    try {
      if (!/^https:\/\//i.test(String(assetUrl || ''))) return { error: 'URL inválida' };
      const appDir = path.dirname(process.execPath);
      const parent = path.dirname(appDir);
      const stamp = Date.now();
      const zip = path.join(app.getPath('temp'), `ssp-update-${stamp}.zip`);
      const tmp = path.join(parent, `.ssp_upd_${stamp}`);

      const send = (d) => { try { event.sender.send('update-progress', d); } catch (e) {} };
      await downloadTo(assetUrl, zip, (pct) => send({ phase: 'download', pct }));
      send({ phase: 'extract', pct: 100 });

      fs.mkdirSync(tmp, { recursive: true });
      const tarExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      await new Promise((resolve, reject) => {
        const p = spawn(tarExe, ['-xf', zip, '-C', tmp], { windowsHide: true });
        p.on('error', reject);
        p.on('exit', (code) => code === 0 ? resolve() : reject(new Error('tar saiu com código ' + code)));
      });

      const exe = findExe(tmp);
      if (!exe) { try { fs.unlinkSync(zip); } catch (e) {} return { error: 'executável não encontrado no pacote' }; }
      const src = path.dirname(exe);
      // sanidade: o pacote precisa ter o app do renderer
      if (!fs.existsSync(path.join(src, 'resources', 'app', 'main.js'))) {
        try { fs.unlinkSync(zip); } catch (e) {}
        return { error: 'pacote incompleto (resources/app ausente)' };
      }
      // o ZIP já foi extraído e validado: não precisa mais ocupar 150 MB no TEMP
      try { fs.unlinkSync(zip); } catch (e) {}
      updLog('zip removido apos extracao');

      const exeName = path.basename(process.execPath);
      const ps1 = path.join(tmp, 'aplicar.ps1');
      const esc = (s) => String(s).replace(/'/g, "''");
      // junta com CR LF de verdade (escrever '\r\n' no fonte virava texto literal)
      const EOL = String.fromCharCode(13, 10);
      const script = [
        'function L($m) { try { $t=[DateTime]::Now.ToString("HH:mm:ss"); "$t $m" | Out-File -FilePath (Join-Path $env:TEMP "ssp-update.log") -Append -Encoding utf8 } catch {} }',
        `$alvo = '${esc(appDir)}'`,
        `$origem = '${esc(src)}'`,
        `$exe = '${esc(exeName)}'`,
        `$alvoPid = ${process.pid}`,
        'L script iniciado',
        'for ($i = 0; $i -lt 180; $i++) {',
        '  if (-not (Get-Process -Id $alvoPid -ErrorAction SilentlyContinue)) { break }',
        '  Start-Sleep -Milliseconds 500',
        '}',
        'Start-Sleep -Milliseconds 1200',
        '$ok = $false',
        'for ($t = 0; $t -lt 6; $t++) {',
        '  robocopy $origem $alvo /MIR /NFL /NDL /NJH /NJS /NP /R:1 /W:1 *> $null',
        '  if ($LASTEXITCODE -lt 8) { $ok = $true; break }',
        '  L robocopy-falhou-rc=$LASTEXITCODE',
        '  Start-Sleep -Seconds 2',
        '}',
        'L robocopy-ok=$ok',
        'Start-Process -FilePath (Join-Path $alvo $exe) -WorkingDirectory $alvo',
        'L app-reaberto',
        'Start-Sleep -Seconds 2',
        'if ($ok) { Remove-Item -LiteralPath $origem -Recurse -Force -ErrorAction SilentlyContinue }',
        'Remove-Item -LiteralPath $PSScriptRoot -Recurse -Force -ErrorAction SilentlyContinue',
        'L fim',
        'schtasks /Delete /TN TransmissaoP2P_Update /F *> $null'
      ].join(EOL);

      // UTF-8 com BOM: o PowerShell 5.1 le assim corretamente (acentos no caminho)
      fs.writeFileSync(ps1, '\ufeff' + script, 'utf8');

      send({ phase: 'apply', pct: 100 });
      updLog('script gerado: ' + ps1);

      // O Chromium mata os filhos quando o app fecha (job object), entao o
      // aplicador roda pelo Agendador de Tarefas, que fica fora do job.
      const psExe = path.join(process.env.SystemRoot || 'C:\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const tr = '"' + psExe + '" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + ps1 + '"';
      let agendou = false;
      try {
        const r1 = spawnSync('schtasks.exe', ['/Create', '/TN', 'TransmissaoP2P_Update', '/SC', 'ONCE', '/ST', '00:00', '/TR', tr, '/F'], { windowsHide: true });
        const r2 = spawnSync('schtasks.exe', ['/Run', '/TN', 'TransmissaoP2P_Update'], { windowsHide: true });
        agendou = !!(r1 && r1.status === 0 && r2 && r2.status === 0);
        updLog('schtasks create=' + (r1 && r1.status) + ' run=' + (r2 && r2.status));
      } catch (e) { updLog('schtasks falhou: ' + e.message); }

      if (!agendou) {
        try {
          spawn(psExe, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ps1], {
            detached: true, stdio: 'ignore', windowsHide: true
          }).unref();
          updLog('fallback: powershell direto');
        } catch (e) { updLog('fallback falhou: ' + e.message); }
      }

      // app.exit(): encerra de fato (app.quit() pode ficar preso em beforeunload)
      setTimeout(() => { updLog('saindo'); try { app.exit(0); } catch (e) { app.quit(); } }, 1200);
      return { ok: true, dir: appDir };
    } catch (e) {
      return { error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('open-external', (_e, url) => {
    if (/^https?:\/\//i.test(String(url || ''))) shell.openExternal(url);
  });

  createWindow();
});

app.on('window-all-closed', () => app.quit());
