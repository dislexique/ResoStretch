'use strict';
const { app, BrowserWindow, ipcMain, globalShortcut, screen, desktopCapturer, Tray, Menu, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
const w32 = require('./win32');

const ICON = path.join(__dirname, 'assets', 'icon.png');
const SC = { stretch: 1, letterbox: 0, center: 2 };       // DMDFO_STRETCH / DEFAULT / CENTER
const ERR = {
  '-2': "Mode refusé par l'écran ou la carte graphique.", '-1': 'Le changement a échoué.',
  '1': 'Un redémarrage est nécessaire pour ce mode.', '-3': 'Le pilote n’a pas pu appliquer ce mode.',
  '-4': 'Paramètres invalides.', '-5': 'Paramètres invalides.', '-6': 'Configuration multi-écrans incompatible.'
};

let win = null, tray = null, quitting = false, restored = false, pending = null;
const changed = new Set();

/* ---------- configuration ---------- */
let cfg = { settings: { keepAfterReboot: true, restoreOnQuit: true, launchAtStartup: false, theme: 'braise', customImage: null }, base: {}, last: {} };
const cfgPath = () => path.join(app.getPath('userData'), 'config.json');
function loadCfg() {
  try { const j = JSON.parse(fs.readFileSync(cfgPath(), 'utf8')); cfg = { ...cfg, ...j, settings: { ...cfg.settings, ...(j.settings || {}) } }; } catch (_) {}
}
function saveCfg() {
  try { fs.mkdirSync(path.dirname(cfgPath()), { recursive: true }); fs.writeFileSync(cfgPath(), JSON.stringify(cfg, null, 2)); } catch (_) {}
}
function ensureBase(dev) {
  if (!cfg.base[dev]) { const c = w32.getCurrent(dev); if (c) { cfg.base[dev] = { w: c.w, h: c.h, hz: c.hz }; saveCfg(); } }
  return cfg.base[dev];
}

/* ---------- noms d'écrans (EDID) ---------- */
let edidCache = null;
function edidName(b) {
  for (let o = 54; o <= 108; o += 18)
    if (b[o] === 0 && b[o + 1] === 0 && b[o + 2] === 0 && b[o + 3] === 0xFC) return b.toString('latin1', o + 5, o + 18).split('\n')[0].trim();
  return null;
}
function loadEdid() {
  if (edidCache) return Promise.resolve(edidCache);
  return new Promise(res => {
    if (process.platform !== 'win32') return res((edidCache = { AOC2402: '24G2W1G3', DELA0E0: 'DELL U2412M' }));
    execFile('reg', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Enum\\DISPLAY', '/s', '/v', 'EDID'], { windowsHide: true, maxBuffer: 8e6 }, (e, out) => {
      const map = {};
      if (!e) {
        let code = null;
        for (const line of out.split(/\r?\n/)) {
          if (/^HKEY/i.test(line.trim())) { const m = line.match(/DISPLAY\\([^\\]+)\\/i); if (m) code = m[1].toUpperCase(); }
          const h = line.match(/EDID\s+REG_BINARY\s+([0-9A-Fa-f]+)/);
          if (h && code && !map[code]) { const n = edidName(Buffer.from(h[1], 'hex')); if (n) map[code] = n; }
        }
      }
      res((edidCache = map));
    });
  });
}

async function listDisplays() {
  const edid = await loadEdid();
  return w32.listDisplays().map((d, i) => {
    const code = (d.monitorId.split('\\')[1] || '').toUpperCase();
    return {
      device: d.device, n: parseInt(d.device.replace(/\D+/g, ''), 10) || i + 1, primary: d.primary,
      name: edid[code] || (d.monitorName && !/pnp/i.test(d.monitorName) ? d.monitorName : 'Écran'),
      base: ensureBase(d.device), cur: w32.getCurrent(d.device)
    };
  });
}

/* ---------- changement de résolution ---------- */
const notify = () => { if (win && !win.isDestroyed()) win.webContents.send('state-changed'); };

function toBase(dev) {
  const b = cfg.base[dev]; if (!b) return -1;
  if (pending && pending.device === dev) { clearTimeout(pending.timer); pending = null; }
  const code = w32.setMode(dev, { w: b.w, h: b.h, hz: b.hz, fixed: 0 }, 1);
  if (code === 0) changed.delete(dev);
  return code;
}
function finishPending(keep) {
  if (!pending) return;
  const p = pending; pending = null; clearTimeout(p.timer);
  if (keep) {
    if (cfg.settings.keepAfterReboot) w32.setMode(p.device, p.mode, 1);
    const b = cfg.base[p.device];
    if (!b || b.w !== p.mode.w || b.h !== p.mode.h || b.hz !== p.mode.hz) { cfg.last[p.device] = { ...p.mode, scaling: p.scaling }; saveCfg(); }
  } else {
    w32.setMode(p.device, p.prev, 0);
  }
  notify();
}
function toggleLast() {
  for (const d of w32.listDisplays()) {
    const last = cfg.last[d.device], b = cfg.base[d.device], c = w32.getCurrent(d.device);
    if (!last || !b || !c) continue;
    if (c.w === b.w && c.h === b.h && c.hz === b.hz) {
      if (w32.setMode(d.device, last, cfg.settings.keepAfterReboot ? 1 : 0) === 0) changed.add(d.device);
    } else toBase(d.device);
  }
  notify();
}
function revertAllToBase() { for (const d of w32.listDisplays()) toBase(d.device); notify(); }
function restoreOnExit() {
  if (restored) return; restored = true;
  if (pending) finishPending(false);
  if (cfg.settings.restoreOnQuit) for (const dev of [...changed]) toBase(dev);
}

