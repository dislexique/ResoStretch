(() => {
'use strict';
const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const inv = (c, ...a) => window.api.inv(c, ...a);
const RATIOS = [['4:3', 4 / 3], ['5:4', 5 / 4], ['16:10', 1.6], ['16:9', 16 / 9], ['3:2', 1.5]];
const TABS = ['4:3', '5:4', '16:10', '16:9', '3:2', 'Autres'];
const SCALES = {
  stretch:   { label: 'Étirée', tag: 'étirée', desc: "L'image remplit tout l'écran : tout paraît plus large." },
  letterbox: { label: 'Bandes noires', tag: 'bandes noires', desc: 'Les proportions sont conservées : des bandes noires apparaissent sur les côtés.' },
  center:    { label: 'Centrée', tag: 'centrée', desc: "L'image garde sa taille réelle, centrée, avec des bords noirs tout autour." }
};
const THEMES = [['verre', 'Verre'], ['aurore', 'Aurore'], ['ocean', 'Océan'], ['braise', 'Braise'], ['graphite', 'Graphite'], ['image', 'Image']];
const fr = (n, d = 2) => n.toFixed(d).replace('.', ',');
const ratioOf = (w, h) => { const r = w / h; for (const [n, v] of RATIOS) if (Math.abs(r - v) < 0.012) return n; return null; };
const ratioName = (w, h) => ratioOf(w, h) || (fr(w / h) + ':1');
const fixedToScale = f => f === 1 ? 'stretch' : f === 2 ? 'center' : 'letterbox';
const same = (a, b) => a && b && a.w === b.w && a.h === b.h && a.hz === b.hz;

const S = { displays: [], di: 0, modes: [], cur: null, base: null, sel: { w: 0, h: 0, hz: 0 }, tab: '4:3',
  scaling: 'stretch', pv: 'scene', compare: true, split: .5, settings: {}, shot: null, test: {}, deadline: 0, tick: null };
const disp = () => S.displays[S.di];

/* ---------- données ---------- */
const hzOf = (w, h) => S.modes.filter(m => m.w === w && m.h === h).map(m => m.hz).sort((a, b) => b - a);
const resList = () => { const seen = new Set(), out = []; for (const m of S.modes) { const k = m.w + 'x' + m.h; if (!seen.has(k)) { seen.add(k); out.push({ w: m.w, h: m.h }); } } return out.sort((a, b) => b.w * b.h - a.w * a.h); };
const tabOf = (w, h) => ratioOf(w, h) || 'Autres';
const testKey = () => `${disp().device}|${S.sel.w}x${S.sel.h}@${S.sel.hz}`;
const listed = () => hzOf(S.sel.w, S.sel.h).includes(S.sel.hz);
const available = () => listed() || S.test[testKey()] === true;

async function loadDisplays(keep) {
  S.displays = await inv('displays:list');
  S.di = keep !== undefined ? Math.min(keep, S.displays.length - 1) : Math.max(0, S.displays.findIndex(d => d.primary));
  $('#disp').innerHTML = S.displays.map((d, i) => `<option value="${i}">Écran ${d.n} · ${d.name}${d.primary ? ' · principal' : ''}</option>`).join('');
  $('#disp').value = S.di;
  await loadDisplay(true);
}
async function loadDisplay(reset) {
  const d = disp(); S.modes = await inv('modes:list', d.device);
  S.cur = d.cur; S.base = d.base;
  if (reset) { S.sel = { w: S.cur.w, h: S.cur.h, hz: S.cur.hz }; S.tab = tabOf(S.cur.w, S.cur.h); S.shot = null; }
  updateAll();
}
async function refresh() {
  const idx = S.di; const ds = await inv('displays:list'); S.displays = ds;
  S.cur = ds[idx].cur; S.base = ds[idx].base; S.modes = await inv('modes:list', ds[idx].device); updateAll();
}

/* ---------- mise à jour de l'interface ---------- */
function updateAll() {
  const c = S.cur, b = S.base;
  const isBase = same(c, b);
  $('#dot').className = isBase ? '' : 'off';
  $('#pill').textContent = `${isBase ? 'Base' : 'Actuelle'} · ${c.w} × ${c.h} · ${c.hz} Hz`;
  $('#base-ratio').textContent = `base en ${ratioName(b.w, b.h)}`;
  $('#foot-base').textContent = `${b.w} × ${b.h} · ${b.hz} Hz`;
  $('#tabs').innerHTML = TABS.map(t => `<button data-t="${t}" class="${t === S.tab ? 'on' : ''}">${t}</button>`).join('');
  const list = resList().filter(r => tabOf(r.w, r.h) === S.tab);
  $('#chips').innerHTML = list.length ? list.map(r => `<button class="chip ${r.w === S.sel.w && r.h === S.sel.h ? 'on' : ''}" data-w="${r.w}" data-h="${r.h}">${r.w}×${r.h}</button>`).join('')
    : '<span class="none">Aucune résolution de ce format proposée par ta carte.</span>';
  if (document.activeElement !== $('#w')) $('#w').value = S.sel.w || '';
  if (document.activeElement !== $('#h')) $('#h').value = S.sel.h || '';
  updateSel();
  $$('.tgl[data-set]').forEach(t => t.classList.toggle('on', !!S.settings[t.dataset.set]));
  $$('.th').forEach(t => t.classList.toggle('on', t.dataset.th === S.settings.theme));
}
function updateSel() {
  $$('#chips .chip').forEach(ch => ch.classList.toggle('on', +ch.dataset.w === S.sel.w && +ch.dataset.h === S.sel.h));
  const own = hzOf(S.sel.w, S.sel.h), fr_ = own.length ? own : hzOf(S.base.w, S.base.h);
  $('#freqs').innerHTML = fr_.map(h => `<button data-hz="${h}" class="${h === S.sel.hz ? 'on' : ''}">${h} Hz</button>`).join('');
  $('#scales').innerHTML = Object.entries(SCALES).map(([k, v]) => `<button data-s="${k}" class="${k === S.scaling ? 'on' : ''}">${v.label}</button>`).join('');
  $('#sdesc').textContent = SCALES[S.scaling].desc;
  const ok = available(), valid = S.sel.w >= 320 && S.sel.h >= 200;
  $('#warn').classList.toggle('hidden', ok || !valid);
  $('#apply').disabled = !ok || !valid;
  const b = S.base, w = S.sel.w || 1, h = S.sel.h || 1, pr = b.w / b.h, mr = w / h;
  $('#st-f').textContent = ratioName(w, h); $('#st-fs').textContent = `écran en ${ratioName(b.w, b.h)}`;
  const pix = (w * h) / (b.w * b.h);
  $('#st-p').textContent = Math.round(pix * 100) + ' %'; $('#st-ps').textContent = `${fr(w * h / 1e6)} Mpx sur ${fr(b.w * b.h / 1e6)}`;
  if (S.scaling === 'stretch') {
    const f = pr / mr; $('#st-e').textContent = '×' + fr(f >= 1 ? f : 1 / f); $('#st-es').textContent = f >= 1 ? 'en largeur' : 'en hauteur';
    $('#st-r').textContent = '100 %'; $('#st-rs').textContent = 'toute la dalle';
  } else if (S.scaling === 'letterbox') {
    const s = Math.min(b.w / w, b.h / h), area = (w * s * h * s) / (b.w * b.h);
    $('#st-e').textContent = '×' + fr(s); $('#st-es').textContent = 'proportions conservées';
    $('#st-r').textContent = Math.round(area * 100) + ' %'; $('#st-rs').textContent = 'bandes noires autour';
  } else {
    const area = Math.min(1, (w * h) / (b.w * b.h));
    $('#st-e').textContent = '×1,00'; $('#st-es').textContent = 'pixels non agrandis';
    $('#st-r').textContent = Math.round(area * 100) + ' %'; $('#st-rs').textContent = 'image au centre';
  }
  if (!listed() && valid && S.test[testKey()] === undefined) {
    const k = testKey(), d = disp().device, s = { ...S.sel }; S.test[k] = false;
    inv('mode:test', d, s).then(r => { if (r) { S.test[k] = true; if (testKey() === k) updateSel(); } });
  }
  drawPreview();
}
function selectRes(w, h) {
  S.sel.w = w; S.sel.h = h; const hz = hzOf(w, h);
  if (hz.length && !hz.includes(S.sel.hz)) S.sel.hz = hz[0];
}

/* ---------- aperçu ---------- */
const cache = {};
function sceneCanvas(w, h) {
  const k = w + 'x' + h; if (cache[k]) return cache[k];
  const H = 420, W = Math.round(H * w / h), c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#1c2c55'); g.addColorStop(1, '#4a2058'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(255,255,255,.12)'; x.lineWidth = 1; const st = H / 9;
  for (let i = 0; i <= W; i += st) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
  for (let j = 0; j <= H; j += st) { x.beginPath(); x.moveTo(0, j); x.lineTo(W, j); x.stroke(); }
  const r = H * .24, cx = W / 2, cy = H * .6, rg = x.createRadialGradient(cx - r / 3, cy - r / 3, r / 6, cx, cy, r);
  rg.addColorStop(0, '#ffd2b0'); rg.addColorStop(1, '#ff7a45'); x.fillStyle = rg; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
  x.strokeStyle = 'rgba(255,255,255,.85)'; x.lineWidth = 3; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke();
  x.beginPath(); x.moveTo(cx - r * 1.2, cy); x.lineTo(cx + r * 1.2, cy); x.moveTo(cx, cy - r * 1.2); x.lineTo(cx, cy + r * 1.2); x.stroke();
  x.fillStyle = '#fff'; x.font = `700 ${H * .09}px Segoe UI, sans-serif`; x.textAlign = 'center'; x.fillText('ResoStretch', cx, H * .27);
  x.font = `500 ${H * .05}px Segoe UI, sans-serif`; x.fillStyle = 'rgba(255,255,255,.7)'; x.fillText(`${w} × ${h}`, cx, H * .93);
  x.fillStyle = '#3ddc84'; const m = H * .05; [[m, H * .5 - m / 2], [W - 2 * m, H * .5 - m / 2], [m, H - 2 * m], [W - 2 * m, H - 2 * m]].forEach(p => x.fillRect(p[0], p[1], m, m));
  return (cache[k] = c);
}
function shotCanvas(w, h) {
  const sh = S.shot, k = sh.w ? sh.cw / sh.w : 1; let sw = w * k, shh = h * k, cw, ch;
  const over = sw > sh.cw || shh > sh.ch;
  const c = document.createElement('canvas');
  if (over) { sw = sh.cw; shh = sh.ch; cw = sh.cw; ch = Math.round(cw * h / w); } else { cw = Math.round(sw); ch = Math.round(shh); }
  c.width = cw; c.height = ch; c.getContext('2d').drawImage(sh.img, 0, 0, sw, shh, 0, 0, cw, ch); return c;
}
const srcFor = (w, h) => (S.pv === 'screen' && S.shot) ? shotCanvas(w, h) : sceneCanvas(w, h);
function drawMode(ctx, src, mw, mh, scaling, P, base) {
  ctx.fillStyle = '#000'; ctx.fillRect(P.x, P.y, P.w, P.h);
  ctx.imageSmoothingQuality = 'high';
  if (scaling === 'stretch') { ctx.drawImage(src, P.x, P.y, P.w, P.h); return; }
  let s = scaling === 'center' ? P.w / base.w : Math.min(P.w / mw, P.h / mh);
  if (mw * s > P.w + .5 || mh * s > P.h + .5) s = Math.min(P.w / mw, P.h / mh);
  const dw = mw * s, dh = mh * s; ctx.drawImage(src, P.x + (P.w - dw) / 2, P.y + (P.h - dh) / 2, dw, dh);
}
function drawPreview() {
  if (!S.base || !S.cur) return;
  const box = $('#pv'), cv = $('#cv'), W = box.clientWidth; if (!W) return;
  const H = Math.round(W * S.base.h / S.base.w), dpr = window.devicePixelRatio || 1;
  cv.style.height = H + 'px'; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const P = { x: 0, y: 0, w: W, h: H }, a = S.sel, c = S.cur;
  if (a.w >= 320 && a.h >= 200) drawMode(ctx, srcFor(a.w, a.h), a.w, a.h, S.scaling, P, S.base);
  if (S.compare) {
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, S.split * W, H); ctx.clip();
    drawMode(ctx, srcFor(c.w, c.h), c.w, c.h, S.curScale || 'letterbox', P, S.base); ctx.restore();
  }
  $('#dv').style.left = (S.split * 100) + '%'; $('#dv').classList.toggle('hidden', !S.compare);
  $('#lb-b').classList.toggle('hidden', !S.compare); $('#lb-b').textContent = `Avant · ${c.w} × ${c.h}`;
  $('#lb-a').textContent = `Après · ${a.w} × ${a.h} · ${SCALES[S.scaling].tag}`;
}
async function capture() {
  let r = null; try { r = await inv('capture', disp().device); } catch (_) {} if (!r) { toast("Capture d'écran impossible."); return; }
  const img = new Image(); img.onload = () => { S.shot = { img, w: r.w, h: r.h, cw: img.naturalWidth, ch: img.naturalHeight }; drawPreview(); }; img.src = r.url;
}

/* ---------- actions ---------- */
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.add('hidden'), 4000); }
async function doApply() {
  const r = await inv('mode:apply', disp().device, { w: S.sel.w, h: S.sel.h, hz: S.sel.hz, scaling: S.scaling });
  if (!r.ok) { toast(r.msg); return; }
  S.curScale = S.scaling; S.deadline = r.deadline; $('#mtxt').textContent = `${S.sel.w} × ${S.sel.h} · ${S.sel.hz} Hz · ${SCALES[S.scaling].tag}. Retour automatique à l'ancienne résolution si tu ne confirmes pas.`;
  $('#modal').classList.remove('hidden'); clearInterval(S.tick);
  S.tick = setInterval(() => { const left = S.deadline - Date.now(); $('#mbar').style.width = Math.max(0, left / 100) + '%'; $('#myes').textContent = `Garder (${Math.max(0, Math.ceil(left / 1000))})`; if (left <= 0) closeModal(false); }, 100);
  await refresh();
}
async function closeModal(keep) {
  clearInterval(S.tick); $('#modal').classList.add('hidden');
  await inv(keep ? 'mode:confirm' : 'mode:revert'); await refresh();
  if (keep) S.curScale = S.scaling; else S.curScale = undefined;
}
function setPage(p) {
  $('#page-res').classList.toggle('hidden', p !== 'res'); $('#page-set').classList.toggle('hidden', p !== 'set');
  $('#title').textContent = p === 'res' ? 'Résolution' : 'Réglages';
  $$('.nav').forEach(n => n.classList.toggle('on', n.dataset.page === p)); if (p === 'res') drawPreview();
}
function applyTheme() {
  const t = S.settings.theme || 'braise'; document.body.dataset.theme = t;
  if (t === 'image' && S.settings.customImage) document.body.style.setProperty('--bgimg', `url("${S.settings.customImage}")`);
  $$('.th').forEach(e => e.classList.toggle('on', e.dataset.th === t));
}

