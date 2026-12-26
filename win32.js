'use strict';
/* Accès à l'API d'affichage Windows (user32) via koffi.
   Hors Windows (tests), un faux backend est utilisé. */
const DM_POSITION = 0x20, DM_PELSWIDTH = 0x80000, DM_PELSHEIGHT = 0x100000,
      DM_DISPLAYFREQUENCY = 0x400000, DM_DISPLAYFIXEDOUTPUT = 0x20000000;

if (process.platform === 'win32') {
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const EnumDisplayDevicesW = user32.func('int __stdcall EnumDisplayDevicesW(str16 dev, uint32_t i, void *dd, uint32_t flags)');
  const EnumDisplaySettingsExW = user32.func('int __stdcall EnumDisplaySettingsExW(str16 dev, uint32_t mode, void *dm, uint32_t flags)');
  const ChangeDisplaySettingsExW = user32.func('int __stdcall ChangeDisplaySettingsExW(str16 dev, void *dm, void *hwnd, uint32_t flags, void *lparam)');
  const CURRENT = 0xFFFFFFFF;

  const dmNew = () => { const b = Buffer.alloc(220); b.writeUInt16LE(220, 68); return b; };
  const dmRead = b => ({
    w: b.readUInt32LE(172), h: b.readUInt32LE(176), hz: b.readUInt32LE(184),
    bpp: b.readUInt32LE(168), flags: b.readUInt32LE(180), fixed: b.readUInt32LE(88),
    x: b.readInt32LE(76), y: b.readInt32LE(80)
  });
  const ddNew = () => { const b = Buffer.alloc(840); b.writeUInt32LE(840, 0); return b; };
  const str = (b, o, n) => b.toString('utf16le', o, o + n).split('\0')[0];

  module.exports = {
    listDisplays() {
      const out = [];
      for (let i = 0; i < 16; i++) {
        const dd = ddNew();
        if (!EnumDisplayDevicesW(null, i, dd, 0)) break;
        const flags = dd.readUInt32LE(324);
        if (!(flags & 1)) continue;                       // rattaché au bureau
        const device = str(dd, 4, 64);
        const mon = ddNew();
        let monitorName = '', monitorId = '';
        if (EnumDisplayDevicesW(device, 0, mon, 0)) { monitorName = str(mon, 68, 256); monitorId = str(mon, 328, 256); }
        out.push({ device, primary: !!(flags & 4), monitorName, monitorId });
      }
      return out;
    },
    getCurrent(dev) {
      const b = dmNew();
      return EnumDisplaySettingsExW(dev, CURRENT, b, 0) ? dmRead(b) : null;
    },
    enumModes(dev) {
      const seen = new Set(), res = [];
      for (let i = 0; i < 4000; i++) {
        const b = dmNew();
        if (!EnumDisplaySettingsExW(dev, i, b, 0)) break;
        const m = dmRead(b);
        if (m.bpp !== 32 || m.w < 640 || (m.flags & 2)) continue;   // 32 bits, pas entrelacé
        const k = m.w + 'x' + m.h + '@' + m.hz;
        if (!seen.has(k)) { seen.add(k); res.push({ w: m.w, h: m.h, hz: m.hz }); }
      }
      return res;
    },
    /* m = {w,h,hz,fixed} ; flags : 0 temporaire, 1 CDS_UPDATEREGISTRY, 2 CDS_TEST */
    setMode(dev, m, flags) {
      const b = dmNew();
      if (!EnumDisplaySettingsExW(dev, CURRENT, b, 0)) return -1;
      let f = b.readUInt32LE(72) | DM_PELSWIDTH | DM_PELSHEIGHT | DM_POSITION;
      b.writeUInt32LE(m.w, 172); b.writeUInt32LE(m.h, 176);
      if (m.hz) { b.writeUInt32LE(m.hz, 184); f |= DM_DISPLAYFREQUENCY; }
      if (m.fixed !== undefined) { b.writeUInt32LE(m.fixed, 88); f |= DM_DISPLAYFIXEDOUTPUT; }
      b.writeUInt32LE(f >>> 0, 72);
      return ChangeDisplaySettingsExW(dev, b, null, flags, null);
    }
  };
} else {
  /* ---- faux backend pour tester l'interface hors Windows ---- */
  const base = [];
  const add = (w, h, hzs) => hzs.forEach(hz => base.push({ w, h, hz }));
  add(1920, 1080, [165, 144, 120, 119, 60, 59, 50]); add(1680, 1050, [165, 60]); add(1600, 900, [165, 60]);
  add(1440, 900, [60]); add(1366, 768, [60]); add(1280, 1024, [75, 60]); add(1280, 960, [60]); add(1280, 800, [60]);
  add(1280, 720, [165, 60]); add(1152, 864, [75]); add(1024, 768, [75, 60]); add(832, 624, [75]); add(800, 600, [75, 60]); add(640, 480, [75, 60]);
  const st = {
    '\\\\.\\DISPLAY1': { w: 1920, h: 1080, hz: 165, fixed: 0, x: 0, y: 0 },
    '\\\\.\\DISPLAY2': { w: 1920, h: 1080, hz: 60, fixed: 0, x: 1920, y: 0 }
  };
  const ok = m => base.some(b => b.w === m.w && b.h === m.h && (!m.hz || b.hz === m.hz));
  module.exports = {
    listDisplays: () => [
      { device: '\\\\.\\DISPLAY1', primary: true, monitorName: 'Generic PnP Monitor', monitorId: 'MONITOR\\AOC2402\\{x}\\0001' },
      { device: '\\\\.\\DISPLAY2', primary: false, monitorName: 'Generic PnP Monitor', monitorId: 'MONITOR\\DELA0E0\\{x}\\0002' }
    ],
    getCurrent: dev => ({ ...st[dev] }),
    enumModes: () => base.map(b => ({ ...b })),
    setMode(dev, m, flags) {
      if (!ok(m)) return -2;
      if (flags & 2) return 0;
      st[dev] = { ...st[dev], w: m.w, h: m.h, hz: m.hz || st[dev].hz, fixed: m.fixed !== undefined ? m.fixed : st[dev].fixed };
      return 0;
    }
  };
}