/* ---------- IPC ---------- */
ipcMain.handle('displays:list', () => listDisplays());
ipcMain.handle('modes:list', (_e, dev) => w32.enumModes(dev));
ipcMain.handle('mode:current', (_e, dev) => w32.getCurrent(dev));
ipcMain.handle('mode:test', (_e, dev, m) => w32.setMode(dev, { w: m.w, h: m.h, hz: m.hz }, 2) === 0);
ipcMain.handle('mode:apply', (_e, dev, m) => {
  if (pending && pending.device !== dev) finishPending(false);
  const cur = w32.getCurrent(dev);
  const fresh = !pending;
  if (fresh) pending = { device: dev, prev: { w: cur.w, h: cur.h, hz: cur.hz, fixed: cur.fixed } };
  const mode = { w: m.w, h: m.h, hz: m.hz, fixed: SC[m.scaling] !== undefined ? SC[m.scaling] : 1 };
  const code = w32.setMode(dev, mode, 0);
  if (code !== 0) { if (fresh) pending = null; return { ok: false, msg: ERR[String(code)] || 'Le changement a échoué.' }; }
  pending.mode = mode; pending.scaling = m.scaling;
  clearTimeout(pending.timer);
  pending.timer = setTimeout(() => finishPending(false), 13000);   // sécurité si l'interface ne répond plus
  changed.add(dev);
  return { ok: true, deadline: Date.now() + 10000 };
});
ipcMain.handle('mode:confirm', () => { finishPending(true); return true; });
ipcMain.handle('mode:revert', () => { finishPending(false); return true; });
ipcMain.handle('base:revert', (_e, dev) => { const c = toBase(dev); return c === 0; });
ipcMain.handle('base:setCurrent', (_e, dev) => { const c = w32.getCurrent(dev); if (c) { cfg.base[dev] = { w: c.w, h: c.h, hz: c.hz }; saveCfg(); } return cfg.base[dev]; });

ipcMain.handle('capture', async (_e, dev) => {
  const c = w32.getCurrent(dev); if (!c) return null;
  const disp = (typeof screen.dipToScreenRect === 'function' && screen.getAllDisplays().find(d => { const r = screen.dipToScreenRect(null, d.bounds); return r.x === c.x && r.y === c.y; })) || screen.getPrimaryDisplay();
  const W = 1600;
  const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: W, height: Math.round(W * c.h / c.w) } });
  const s = src.find(x => x.display_id === String(disp.id)) || src[0];
  return s ? { url: s.thumbnail.toDataURL(), w: c.w, h: c.h } : null;
});

ipcMain.handle('settings:get', () => cfg.settings);
ipcMain.handle('settings:set', (_e, key, val) => {
  cfg.settings[key] = val; saveCfg();
  if (key === 'launchAtStartup') {
    try { app.setLoginItemSettings({ openAtLogin: !!val, path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--hidden'] }); } catch (_) {}
  }
  return cfg.settings;
});
ipcMain.handle('theme:pickImage', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choisir une image de fond', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  cfg.settings.customImage = pathToFileURL(r.filePaths[0]).href; cfg.settings.theme = 'image'; saveCfg();
  return cfg.settings;
});
ipcMain.handle('win:ctl', (e, a) => {
  const w = BrowserWindow.fromWebContents(e.sender); if (!w) return;
  if (a === 'min') w.minimize();
  else if (a === 'max') w.isMaximized() ? w.unmaximize() : w.maximize();
  else if (a === 'close') w.close();
});

/* ---------- fenêtre, tray, raccourcis ---------- */
function createWindow(hidden) {
  const wa = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1240, wa.width - 24), height: Math.min(780, wa.height - 24), minWidth: 880, minHeight: 600,
    show: false, frame: false, backgroundColor: '#0e0b0d', title: 'ResoStretch', icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!hidden) win.show(); });
  win.on('close', e => { if (!quitting && cfg.settings.launchAtStartup) { e.preventDefault(); win.hide(); } });
  win.on('session-end', () => { restoreOnExit(); });
  win.on('closed', () => { win = null; });
}
function showWindow() { if (!win) createWindow(false); else { win.show(); win.focus(); } }
function createTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
    tray.setToolTip('ResoStretch');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Ouvrir ResoStretch', click: showWindow },
      { label: 'Revenir à la base', click: revertAllToBase },
      { type: 'separator' },
      { label: 'Quitter', click: () => { quitting = true; app.quit(); } }
    ]));
    tray.on('click', showWindow);
  } catch (_) {}
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.whenReady().then(() => {
    loadCfg();
    Menu.setApplicationMenu(null);
    createWindow(process.argv.includes('--hidden'));
    createTray();
    globalShortcut.register('CommandOrControl+Shift+F12', revertAllToBase);
    globalShortcut.register('CommandOrControl+Shift+F11', toggleLast);
  });
  app.on('before-quit', () => { quitting = true; restoreOnExit(); });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => { quitting = true; app.quit(); });
}