/* ---------- événements ---------- */
function bind() {
  document.addEventListener('click', async e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.win) return inv('win:ctl', t.dataset.win);
    if (t.dataset.page) return setPage(t.dataset.page);
    if (t.dataset.t) { S.tab = t.dataset.t; const l = resList().filter(r => tabOf(r.w, r.h) === S.tab); if (tabOf(S.sel.w, S.sel.h) !== S.tab && l.length) selectRes(l[0].w, l[0].h); return updateAll(); }
    if (t.classList.contains('chip')) { selectRes(+t.dataset.w, +t.dataset.h); return updateAll(); }
    if (t.dataset.hz) { S.sel.hz = +t.dataset.hz; return updateSel(); }
    if (t.dataset.s) { S.scaling = t.dataset.s; return updateSel(); }
    if (t.dataset.m) { S.pv = t.dataset.m; $$('#pvmode button').forEach(b => b.classList.toggle('on', b === t)); if (S.pv === 'screen' && !S.shot) await capture(); return drawPreview(); }
    if (t.dataset.set) { const v = !S.settings[t.dataset.set]; S.settings = await inv('settings:set', t.dataset.set, v); return updateAll(); }
    if (t.dataset.th) { if (t.dataset.th === 'image') { const r = await inv('theme:pickImage'); if (r) S.settings = r; } else S.settings = await inv('settings:set', 'theme', t.dataset.th); return applyTheme(); }
    switch (t.id) {
      case 'apply': return doApply();
      case 'tobase': await inv('base:revert', disp().device); S.curScale = undefined; await refresh(); S.sel = { w: S.base.w, h: S.base.h, hz: S.base.hz }; S.tab = tabOf(S.base.w, S.base.h); return updateAll();
      case 'usecur': S.base = await inv('base:setCurrent', disp().device); await refresh(); return;
      case 'refresh': await refresh(); return toast('Liste des résolutions actualisée.');
      case 'recap': S.pv = 'screen'; $$('#pvmode button').forEach(b => b.classList.toggle('on', b.dataset.m === 'screen')); return capture();
      case 'cmp': S.compare = !S.compare; t.classList.toggle('on', S.compare); return drawPreview();
      case 'myes': return closeModal(true);
      case 'mno': return closeModal(false);
    }
  });
  $('#disp').addEventListener('change', async e => { S.di = +e.target.value; S.curScale = undefined; await loadDisplay(true); });
  const onNum = () => {
    const w = parseInt($('#w').value, 10) || 0, h = parseInt($('#h').value, 10) || 0; S.sel.w = w; S.sel.h = h;
    if (w && h) { S.tab = tabOf(w, h); const hz = hzOf(w, h); if (hz.length && !hz.includes(S.sel.hz)) S.sel.hz = hz[0]; }
    updateAll();
  };
  $('#w').addEventListener('input', onNum); $('#h').addEventListener('input', onNum);
  const pv = $('#pv'); let drag = false;
  const mv = e => { const r = pv.getBoundingClientRect(); S.split = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); drawPreview(); };
  pv.addEventListener('pointerdown', e => { drag = true; pv.setPointerCapture(e.pointerId); mv(e); });
  pv.addEventListener('pointermove', e => drag && mv(e)); pv.addEventListener('pointerup', () => drag = false);
  new ResizeObserver(drawPreview).observe(pv);
  window.addEventListener('blur', () => document.body.classList.add('blur')); window.addEventListener('focus', () => document.body.classList.remove('blur'));
  window.api.on('state-changed', () => refresh());
}

(async function init() {
  $('#themes').innerHTML = THEMES.map(([k, n]) => `<button class="th" data-th="${k}"><div class="sw ${k}">${k === 'image' ? '+' : ''}<i></i></div><span>${n}</span></button>`).join('');
  S.settings = await inv('settings:get'); applyTheme(); bind(); await loadDisplays(); updateAll();
})();
})();
