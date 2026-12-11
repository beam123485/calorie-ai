/* อิ่มยัง? v2 — แอปนับแคลอรี่ด้วย AI  (ข้อมูลทั้งหมดเก็บในเครื่องผู้ใช้) */
(() => {
'use strict';

// ================= utilities =================
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString('th-TH', { maximumFractionDigits: d });
const r1 = n => Math.round(n * 10) / 10;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const dkey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return dkey(d); };
const daysBetween = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 864e5);
const icon = (n, cls = 'i') => `<svg class="${cls}"><use href="#i-${n}"/></svg>`;
const TODAY = () => dkey();
function thDate(k, opt = { weekday: 'long', day: 'numeric', month: 'short' }) {
  const t = TODAY();
  if (k === t) return 'วันนี้';
  if (k === addDays(t, -1)) return 'เมื่อวาน';
  return fromKey(k).toLocaleDateString('th-TH', opt);
}
function toast(msg, ms = 2200) {
  const el = document.createElement('div'); el.className = 'toast'; el.textContent = msg;
  $('#toastRoot').replaceChildren(el); setTimeout(() => el.remove(), ms);
}

// ================= storage =================
const KEY = 'imyang.v2';
const DEF = { profile: null, override: null, log: {}, water: {}, wlog: {}, ex: {}, weights: [], favs: [], mine: [], settings: { workerUrl: '', exerciseBack: true, apiKey: '', model: 'auto', mode: 'system', accent: '#7c3aed' } };
let S;
try { S = Object.assign(structuredClone(DEF), JSON.parse(localStorage.getItem(KEY)) || {}); } catch { S = structuredClone(DEF); }
S.settings = Object.assign({}, DEF.settings, S.settings);
// ย้ายข้อมูลจากอิ่มยัง? เวอร์ชันแรก
try {
  const old = JSON.parse(localStorage.getItem('imyang.v1') || 'null');
  if (old && old.days && !S.migrated) {
    for (const [d, xs] of Object.entries(old.days)) for (const x of xs) {
      (S.log[d] ||= []).push({ id: uid(), gid: uid(), t: x.t, meal: mealOf(x.t), name: x.n, serving: x.u, grams: 0, kcal: x.k, p: 0, c: 0, f: 0, fib: 0, sug: 0, na: 0, src: 'v1' });
    }
    S.migrated = true;
  }
} catch {}
let SYNC_QUIET = false;
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('พื้นที่เก็บข้อมูลเต็ม ลองสำรองแล้วลบข้อมูลเก่า'); } if (!SYNC_QUIET && typeof scheduleSync === 'function') scheduleSync(); }
const workerUrl = () => (S.settings.workerUrl || window.IMYANG_CONFIG?.WORKER_URL || '').replace(/\/+$/, '');

// รูปอาหารเก็บใน IndexedDB (ใหญ่เกิน localStorage)
const IDB = (() => {
  let dbp;
  const open = () => dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('imyang', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('photos', mode); const q = fn(t.objectStore('photos')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); };
  return {
    put: (k, v) => tx('readwrite', s => s.put(v, k)).catch(() => {}),
    get: k => tx('readonly', s => s.get(k)).catch(() => null),
    del: k => tx('readwrite', s => s.delete(k)).catch(() => {}),
    all: async () => { try { const db = await open(); return await new Promise(res => { const out = {}; const c = db.transaction('photos').objectStore('photos').openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out[cur.key] = cur.value; cur.continue(); } else res(out); }; c.onerror = () => res(out); }); } catch { return {}; } }
  };
})();

// ================= food database =================
const DB = (window.FOODS || []).map((r, i) => {
  const [name, kw, serving, g, p, c, f, fib, na, cat, alc = 0] = r;
  return { id: 'db' + i, name, kw: (name + ' ' + kw).toLowerCase(), serving, g, p, c, f, fib, na, cat, kcal: Math.round(4 * p + 4 * c + 9 * f + 7 * alc), sug: 0 };
});
(window.FOODS_CH || []).forEach((r, i) => {
  const [name, kw, serving, g, p, c, f, fib, na, cat] = r;
  DB.push({ id: 'ch' + i, name, kw: (name + ' ' + kw).toLowerCase(), serving, g, p, c, f, fib, na, cat, kcal: Math.round(4 * p + 4 * c + 9 * f), sug: 0 });
});
// สินค้าเซเว่น: kcal ตามฉลาก, ถ้าไม่รู้น้ำหนัก ใช้หน่วย "ส่วน"
(window.FOODS_7 || []).forEach((r, i) => {
  const [name, serving, g, p, c, f, na, kcal, src] = r;
  DB.push({ id: 's7' + i, name, kw: (name + ' เซเว่น 7-11 711 seven eleven ' + serving).toLowerCase(), serving, g: g || 0, p, c, f, fib: 0, na, cat: 'เซเว่น', kcal, sug: 0, src7: src });
});
const CATS = ['ทั้งหมด', 'ไก่', 'สุขภาพ', 'เซเว่น', ...new Set(DB.map(x => x.cat).filter(c => !['เซเว่น', 'ไก่', 'สุขภาพ'].includes(c)))];
// รายการพร้อมค่าตั้งต้น -> item ที่ปรับกรัมได้
function itemFrom(o, src) {
  if (!o.g) return { name: o.name, sub: o.serving || '', g0: 1, g: 1, unit: 'ส่วน', src, conf: null, basis: o.src7 && o.src7 !== 'label' ? 'แคลอรี่จากฉลาก/รีวิว · สารอาหารโดยประมาณ' : '',
    base: { kcal: o.kcal, p: o.p || 0, c: o.c || 0, f: o.f || 0, fib: o.fib || 0, sug: o.sug || 0, na: o.na || 0 } };
  return { name: o.name, sub: o.serving || '', g0: o.g || 100, g: o.g || 100, src, conf: o.conf ?? null, basis: o.basis || (o.src7 && o.src7 !== 'label' ? 'แคลอรี่จากฉลาก/รีวิว · สารอาหารโดยประมาณ' : ''),
    base: { kcal: o.kcal, p: o.p || 0, c: o.c || 0, f: o.f || 0, fib: o.fib || 0, sug: o.sug || 0, na: o.na || 0 } };
}
const NUTS = ['kcal', 'p', 'c', 'f', 'fib', 'sug', 'na'];
function itemNut(it) { const k = it.g0 ? it.g / it.g0 : 1, o = {}; for (const n of NUTS) o[n] = it.base[n] * k; return o; }
function sumNut(list) { const o = Object.fromEntries(NUTS.map(n => [n, 0])); for (const x of list) for (const n of NUTS) o[n] += x[n] || 0; return o; }

// ================= nutrition engine =================
const ACT = [
  [1.2, 'นั่งทำงานเป็นหลัก', 'แทบไม่ได้ออกกำลังกาย'],
  [1.375, 'ขยับบ้าง', 'ออกกำลังเบาๆ 1–3 วัน/สัปดาห์ หรือเดินเยอะ'],
  [1.55, 'แอคทีฟ', 'ออกกำลังกาย 3–5 วัน/สัปดาห์'],
  [1.725, 'แอคทีฟมาก', 'ออกกำลังหนัก 6–7 วัน/สัปดาห์'],
  [1.9, 'นักกีฬา / ใช้แรงงาน', 'ซ้อมวันละ 2 รอบ หรืองานใช้แรงทั้งวัน']
];
const curWeight = () => S.weights.length ? S.weights[S.weights.length - 1].kg : S.profile?.weight;
function plan(P = S.profile, wt = curWeight()) {
  if (!P) return null;
  const bmr = 10 * wt + 6.25 * P.height - 5 * P.age + (P.sex === 'm' ? 5 : -161);
  const tdee = S.override?.tdee || bmr * P.act;
  const bmi = wt / (P.height / 100) ** 2;
  const minor = P.age < 18;
  let pace = P.goal === 'maintain' ? 0 : P.pace;            // กก./สัปดาห์
  if (P.goal === 'lose' && (bmi < 18.5 || minor)) pace = 0;
  pace = Math.min(pace, wt * 0.01);                          // ไม่เกิน 1% ของน้ำหนักต่อสัปดาห์
  const delta = (P.goal === 'gain' ? 1 : -1) * pace * 7700 / 7;
  const floor = P.sex === 'm' ? 1500 : 1200;
  let kcal = tdee + delta, floored = false;
  if (kcal < floor && P.goal === 'lose') { kcal = Math.min(tdee, floor); floored = true; }
  kcal = Math.round(kcal / 10) * 10;
  if (S.override?.kcal) kcal = S.override.kcal;
  // โปรตีน: ลด 1.8 / คงที่ 1.4 / เพิ่ม 1.8 กรัม/กก. (คนที่ BMI ≥ 30 คิดจากน้ำหนักที่ BMI 25)
  const refW = bmi >= 30 ? 25 * (P.height / 100) ** 2 : wt;
  const pk = P.goal === 'maintain' ? 1.4 : 1.8;
  let p = Math.round(refW * pk), f = Math.round(kcal * (S.override?.fatPct || 0.28) / 9);
  if (S.override?.proPct) p = Math.round(kcal * S.override.proPct / 4);
  let c = Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4));
  return { bmr, tdee, bmi, kcal, p, c, f, fib: Math.round(kcal / 1000 * 14), na: 2000, sug: Math.round(kcal * 0.1 / 4), water: Math.round(wt * 35 / 250) * 250, pace, floored, minor, actualPace: Math.abs(delta) * 7 / 7700 };
}
// TDEE จริงจากข้อมูลที่บันทึก (การกินเฉลี่ย − การเปลี่ยนแปลงน้ำหนัก)
function adaptiveTDEE() {
  const t = TODAY(), from = addDays(t, -28), pl = plan();
  if (!pl) return null;
  const days = []; for (let k = from; k < t; k = addDays(k, 1)) { const e = dayTotals(k).kcal; if (e >= pl.kcal * 0.5) days.push(e); }
  const ws = S.weights.filter(w => w.d >= from);
  if (days.length < 10 || ws.length < 3 || daysBetween(ws[0].d, ws[ws.length - 1].d) < 10) return { ready: false, days: days.length, ws: ws.length };
  const xs = ws.map(w => daysBetween(from, w.d)), ys = ws.map(w => w.kg);
  const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / (xs.reduce((a, x) => a + (x - mx) ** 2, 0) || 1);
  const intake = days.reduce((a, b) => a + b) / days.length;
  return { ready: true, tdee: Math.round((intake - slope * 7700) / 10) * 10, intake, slopeWeek: slope * 7, days: days.length };
}
function mealOf(t) { const h = new Date(t).getHours() + new Date(t).getMinutes() / 60; return h < 10.5 ? 'b' : h < 14.5 ? 'l' : h < 17 ? 's' : 'd'; }
const MEALS = { b: 'มื้อเช้า', l: 'มื้อกลางวัน', d: 'มื้อเย็น', s: 'ของว่าง' };
const MEAL_ORDER = ['b', 'l', 's', 'd'];
function dayTotals(k) { return sumNut(S.log[k] || []); }
const burned = k => (S.ex[k] || []).reduce((a, x) => a + x.kcal, 0);
function streak() {
  let k = TODAY(), n = 0;
  if (!(S.log[k] || []).length) k = addDays(k, -1);
  while ((S.log[k] || []).length) { n++; k = addDays(k, -1); }
  return n;
}

// ================= image helpers =================
async function loadBitmap(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { const url = URL.createObjectURL(file); const img = new Image(); img.src = url; await img.decode(); return img; }
}
function toJpeg(src, max, q) {
  const w = src.width, h = src.height, s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}

// ================= AI =================
const aiReady = () => !!(S.settings.apiKey || workerUrl());
async function analyze(payload) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 60000);
  try {
    if (S.settings.apiKey) return await window.ImyangAI.analyze(S.settings.apiKey, payload, { model: S.settings.model, signal: ctl.signal });
    const url = workerUrl();
    if (!url) throw Object.assign(new Error('no_ai'), { code: 'no_ai' });
    const r = await fetch(url + '/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: ctl.signal });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw Object.assign(new Error(j.error || 'http_' + r.status), { code: j.error || 'http_' + r.status });
    return j;
  } finally { clearTimeout(tm); }
}
// ---------- ธีม ----------
const ACCENTS = [['#7c3aed', 'ม่วง'], ['#2563eb', 'น้ำเงิน'], ['#0891b2', 'ฟ้าน้ำทะเล'], ['#059669', 'เขียว'], ['#e11d48', 'ชมพูกุหลาบ'], ['#ea580c', 'ส้ม'], ['#d97706', 'เหลืองอำพัน'], ['#52525b', 'เทา']];
function applyTheme() {
  const r = document.documentElement, st = S.settings;
  if (st.mode === 'light' || st.mode === 'dark') r.dataset.theme = st.mode; else delete r.dataset.theme;
  r.style.setProperty('--brand', st.accent || '#7c3aed');
  const dark = st.mode === 'dark' || (st.mode !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#09090b' : '#ffffff');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
// ---------- ตัวเลขนับขึ้น (number ticker) ----------
const TICK = {};
function ticks(root) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const el of $$('[data-tick]', root)) {
    const to = +el.dataset.tick, key = el.dataset.key || '', from = TICK[key] ?? 0; TICK[key] = to;
    if (still || from === to) { el.textContent = fmt(to); continue; }
    const t0 = performance.now(), d = 800;
    const step = now => { const k = Math.min(1, (now - t0) / d), e = 1 - (1 - k) ** 3; el.textContent = fmt(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
}
const initials = n => (n || '').trim().slice(0, 1).toUpperCase() || '🙂';
const avatarHTML = (cls = '') => S.profile?.avatar ? `<span class="avatar ${cls}" style="background-image:url('${S.profile.avatar}')"></span>` : `<span class="avatar ${cls}">${esc(initials(S.profile?.name))}</span>`;
async function pickAvatar(file) {
  if (!file || !file.type.startsWith('image/')) return null;
  const bmp = await loadBitmap(file);
  return cropper(bmp);
}
// ครอปรูปเอง: ลากเพื่อเลื่อน, ถ่างสองนิ้ว/แถบเลื่อนเพื่อซูม, หมุนได้
function cropper(bmp) {
  return new Promise(resolve => {
    const root = document.createElement('div'); root.className = 'crop-bg';
    root.innerHTML = `<div class="crop" role="dialog" aria-modal="true" aria-label="ครอปรูปโปรไฟล์">
      <div class="row sp"><button class="btn ghost" id="cpCancel">ยกเลิก</button><b>ครอปรูปโปรไฟล์</b><button class="btn ghost" id="cpOk" style="color:var(--brand)">เสร็จ</button></div>
      <div class="crop-stage" id="cpStage"><canvas id="cpCv"></canvas><div class="crop-mask"></div></div>
      <div class="row" style="gap:10px;margin-top:14px"><span class="mute">${icon('image')}</span><input type="range" id="cpZoom" min="1" max="5" step="0.01" value="1" aria-label="ซูม"><button class="icon-btn" id="cpRot" aria-label="หมุน 90 องศา">↻</button></div>
      <p class="mute xs" style="text-align:center;margin:8px 0 0">ลากเพื่อเลื่อน · ใช้สองนิ้วหรือแถบเลื่อนเพื่อซูม</p></div>`;
    document.body.appendChild(root);
    const cv = $('#cpCv', root), stage = $('#cpStage', root), ctx = cv.getContext('2d');
    let size = stage.clientWidth, dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = cv.height = size * dpr; cv.style.width = cv.style.height = size + 'px';
    let rot = 0, zoom = 1, ox = 0, oy = 0;
    const dims = () => rot % 180 ? [bmp.height, bmp.width] : [bmp.width, bmp.height];
    const base = () => { const [w, h] = dims(); return size / Math.min(w, h); };
    const limit = () => { const [w, h] = dims(), sc = base() * zoom; const mx = Math.max(0, (w * sc - size) / 2), my = Math.max(0, (h * sc - size) / 2); ox = clamp(ox, -mx, mx); oy = clamp(oy, -my, my); };
    const draw = (c = ctx, S2 = size * dpr, k = dpr) => {
      c.save(); c.clearRect(0, 0, S2, S2); c.fillStyle = '#000'; c.fillRect(0, 0, S2, S2);
      c.translate(S2 / 2 + ox * k, S2 / 2 + oy * k); c.rotate(rot * Math.PI / 180);
      const sc = base() * zoom * k; c.drawImage(bmp, -bmp.width * sc / 2, -bmp.height * sc / 2, bmp.width * sc, bmp.height * sc); c.restore();
    };
    draw();
    const pts = new Map(); let last = null, pinch0 = null;
    stage.addEventListener('pointerdown', e => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); last = [e.clientX, e.clientY]; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: zoom }; } });
    stage.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2 && pinch0) { const [a, b] = [...pts.values()]; zoom = clamp(pinch0.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch0.d, 1, 5); $('#cpZoom', root).value = zoom; }
      else if (pts.size === 1 && last) { ox += e.clientX - last[0]; oy += e.clientY - last[1]; last = [e.clientX, e.clientY]; }
      limit(); draw();
    });
    const up = e => { pts.delete(e.pointerId); pinch0 = null; const v = [...pts.values()][0]; last = v ? [...v] : null; };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', e => { e.preventDefault(); zoom = clamp(zoom * (e.deltaY < 0 ? 1.08 : 0.92), 1, 5); $('#cpZoom', root).value = zoom; limit(); draw(); }, { passive: false });
    $('#cpZoom', root).oninput = e => { zoom = +e.target.value; limit(); draw(); };
    $('#cpRot', root).onclick = () => { rot = (rot + 90) % 360; ox = oy = 0; limit(); draw(); };
    const done = v => { root.remove(); resolve(v); };
    $('#cpCancel', root).onclick = () => done(null);
    $('#cpOk', root).onclick = () => { const out = document.createElement('canvas'); out.width = out.height = 512; draw(out.getContext('2d'), 512, 512 / size); done(out.toDataURL('image/jpeg', 0.88)); };
  });
}
function aiErrorText(e) {
  const c = e.code || e.name || '';
  if (c === 'no_worker' || c === 'no_ai') return 'ยังไม่ได้ใส่ Gemini API key — ไปที่ โปรไฟล์ → AI ของฉัน';
  if (c === 'bad_key') return 'Gemini API key ไม่ถูกต้อง ตรวจที่ โปรไฟล์ → AI ของฉัน';
  if (c === 'quota') return 'key นี้ใช้ครบโควตาฟรีชั่วคราวแล้ว รอสักครู่หรือพรุ่งนี้ค่อยลองใหม่';
  if (c === 'forbidden') return 'key นี้ไม่มีสิทธิ์ใช้ Gemini API (ตรวจใน Google AI Studio)';
  if (c === 'daily_limit') return 'ใช้ AI ครบโควตาของวันนี้แล้ว ลองค้นหาเมนูหรือกรอกเองแทนได้';
  if (c === 'AbortError') return 'AI ตอบช้าเกินไป ลองใหม่อีกครั้ง';
  if (c === 'origin_not_allowed') return 'เซิร์ฟเวอร์ AI ไม่อนุญาตเว็บนี้ (ตรวจ ALLOWED_ORIGINS)';
  if (/gemini_429/.test(c)) return 'AI มีคนใช้เยอะ ลองใหม่ในอีกสักครู่';
  if (e instanceof TypeError) return 'ติดต่อ AI ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่';
  return 'AI วิเคราะห์ไม่สำเร็จ ลองใหม่ หรือพิมพ์บอกแทน';
}
// เรียนรู้ปริมาณที่ผู้ใช้กินจริง: ถ้าเคยแก้กรัมของเมนูไหน ครั้งหน้าจะปรับให้อัตโนมัติ
const learnKey = n => String(n || '').toLowerCase().replace(/[\s()]/g, '').slice(0, 40);
function learnFrom(items) {
  S.learn ||= {};
  for (const it of items) {
    if (it.src !== 'ai' || !it.g0 || it.learnedFrom) continue;
    const r = it.g / it.g0; if (Math.abs(r - 1) < 0.08) continue;
    const k = learnKey(it.name), o = S.learn[k] || { r: 1, n: 0 };
    S.learn[k] = { r: o.n ? o.r * 0.6 + r * 0.4 : r, n: o.n + 1 };
  }
}
function applyLearning(items) {
  let used = 0;
  for (const it of items) {
    const L = S.learn?.[learnKey(it.name)]; if (!L || Math.abs(L.r - 1) < 0.08) continue;
    it.g = Math.max(1, Math.round(it.g0 * clamp(L.r, 0.3, 3))); it.learnedFrom = true; used++;
    it.basis = `ปรับตามที่คุณเคยแก้ (×${L.r.toFixed(2)})` + (it.basis ? ' · ' + it.basis : '');
  }
  return used;
}
// ================= ความจำของแอป (เรียนรู้ในตัวเอง) =================
// 1) ลายนิ้วมือรูป (dHash 64 บิต): รูปเดิม/คล้ายมาก → ใช้ผลที่คุณยืนยันไว้ ตัวเลขจึงเท่าเดิมทุกครั้ง
function imgHash(src) {
  const c = document.createElement('canvas'); c.width = 9; c.height = 8;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, 9, 8);
  const d = x.getImageData(0, 0, 9, 8).data, g = i => d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
  let bits = '';
  for (let y = 0; y < 8; y++) for (let k = 0; k < 8; k++) bits += g(y * 9 + k) > g(y * 9 + k + 1) ? '1' : '0';
  return BigInt('0b' + bits).toString(16).padStart(16, '0');
}
const hamming = (a, b) => { let v = BigInt('0x' + a) ^ BigInt('0x' + b), n = 0; while (v) { n += Number(v & 1n); v >>= 1n; } return n; };
function findSameImage(h) {
  let best = null;
  for (const m of S.imgMem || []) {
    const dist = hamming(h, m.h); if (dist > 5) continue;
    const es = (S.log[m.d] || []).filter(e => e.gid === m.gid);
    if (es.length && (!best || dist < best.dist)) best = { ...m, dist, es };
  }
  if (best) return best;
  const c = (S.aiCache || []).find(x => x.k === 'img:' + h || (x.k.startsWith('img:') && hamming(h, x.k.slice(4)) <= 3));
  return c ? { cached: c.j } : null;
}
function rememberAI(key, j) { S.aiCache = [{ k: key, j, t: Date.now() }, ...(S.aiCache || []).filter(x => x.k !== key)].slice(0, 40); }
// 2) ความจำเมนู: เมนูชื่อคล้ายกันที่คุณเคยบันทึก → ใช้ความหนาแน่นพลังงาน (kcal/กรัม) ที่ยืนยันแล้วมาถ่วงค่าใหม่
const normName = n => String(n || '').toLowerCase().replace(/[\s()\-–,.+]/g, '').replace(/คลีน|clean|แบบ|และ|กับ|ราด/g, '');
function nameSim(a, b) {
  a = normName(a); b = normName(b); if (!a || !b) return 0; if (a === b) return 1;
  const bi = t => { const s2 = new Set(); for (let i = 0; i < t.length - 1; i++) s2.add(t.slice(i, i + 2)); return s2; };
  const A = bi(a), B = bi(b); let inter = 0; for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter || 1);
}
function dishMemory(name) {
  const hits = []; const cut = addDays(TODAY(), -120);
  for (const [d, es] of Object.entries(S.log)) { if (d < cut) continue;
    for (const e of es) if (e.grams > 0 && e.kcal > 0 && e.src !== 'v1' && e.unit !== 'ส่วน' && nameSim(name, e.name) >= 0.72) hits.push(e); }
  if (!hits.length) return null;
  const sum = k => hits.reduce((a, e) => a + (e[k] || 0) / e.grams, 0) / hits.length;
  return { n: hits.length, grams: hits.reduce((a, e) => a + e.grams, 0) / hits.length, dens: { kcal: sum('kcal'), p: sum('p'), c: sum('c'), f: sum('f'), fib: sum('fib'), sug: sum('sug'), na: sum('na') } };
}
function applyDishMemory(items) {
  let used = 0;
  for (const it of items) {
    if (it.src !== 'ai') continue;
    const m = dishMemory(it.name); if (!m) continue;
    const w = Math.min(0.8, m.n / (m.n + 1));                      // ยิ่งเคยบันทึกบ่อย ยิ่งเชื่อความจำมากขึ้น
    const g0 = it.g0, gNew = Math.round(g0 * (1 - w * 0.5) + m.grams * w * 0.5); // กรัม: เชื่อรูปใหม่ครึ่งหนึ่ง
    const base = {};
    for (const k of NUTS) { const aiD = (it.base[k] || 0) / g0; base[k] = (aiD * (1 - w) + m.dens[k] * w) * gNew; }
    it.base = base; it.g0 = gNew; if (!it.learnedFrom) it.g = gNew; used++;
    it.basis = `🧠 ถ่วงกับที่คุณเคยบันทึก ${m.n} ครั้ง` + (it.basis ? ' · ' + it.basis : '');
  }
  return used;
}
// ค่าต่อ 100 ก. มาตรฐานของอาหารพื้นฐาน (USDA, สุกแล้ว) — ถ้า AI ให้ความหนาแน่นพลังงานคลาดเกิน ±20–25% จะปรับกลับ โดยคงน้ำหนักที่ AI ประเมินไว้
const DENS = [
  [/ข้าวสวย|ข้าวหอมมะลิ|ข้าวเปล่า|steamed rice|jasmine rice/i, { p: 2.7, c: 28, f: 0.3, fib: 0.4 }, /ผัด|มัน|หมก|fried|ต้ม|โจ๊ก|ราด|กะเพรา/],
  [/ข้าวกล้อง|brown rice/i, { p: 2.7, c: 25.6, f: 1, fib: 1.6 }, /ผัด|fried/],
  [/ไรซ์เบอร์รี่|riceberry/i, { p: 3, c: 27, f: 1.1, fib: 2 }, /ผัด|fried/],
  [/ข้าวเหนียว|sticky rice/i, { p: 2, c: 21, f: 0.2, fib: 1 }, /มะม่วง|มูน|ปิ้ง|ทุเรียน/],
  [/อกไก่|สันในไก่|chicken breast|tenderloin/i, { p: 31, c: 0, f: 3.6, fib: 0 }, /ทอด|ชุบ|fried|คั่ว|ผัด|ติดหนัง|skin|ซอส|เทอริ|กะเพรา|ยำ|ลาบ|สลัด|แกง|ข้าว|crispy|batter/i],
  [/ไข่ต้ม|boiled egg/i, { p: 12.6, c: 1.1, f: 10.6, fib: 0 }, /ยำ|พะโล้/],
  [/บรอกโคลี|broccoli/i, { p: 2.4, c: 7, f: 0.4, fib: 3.3 }, /ผัด|fried|ชีส/],
];
function densityGuard(items) {
  let n = 0;
  for (const it of items) {
    if (it.unit === 'ส่วน' || !it.g0) continue;
    const hit = DENS.find(([re, , ex]) => re.test(it.name + ' ' + (it.sub || '')) && !(ex && ex.test(it.name)));
    if (!hit) continue;
    const d = hit[1], ref = 4 * d.p + 4 * d.c + 9 * d.f, ai = (it.base.kcal || (4 * it.base.p + 4 * it.base.c + 9 * it.base.f)) / it.g0 * 100;
    if (!ai || (ai / ref > 0.8 && ai / ref < 1.25)) continue;
    const k = it.g0 / 100;
    it.base = { ...it.base, p: d.p * k, c: d.c * k, f: d.f * k, fib: d.fib * k, kcal: ref * k };
    it.basis = `ปรับเป็นค่ามาตรฐาน ${Math.round(ref)} kcal/100 ก. (AI ให้ ${Math.round(ai)})` + (it.basis ? ' · ' + it.basis : '');
    n++;
  }
  return n;
}
// กันน้ำมันหาย: เมนูผัด/ทอด/เจียว ที่ AI ไม่ได้นับน้ำมันแยก และไขมันรวมต่ำผิดปกติ
function oilGuard(items, dish) {
  const text = [dish, ...items.map(i => i.name)].join(' ');
  if (items.some(i => /น้ำมัน|oil/i.test(i.name))) return 0;
  if (!/ผัด|คั่ว|ทอด|เจียว|กะเพรา|กระเพรา|fried/i.test(text) || /คลีน|clean|ไม่ใช้น้ำมัน|อบลมร้อน/i.test(text)) return 0;
  const fat = items.reduce((a, i) => a + itemNut(i).f, 0);
  if (fat >= 14) return 0;
  items.push({ name: 'น้ำมันที่ใช้ปรุง', sub: 'แอปเพิ่มให้', g0: 10, g: 10, src: 'ai', conf: 0.6, unit: undefined,
    basis: 'AI ไม่ได้นับน้ำมันที่ใช้ผัด/ทอด ร้านทั่วไปใช้ราว 1 ช้อนโต๊ะ (10–15 ก.) · ลบหรือปรับได้', base: { kcal: 90, p: 0, c: 0, f: 10, fib: 0, sug: 0, na: 0 } });
  return 1;
}
function scaleToWeight(items, W) {
  const gi = items.filter(i => i.unit !== 'ส่วน'), sum = gi.reduce((a, i) => a + i.g, 0);
  if (!(W > 0) || !sum) return false;
  const k = W / sum; gi.forEach(i => { i.g = Math.max(1, Math.round(i.g * k * 10) / 10); }); return true;
}
function smartItems(j, weighed) {
  const items = itemsFromAI(j), dg = densityGuard(items), a = applyDishMemory(items), b = applyLearning(items), o = oilGuard(items, j.dish);
  const w = weighed && scaleToWeight(items, weighed);
  const info = [a || b ? `🧠 ปรับ ${Math.max(a, b)} รายการตามที่คุณเคยบันทึก` : '', o ? '🫗 เพิ่มน้ำมันที่ใช้ปรุงให้ (AI ไม่ได้นับ)' : '', dg ? `📐 ปรับ ${dg} รายการพื้นฐานให้ตรงค่ามาตรฐาน` : '', w ? `⚖️ ปรับให้รวมเท่าที่ชั่งได้ ${fmt(weighed, 1)} ก.` : ''].filter(Boolean).join(' · ');
  return { items, info };
}
function itemsFromAI(j) {
  return j.items.map(x => ({
    name: x.name_th, sub: x.name_en, g0: x.grams || 100, g: x.grams || 100, src: 'ai', conf: x.confidence, basis: x.basis_th,
    base: { kcal: x.kcal, p: x.protein_g, c: x.carb_g, f: x.fat_g, fib: x.fiber_g, sug: x.sugar_g, na: x.sodium_mg }
  }));
}

// ================= router =================
let viewDate = TODAY();
function route(keep) {
  if (keep !== true) $('#view').classList.remove('still');
  if (!S.profile) { $('#tabbar').hidden = true; renderWaterFab(); renderOnboarding(); return; }
  $('#tabbar').hidden = false;
  const v = location.hash.slice(1) || 'home';
  $$('#tabbar a').forEach(a => a.getAttribute('href') === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  ({ home: renderHome, progress: renderProgress, foods: renderFoods, profile: renderProfile }[v] || renderHome)();
  renderWaterFab();
  if (keep !== true) window.scrollTo(0, 0);
}
addEventListener('hashchange', route);
const rerender = () => { const y = scrollY; $('#view').classList.add('still'); route(true); window.scrollTo(0, y); };

// ================= onboarding =================
let OB = null;
function renderOnboarding(edit = false) {
  if (!OB) OB = { step: 0, edit, d: Object.assign({ apiKey: S.settings.apiKey, avatar: '', name: '', sex: '', age: 25, height: 165, weight: 60, goal: '', target: 55, pace: 0.5, act: 1.375 }, S.profile || {}) };
  const d = OB.d, steps = ['welcome', 'body1', 'body2', 'goal', 'pace', 'act', 'ai', 'done'].filter(s => (s !== 'pace' || d.goal !== 'maintain') && (s !== 'ai' || !window.IMYANG_CONFIG?.WORKER_URL));
  const st = steps[OB.step];
  const bmi = d.weight / (d.height / 100) ** 2;
  const nextOk = { welcome: true, body1: d.sex && d.age >= 13 && d.age <= 100, body2: d.height >= 120 && d.height <= 230 && d.weight >= 30 && d.weight <= 300, goal: !!d.goal && (d.goal === 'maintain' || (d.target > 25 && (d.goal === 'lose' ? d.target < d.weight : d.target > d.weight))), pace: true, act: true, ai: true, done: true }[st];
  let body = '';
  if (st === 'welcome') body = `<div class="hero-ob fade-in">
    <span class="pill">${icon('sparkle')} AI แยกได้ทุกอย่างในจาน</span>
    <h1>ถ่ายรูปจาน<br><span class="grad">รู้แคลทันที</span></h1>
    <p class="mute" style="font-size:17px;margin:12px auto 0;max-width:340px">นับแคลอรี่ โปรตีน คาร์บ ไขมัน จากรูปอาหารไทยและสากล ด้วย Gemini AI</p>
    <div class="av-wrap" style="width:96px;margin:28px auto 0">${d.avatar ? `<span class="avatar lg" style="background-image:url('${d.avatar}')"></span>` : `<span class="avatar lg">${icon('user')}</span>`}<label aria-label="เลือกรูปโปรไฟล์">${icon('camera')}<input type="file" accept="image/*" hidden id="ob-av"></label></div>
    <label class="f" style="margin-top:18px;text-align:left">ชื่อที่ให้แอปเรียก<input id="ob-name" value="${esc(d.name)}" placeholder="ชื่อเล่น" maxlength="20"></label>
    ${syncURL() && !OB.edit ? `<button class="btn ghost" id="ob-join" style="margin-top:10px;color:var(--brand)">มีบัญชีอยู่แล้ว? ใส่โค้ดจากเครื่องอื่น</button>` : ''}</div>`;
  if (st === 'body1') body = `<h1>เกี่ยวกับคุณ</h1><p class="mute">ใช้คำนวณพลังงานที่ร่างกายใช้ต่อวัน (BMR)</p>
    <div class="pick" style="margin-top:18px">${[['m', 'ชาย'], ['f', 'หญิง']].map(([v, l]) => `<button type="button" data-k="sex" data-v="${v}" aria-pressed="${d.sex === v}">${l}</button>`).join('')}</div>
    <label class="f" style="margin-top:20px;text-align:center">อายุ<div class="big-in"><input id="ob-age" type="number" inputmode="numeric" min="13" max="100" value="${d.age}"><span>ปี</span></div></label>`;
  if (st === 'body2') body = `<h1>ส่วนสูงและน้ำหนัก</h1><p class="mute">น้ำหนักตอนนี้ (ตอนเช้าหลังเข้าห้องน้ำจะแม่นที่สุด)</p>
    <div class="big-in"><input id="ob-h" type="number" inputmode="decimal" value="${d.height}"><span>ซม.</span></div>
    <div class="big-in"><input id="ob-w" type="number" inputmode="decimal" step="0.1" value="${d.weight}"><span>กก.</span></div>
    <p class="mute sm" style="text-align:center">BMI ${bmi.toFixed(1)} · ${bmiLabel(bmi)} (เกณฑ์คนเอเชีย)</p>`;
  if (st === 'goal') {
    const noLose = bmi < 18.5 || d.age < 18;
    body = `<h1>เป้าหมายของคุณ</h1>
    <div class="pick" style="margin-top:18px">
      <button type="button" data-k="goal" data-v="lose" aria-pressed="${d.goal === 'lose'}" ${noLose ? 'disabled' : ''}>ลดน้ำหนัก<small>${noLose ? (d.age < 18 ? 'อายุต่ำกว่า 18 ปี ควรปรึกษาแพทย์ก่อนลดน้ำหนัก' : 'BMI อยู่ในเกณฑ์น้ำหนักน้อยแล้ว') : 'กินน้อยกว่าที่ใช้เล็กน้อยอย่างปลอดภัย'}</small></button>
      <button type="button" data-k="goal" data-v="maintain" aria-pressed="${d.goal === 'maintain'}">รักษาน้ำหนัก<small>กินให้สมดุล ดูแลคุณภาพอาหาร</small></button>
      <button type="button" data-k="goal" data-v="gain" aria-pressed="${d.goal === 'gain'}">เพิ่มน้ำหนัก / สร้างกล้าม<small>กินมากกว่าที่ใช้เล็กน้อย โปรตีนสูง</small></button>
    </div>
    ${d.goal && d.goal !== 'maintain' ? `<label class="f" style="margin-top:20px;text-align:center">น้ำหนักเป้าหมาย<div class="big-in"><input id="ob-t" type="number" inputmode="decimal" step="0.5" value="${d.target}"><span>กก.</span></div></label>
      <p class="mute sm" style="text-align:center">BMI ที่เป้าหมาย ${(d.target / (d.height / 100) ** 2).toFixed(1)} ${d.target / (d.height / 100) ** 2 < 18.5 ? '· ต่ำกว่าเกณฑ์ ลองตั้งให้สูงขึ้น' : ''}</p>` : ''}`;
  }
  if (st === 'pace') {
    const opts = d.goal === 'lose' ? [[0.25, 'ค่อยเป็นค่อยไป', 'ทำได้ยาวๆ หิวน้อย'], [0.5, 'แนะนำ', 'สมดุลระหว่างความเร็วกับความยั่งยืน'], [0.75, 'เร็ว', 'ต้องมีวินัยสูง']] : [[0.25, 'ค่อยเป็นค่อยไป', 'เพิ่มกล้าม ไขมันขึ้นน้อย'], [0.5, 'เร็ว', 'น้ำหนักขึ้นไวขึ้น']];
    const capped = d.weight * 0.01;
    body = `<h1>เร็วแค่ไหนดี</h1><p class="mute">${d.goal === 'lose' ? 'ลด' : 'เพิ่ม'}สัปดาห์ละ</p><div class="pick" style="margin-top:14px">${opts.map(([v, l, s]) => {
      const wk = Math.abs(d.weight - d.target) / Math.min(v, capped), date = new Date(Date.now() + wk * 7 * 864e5);
      return `<button type="button" data-k="pace" data-v="${v}" aria-pressed="${d.pace === v}"><span class="num" style="font-size:22px;min-width:70px">${v} กก.</span><span>${l}<small>${s} · ถึงเป้าราว ${date.toLocaleDateString('th-TH', { month: 'short', year: 'numeric' })}</small></span></button>`; }).join('')}</div>
      ${capped < 0.75 && d.goal === 'lose' ? `<p class="mute sm">เพื่อความปลอดภัย แอปจะจำกัดไม่เกิน ${capped.toFixed(2)} กก./สัปดาห์ (1% ของน้ำหนักตัว)</p>` : ''}`;
  }
  if (st === 'act') body = `<h1>ในหนึ่งสัปดาห์ คุณขยับแค่ไหน</h1><div class="pick" style="margin-top:14px">${ACT.map(([v, l, s]) => `<button type="button" data-k="act" data-v="${v}" aria-pressed="${d.act === v}">${l}<small>${s}</small></button>`).join('')}</div>`;
  if (st === 'ai') body = `<h1>เชื่อม AI ของคุณ</h1><p class="mute">แอปใช้ Gemini ของ Google ด้วย API key ของคุณเอง ฟรี และ key เก็บอยู่ในเครื่องนี้เท่านั้น</p>
    <ol class="steps-list"><li>เปิด <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> แล้วล็อกอิน Gmail</li><li>กด <b>Create API key</b> แล้วคัดลอก (ขึ้นต้นด้วย AIza…)</li><li>กลับมาวางในช่องด้านล่าง</li></ol>
    <label class="f" style="margin-top:16px">Gemini API key<div class="keybox"><input id="ob-key" type="password" autocomplete="off" spellcheck="false" placeholder="AIza…" value="${esc(d.apiKey || '')}"><button class="btn line" type="button" id="ob-test">ทดสอบ</button></div></label>
    <div id="ob-kr" style="margin-top:10px"></div><p class="mute xs" style="margin-top:12px">ข้ามไปก่อนได้ ใส่ทีหลังที่ โปรไฟล์ → AI ของฉัน (ระหว่างนี้ใช้ค้นหา/บาร์โค้ด/กรอกเองได้)</p>`;
  if (st === 'done') {
    const P = { ...d }, pl = plan(P, d.weight);
    const wk = d.goal === 'maintain' || !pl.actualPace ? 0 : Math.abs(d.weight - d.target) / pl.actualPace;
    body = `<h1>แผนของ${esc(d.name || 'คุณ')}พร้อมแล้ว</h1><p class="mute">ปรับได้ทุกเมื่อที่หน้าโปรไฟล์</p>
      <div class="card" style="text-align:center;margin-top:14px"><div class="mute">แคลอรี่ต่อวัน</div><div class="num" style="font-size:56px;color:var(--brand)">${fmt(pl.kcal)}</div>
      <div class="mute sm">ร่างกายใช้ราว ${fmt(pl.tdee)} kcal/วัน${pl.kcal !== Math.round(pl.tdee / 10) * 10 ? ` · ${pl.kcal < pl.tdee ? 'ขาด' : 'เกิน'} ${fmt(Math.abs(pl.tdee - pl.kcal))} kcal` : ''}</div></div>
      <div class="plan" style="margin-top:12px;grid-template-columns:repeat(3,minmax(0,1fr))">${[['โปรตีน', pl.p, 'var(--pro)'], ['คาร์บ', pl.c, 'var(--carb)'], ['ไขมัน', pl.f, 'var(--fat)']].map(([l, v, col]) => `<div><div class="sm" style="color:${col};font-weight:600">${l}</div><div class="num">${v} ก.</div></div>`).join('')}</div>
      ${wk ? `<p style="margin-top:14px">ถ้าทำตามนี้ จะถึง <b>${d.target} กก.</b> ราว <b>${new Date(Date.now() + wk * 7 * 864e5).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' })}</b></p>` : ''}
      ${pl.floored ? `<div class="note" style="margin-top:12px">เป้าถูกตั้งไว้ที่ขั้นต่ำ ${fmt(pl.kcal)} kcal เพื่อความปลอดภัย ถ้าต้องการกินน้อยกว่านี้ควรอยู่ในการดูแลของแพทย์หรือนักโภชนาการ</div>` : ''}
      ${pl.minor ? `<div class="note" style="margin-top:12px">สำหรับวัยรุ่น แอปจะไม่ตั้งเป้าให้กินขาด เน้นกินให้พอและหลากหลาย</div>` : ''}`;
  }
  $('#view').innerHTML = `<div class="ob"><div class="prog"><i style="width:${(OB.step + 1) / steps.length * 100}%"></i></div><div class="body">${body}</div>
    <div class="foot">${OB.step ? `<button class="btn line" id="ob-back" aria-label="ย้อนกลับ">${icon('left')}</button>` : (OB.edit ? `<button class="btn line" id="ob-cancel">ยกเลิก</button>` : '')}
    <button class="btn ${st === 'done' || st === 'welcome' ? 'shine' : 'pri'}" id="ob-next" ${nextOk ? '' : 'disabled'}>${st === 'done' ? 'เริ่มใช้งาน' : st === 'welcome' ? 'เริ่มกันเลย' : st === 'ai' && !d.apiKey ? 'ข้ามไปก่อน' : 'ถัดไป'}</button></div></div>`;
  const num = (id, k) => { const el = $(id); if (el) el.addEventListener('input', () => { d[k] = parseFloat(el.value) || 0; const b = $('#ob-next'); if (b) b.disabled = !1; }); };
  num('#ob-age', 'age'); num('#ob-h', 'height'); num('#ob-w', 'weight'); num('#ob-t', 'target');
  $('#ob-name')?.addEventListener('input', e => d.name = e.target.value.trim());
  $('#ob-join')?.addEventListener('click', () => joinSheet(true));
  $('#ob-av')?.addEventListener('change', async e => { const a = await pickAvatar(e.target.files[0]); if (a) { d.avatar = a; renderOnboarding(); } });
  $('#ob-key')?.addEventListener('input', e => { d.apiKey = e.target.value.trim(); $('#ob-next').textContent = d.apiKey ? 'ถัดไป' : 'ข้ามไปก่อน'; });
  $('#ob-test')?.addEventListener('click', () => testKeyUI(d.apiKey, $('#ob-kr')));
  $$('.pick button').forEach(b => b.addEventListener('click', () => { const k = b.dataset.k; d[k] = ['pace', 'act'].includes(k) ? +b.dataset.v : b.dataset.v; if (k === 'goal' && b.dataset.v !== 'maintain' && (d.goal === 'lose' ? d.target >= d.weight : d.target <= d.weight)) d.target = Math.round(d.weight + (d.goal === 'lose' ? -5 : 4)); renderOnboarding(); }));
  $('#ob-back')?.addEventListener('click', () => { OB.step--; renderOnboarding(); });
  $('#ob-cancel')?.addEventListener('click', () => { OB = null; location.hash = '#profile'; route(); });
  $('#ob-next').addEventListener('click', () => {
    // ตรวจค่าที่พิมพ์อีกครั้งก่อนไปต่อ
    const ok = { body1: d.sex && d.age >= 13 && d.age <= 100, body2: d.height >= 120 && d.height <= 230 && d.weight >= 30 && d.weight <= 300 }[st];
    if (ok === false) { toast(st === 'body1' ? 'เลือกเพศ และใส่อายุ 13–100 ปี' : 'ตรวจส่วนสูง (120–230) และน้ำหนัก (30–300)'); return; }
    if (st === 'goal' && !nextOkGoal(d)) { toast('เลือกเป้าหมาย และตั้งน้ำหนักเป้าหมายให้สอดคล้อง'); return; }
    if (st !== 'done') { OB.step++; renderOnboarding(); window.scrollTo(0, 0); return; }
    const first = !S.profile;
    if (d.apiKey) S.settings.apiKey = d.apiKey;
    S.profile = { avatar: d.avatar || '', name: d.name, sex: d.sex, age: d.age, height: d.height, weight: first ? d.weight : S.profile.weight, target: d.target, goal: d.goal, pace: d.pace, act: d.act, start: S.profile?.start || TODAY() };
    if (first || curWeight() !== d.weight) logWeight(d.weight, TODAY());
    save(); OB = null; location.hash = first ? '#home' : '#profile'; route();
    if (first) toast('เริ่มกันเลย! กด + เพื่อบันทึกมื้อแรก');
  });
}
const nextOkGoal = d => !!d.goal && (d.goal === 'maintain' || (d.target > 25 && (d.goal === 'lose' ? d.target < d.weight : d.target > d.weight)));
const bmiLabel = b => b < 18.5 ? 'น้ำหนักน้อย' : b < 23 ? 'ปกติ' : b < 25 ? 'ท้วม' : b < 30 ? 'อ้วนระดับ 1' : 'อ้วนระดับ 2';
function logWeight(kg, d = TODAY()) {
  S.weights = S.weights.filter(w => w.d !== d); S.weights.push({ d, kg: r1(kg) }); S.weights.sort((a, b) => a.d < b.d ? -1 : 1); save();
}

// ================= water =================
const wlog = d => { S.wlog ||= {}; if (!S.wlog[d] && S.water?.[d]) S.wlog[d] = [{ id: uid(), t: fromKey(d).getTime() + 12 * 36e5, ml: S.water[d] }]; return S.wlog[d] || []; };
const waterOf = d => wlog(d).reduce((a, x) => a + x.ml, 0);
function dropSVG(level) {
  const y = (1 - clamp(level, 0, 1)) * 100;
  return `<span class="pdrop" aria-hidden="true"><span class="pfill"><span class="plvl" style="transform:translateY(${y}%)">
    <svg viewBox="0 0 200 20" preserveAspectRatio="none" class="pwave w2"><path d="M0 10Q25 0 50 10T100 10T150 10T200 10V20H0Z"/></svg>
    <svg viewBox="0 0 200 20" preserveAspectRatio="none" class="pwave w1"><path d="M0 10Q25 2 50 10T100 10T150 10T200 10V20H0Z"/></svg><i></i></span></span>
    <img src="water-drop.png" alt="" draggable="false"></span>`;
}
function renderWaterFab() {
  let fab = $('#waterFab');
  const show = !!S.profile && !$('#tabbar').hidden;
  if (!fab) { fab = document.createElement('button'); fab.id = 'waterFab'; fab.className = 'water-fab'; fab.type = 'button'; document.body.appendChild(fab); dragFab(fab); }
  fab.hidden = !show; if (!show) return;
  const d = TODAY(), w = waterOf(d), goal = plan().water;
  fab.setAttribute('aria-label', `ดื่มน้ำ ${fmt(w)} จาก ${fmt(goal)} มล. (ลากเพื่อย้ายตำแหน่ง)`);
  fab.innerHTML = dropSVG(w / goal) + `<span class="water-pct">${Math.min(100, Math.round(w / goal * 100))}%</span>`;
  placeFab(fab);
}
// ตำแหน่งปุ่มน้ำ เก็บเป็นสัดส่วนของจอ (ใช้ได้ทุกขนาดจอ)
function placeFab(fab) {
  const pos = S.settings.waterPos, W = innerWidth, H = innerHeight, sz = 64;
  if (!pos) { fab.style.left = ''; fab.style.top = ''; fab.style.bottom = ''; return; }
  fab.style.left = clamp(pos.x * W - sz / 2, 6, W - sz - 6) + 'px';
  fab.style.top = clamp(pos.y * H - sz / 2, 6, H - sz - 6) + 'px';
  fab.style.bottom = 'auto';
}
addEventListener('resize', () => { const f = $('#waterFab'); if (f) placeFab(f); });
// แตะ = เปิด, แตะแล้วลาก = ย้ายตำแหน่ง (ตามนิ้วแบบลื่นๆ ด้วย requestAnimationFrame)
function dragFab(fab) {
  let id = null, sx = 0, sy = 0, ox = 0, oy = 0, dragging = false, raf = 0, nx = 0, ny = 0;
  const SZ = 64, M = 6;
  fab.addEventListener('contextmenu', e => e.preventDefault());
  fab.addEventListener('pointerdown', e => {
    id = e.pointerId; sx = e.clientX; sy = e.clientY; dragging = false;
    const r = fab.getBoundingClientRect(); ox = e.clientX - r.left; oy = e.clientY - r.top;
    try { fab.setPointerCapture(id); } catch {}
  });
  const paint = () => { raf = 0; fab.style.left = nx + 'px'; fab.style.top = ny + 'px'; fab.style.bottom = 'auto'; };
  fab.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    if (!dragging) { if (Math.hypot(e.clientX - sx, e.clientY - sy) < 6) return; dragging = true; fab.classList.add('dragging'); }
    e.preventDefault();
    nx = clamp(e.clientX - ox, M, innerWidth - SZ - M); ny = clamp(e.clientY - oy, M + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t')) || 0), innerHeight - SZ - M);
    if (!raf) raf = requestAnimationFrame(paint);
  });
  const end = e => {
    if (e.pointerId !== id) return; id = null;
    if (!dragging) { if (e.type === 'pointerup') openWater(); return; }
    dragging = false; fab.classList.remove('dragging');
    S.settings.waterPos = { x: (nx + SZ / 2) / innerWidth, y: (ny + SZ / 2) / innerHeight }; save();
  };
  fab.addEventListener('pointerup', end); fab.addEventListener('pointercancel', end);
}
function openWater() {
  const d = TODAY(), goal = plan().water;
  $('#waterPop')?.remove();
  const pop = document.createElement('div'); pop.id = 'waterPop'; pop.className = 'water-pop-bg';
  const draw = (anim) => {
    const w = waterOf(d), list = wlog(d).slice().sort((a, b) => b.t - a.t);
    pop.innerHTML = `<div class="water-pop" role="dialog" aria-modal="true" aria-label="ดื่มน้ำ">
      <div class="row sp"><h2 style="font-size:19px">ดื่มน้ำวันนี้</h2><button class="icon-btn" id="wpClose" aria-label="ปิด">${icon('close')}</button></div>
      <div class="water-big ${anim ? 'splash' : ''}">${dropSVG(w / goal)}<div class="water-num"><span class="num" data-tick="${w}" data-key="water">${fmt(w)}</span><small>/ ${fmt(goal)} มล.</small></div></div>
      <div class="mute sm" style="text-align:center;margin-top:-4px">${w >= goal ? '🎉 ครบเป้าแล้ว เก่งมาก!' : `อีก ${fmt(goal - w)} มล. (ราว ${Math.ceil((goal - w) / 250)} แก้ว)`}</div>
      <div class="water-add">${[[150, 'แก้วเล็ก'], [250, '1 แก้ว'], [500, 'ขวด'], [750, 'ขวดใหญ่']].map(([ml, l]) => `<button class="btn line" data-ml="${ml}"><b>+${ml}</b><span class="xs mute">${l}</span></button>`).join('')}</div>
      <form class="row" id="wpF" style="margin-top:8px"><input id="wpIn" type="number" inputmode="numeric" min="10" max="3000" placeholder="ใส่เอง (มล.)"><button class="btn pri">เพิ่ม</button></form>
      ${list.length ? `<div class="water-log">${list.slice(0, 12).map(x => `<div class="row sp"><span class="sm">${new Date(x.t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} · <b>${fmt(x.ml)} มล.</b></span><button class="icon-btn" data-wdel="${x.id}" aria-label="ลบ">${icon('trash')}</button></div>`).join('')}</div>` : ''}
    </div>`;
    ticks(pop);
    $('#wpClose', pop).onclick = close;
    $$('[data-ml]', pop).forEach(b => b.onclick = () => add(+b.dataset.ml));
    $('#wpF', pop).onsubmit = e => { e.preventDefault(); const v = +$('#wpIn', pop).value; if (v >= 10 && v <= 3000) add(v); };
    $$('[data-wdel]', pop).forEach(b => b.onclick = () => { S.wlog[d] = wlog(d).filter(x => x.id !== b.dataset.wdel); S.water[d] = waterOf(d); save(); draw(); renderWaterFab(); });
  };
  const add = ml => {
    wlog(d); (S.wlog[d] ||= []).push({ id: uid(), t: Date.now(), ml }); S.water[d] = waterOf(d); save();
    draw(true); renderWaterFab(); const f = $('#waterFab'); f.classList.remove('bump'); void f.offsetWidth; f.classList.add('bump');
    if (navigator.vibrate) navigator.vibrate(20);
  };
  const close = () => { pop.classList.add('out'); setTimeout(() => pop.remove(), 180); };
  pop.addEventListener('click', e => { if (e.target === pop) close(); });
  document.body.appendChild(pop); draw();
  // วางป้อปอัพใกล้ปุ่มน้ำ
  const r = $('#waterFab')?.getBoundingClientRect(), box = $('.water-pop', pop);
  if (r && box) {
    const left = r.left + r.width / 2 < innerWidth / 2, above = r.top > innerHeight / 2;
    const bw = box.offsetWidth;
    box.style.left = clamp(left ? r.left : r.right - bw, 10, Math.max(10, innerWidth - bw - 10)) + 'px'; box.style.right = 'auto';
    box.style.top = above ? 'auto' : Math.min(r.bottom + 10, innerHeight - box.offsetHeight - 10) + 'px';
    box.style.bottom = above ? Math.max(10, innerHeight - r.top + 10) + 'px' : 'auto';
    box.style.transformOrigin = `${left ? 'left' : 'right'} ${above ? 'bottom' : 'top'}`;
  }
}

// ================= home =================
const thumbCache = {};
async function fillThumbs(root) {
  for (const el of $$('[data-photo]', root)) {
    const k = el.dataset.photo;
    if (!(k in thumbCache)) thumbCache[k] = await IDB.get(k);
    if (thumbCache[k]) { el.style.backgroundImage = `url("${thumbCache[k]}")`; el.innerHTML = ''; }
  }
}
function ringSVG(frac, over, size = 220, sw = 18) {
  const r = (size - sw) / 2, C = 2 * Math.PI * r, f = clamp(frac, 0, 1);
  return `<svg viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--card2)" stroke-width="${sw}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${over ? 'var(--warn)' : 'var(--brand)'}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${C * f} ${C}" style="transition:stroke-dasharray .6s"/></svg>`;
}
function renderHome() {
  const k = viewDate, pl = plan(), tot = dayTotals(k), ex = burned(k), budget = pl.kcal + (S.settings.exerciseBack ? ex : 0);
  const left = budget - tot.kcal, st = streak(), entries = S.log[k] || [];
  const macro = (l, v, t, col) => `<div class="mac"><div class="lbl"><i style="background:${col}"></i><span>${l}</span></div><div class="val">${fmt(v)}<small> / ${t} ก.</small></div><div class="bar"><i style="width:${clamp(v / t * 100, 0, 100)}%;background:${v > t * 1.15 ? 'var(--warn)' : col}"></i></div></div>`;
  const groups = {};
  for (const e of entries) ((groups[e.meal] ||= {})[e.gid] ||= []).push(e);
  $('#view').innerHTML = `<div class="fade-in">
  <div class="top"><a href="#profile" aria-label="โปรไฟล์">${avatarHTML()}</a><div class="hello"><div class="eyebrow">${greet()}${S.profile.name ? ' ' + esc(S.profile.name) : ''}</div><h1>${k === TODAY() ? 'วันนี้กินอะไรดี' : esc(thDate(k))}</h1></div>
    ${st ? `<span class="streak" title="บันทึกต่อเนื่อง">${icon('flame')}${st} วัน</span>` : ''}</div>
  <div class="datebar"><button class="icon-btn" id="dPrev" aria-label="วันก่อนหน้า">${icon('left')}</button><b>${esc(thDate(k, { weekday: 'short', day: 'numeric', month: 'short' }))}${k === TODAY() ? '' : ' · ' + fromKey(k).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}</b><button class="icon-btn" id="dNext" aria-label="วันถัดไป" ${k >= TODAY() ? 'disabled style="opacity:.3"' : ''}>${icon('right')}</button></div>
  <section class="card hero beam">
    <div class="ring">${ringSVG(tot.kcal / budget, left < 0)}<div class="c"><div class="mute sm">${left >= 0 ? 'กินได้อีก' : 'เกินเป้า'}</div><div class="num ${left < 0 ? 'over' : ''}" data-tick="${Math.round(Math.abs(left))}" data-key="left">${fmt(Math.abs(left))}</div><div class="mute sm">kcal</div></div></div>
    <div class="trio"><div><div class="mute xs">เป้าหมาย</div><div class="num">${fmt(pl.kcal)}</div></div><div><div class="mute xs">กินแล้ว</div><div class="num" data-tick="${Math.round(tot.kcal)}" data-key="eat">${fmt(tot.kcal)}</div></div><div><div class="mute xs">ออกกำลัง</div><div class="num">${ex ? '+' + fmt(ex) : '0'}</div></div></div>
  </section>
  <section class="card" style="margin-top:14px">
    <div class="macros">${macro('โปรตีน', tot.p, pl.p, 'var(--pro)')}${macro('คาร์บ', tot.c, pl.c, 'var(--carb)')}${macro('ไขมัน', tot.f, pl.f, 'var(--fat)')}</div>
    ${insightsHTML(k, pl, tot, budget)}
    <div class="micro"><span>ใยอาหาร ${fmt(tot.fib)}/${pl.fib} ก.</span><span class="${tot.sug > pl.sug ? 'hi' : ''}">น้ำตาล ${fmt(tot.sug)}/${pl.sug} ก.</span><span class="${tot.na > pl.na ? 'hi' : ''}">โซเดียม ${fmt(tot.na)}/${fmt(pl.na)} มก.</span></div>
  </section>
  ${MEAL_ORDER.map(m => { const gs = groups[m] || {}, list = Object.values(gs), mk = list.flat().reduce((a, e) => a + e.kcal, 0);
    const del = DELMODE === m && list.length;
    return `<section class="card meal ${del ? 'deleting' : ''}" style="margin-top:14px"><div class="row sp"><div><h3>${MEALS[m]}</h3>${mk ? `<div class="mute sm">${fmt(mk)} kcal</div>` : ''}</div>
      <div class="row" style="gap:2px">${list.length ? `<button class="icon-btn del-toggle ${del ? 'on' : ''}" data-delm="${m}" aria-pressed="${!!del}" aria-label="${del ? 'เสร็จ' : 'ลบรายการใน' + MEALS[m]}">${del ? icon('check') : icon('trash')}</button>` : ''}<button class="icon-btn add" data-add="${m}" aria-label="เพิ่ม${MEALS[m]}">${icon('plus')}</button></div></div>
    ${list.length ? list.map(g => { const t = sumNut(g), nm = g[0].gname || g.map(e => e.name).join(' + '), note = g.find(e => e.note)?.note;
      return `<div class="entry-row"><button class="entry" data-gid="${g[0].gid}"><span class="thumb" ${g[0].photo ? `data-photo="${g[0].gid}"` : ''}>${icon(g[0].src === 'ai' ? 'sparkle' : g[0].src === 'barcode' ? 'barcode' : 'bolt')}</span><span class="nm"><b>${esc(nm)}</b><span class="mute xs">${g.length > 1 ? g.length + ' รายการ · ' : ''}P ${fmt(t.p)} · C ${fmt(t.c)} · F ${fmt(t.f)}</span>${note ? `<span class="note-line">💬 ${esc(note)}</span>` : ''}</span><span class="k">${fmt(t.kcal)}</span></button>${del ? `<button class="icon-btn entry-del" data-delg="${g[0].gid}" aria-label="ลบ ${esc(nm)}">${icon('trash')}</button>` : ''}</div>`; }).join('')
      : `<div class="empty-meal">ยังไม่มีรายการ</div>`}</section>`; }).join('')}
  <section class="card" style="margin-top:14px"><div class="row sp"><h3 style="font-size:17px">${icon('run')} ออกกำลังกาย</h3><button class="icon-btn add" id="exAdd" aria-label="เพิ่มการออกกำลังกาย" style="color:var(--brand)">${icon('plus')}</button></div>
    ${(S.ex[k] || []).map(x => `<div class="row sp" style="padding:8px 0;border-top:1px solid var(--line)"><span>${esc(x.name)} <span class="mute sm">${x.min} นาที</span></span><span class="row"><b class="num">+${fmt(x.kcal)}</b><button class="icon-btn" data-exdel="${x.id}" aria-label="ลบ">${icon('trash')}</button></span></div>`).join('') || '<div class="empty-meal">ยังไม่มี</div>'}
    ${S.settings.exerciseBack ? '' : '<div class="mute xs" style="margin-top:6px">ไม่นำแคลอรี่ที่เผาผลาญมาบวกเพิ่มในงบ (เปลี่ยนได้ที่โปรไฟล์)</div>'}</section></div>`;
  ticks($('#view'));
  $('#dPrev').onclick = () => { viewDate = addDays(viewDate, -1); rerender(); };
  $('#dNext').onclick = () => { if (viewDate < TODAY()) { viewDate = addDays(viewDate, 1); rerender(); } };
  $$('[data-add]').forEach(b => b.onclick = () => { DELMODE = null; openAdd({ meal: b.dataset.add }); });
  $$('[data-delm]').forEach(b => b.onclick = () => { DELMODE = DELMODE === b.dataset.delm ? null : b.dataset.delm; rerender(); });
  $$('[data-delg]').forEach(b => b.onclick = e => { e.stopPropagation(); removeGroupUndo(k, b.dataset.delg); });
  $$('[data-gid]').forEach(b => b.onclick = () => { if (DELMODE) return; openEditGroup(k, b.dataset.gid); });
  $('#exAdd').onclick = openExercise;
  $('#sugBtn')?.addEventListener('click', () => openSuggest(budget - tot.kcal, pl, tot));
  $$('[data-exdel]').forEach(b => b.onclick = () => { S.ex[k] = S.ex[k].filter(x => x.id !== b.dataset.exdel); save(); rerender(); });
  fillThumbs($('#view'));
}
let DELMODE = null;
function removeGroupUndo(d, gid) {
  const gone = (S.log[d] || []).filter(e => e.gid === gid); if (!gone.length) return;
  S.log[d] = S.log[d].filter(e => e.gid !== gid); save();
  if (!S.log[d].some(e => e.meal === DELMODE)) DELMODE = null;
  rerender();
  let undone = false;
  toastAction(`ลบ "${gone[0].gname || gone[0].name}" แล้ว`, 'เลิกทำ', () => { undone = true; S.log[d] = (S.log[d] || []).concat(gone); save(); rerender(); });
  setTimeout(() => { if (!undone) { IDB.del(gid); IDB.del(gid + ':big'); } }, 7000);
}
function toastAction(msg, label, fn, ms = 6000) {
  const el = document.createElement('div'); el.className = 'toast toast-act';
  el.innerHTML = `<span>${esc(msg)}</span><button type="button">${esc(label)}</button>`;
  el.querySelector('button').onclick = () => { fn(); el.remove(); };
  $('#toastRoot').replaceChildren(el); setTimeout(() => el.remove(), ms);
}
// ---------- ผู้ช่วยอัจฉริยะ (คิดในเครื่อง ไม่ใช้โควตา AI) ----------
function insightsHTML(k, pl, tot, budget) {
  if (k !== TODAY()) return '';
  const h = new Date().getHours() + new Date().getMinutes() / 60, left = budget - tot.kcal, out = [];
  const dayFrac = clamp((h - 7) / 14, 0, 1);
  if (left < -50) out.push(['warn', `เกินเป้า ${fmt(-left)} kcal — ไม่เป็นไร พรุ่งนี้เริ่มใหม่ หรือเดินเร็ว 30 นาทีช่วยได้ราว ${fmt(3.3 * curWeight() * 0.5)} kcal`]);
  else if (h >= 15 && tot.p < pl.p * 0.55) out.push(['pro', `โปรตีนยังขาด ${fmt(pl.p - tot.p)} ก. มื้อถัดไปเน้นอกไก่ ไข่ ปลา หรือเต้าหู้`]);
  else if (h >= 17 && left > 250) out.push(['ok', `เหลือ ${fmt(left)} kcal สำหรับมื้อเย็น`]);
  else if (h < 10.5 && !(S.log[k] || []).some(e => e.meal === 'b')) out.push(['ok', 'ยังไม่ได้บันทึกมื้อเช้า กินเช้าช่วยให้ไม่หิวจัดตอนกลางวัน']);
  if (tot.na > pl.na * 0.85) out.push(['warn', `โซเดียม ${fmt(tot.na)} มก. ใกล้/เกินเป้า ลดน้ำซุป น้ำจิ้ม และของหมักดอง`]);
  if (tot.sug > pl.sug) out.push(['warn', `น้ำตาลวันนี้ ${fmt(tot.sug)} ก. เกินที่แนะนำ ลองสั่งหวานน้อย`]);
  const w = waterOf(k);
  if (dayFrac > 0.3 && w < pl.water * dayFrac * 0.6) out.push(['water', `ดื่มน้ำ ${fmt(w)} มล. น้อยกว่าที่ควรในตอนนี้ (~${fmt(Math.round(pl.water * dayFrac / 50) * 50)})`]);
  const week = Array.from({ length: 7 }, (_, i) => dayTotals(addDays(k, -i - 1)).kcal).filter(x => x > 0);
  if (!out.length && week.length >= 4) { const avg = week.reduce((a, b) => a + b) / week.length, diff = avg - pl.kcal; out.push(['ok', Math.abs(diff) < 150 ? `7 วันที่ผ่านมาเฉลี่ย ${fmt(avg)} kcal ตรงเป้ามาก 👏` : `7 วันที่ผ่านมาเฉลี่ย ${fmt(avg)} kcal (${diff > 0 ? 'เกิน' : 'ต่ำกว่า'}เป้า ${fmt(Math.abs(diff))})`]); }
  const show = left > 150 && h >= 10;
  if (!out.length && !show) return '';
  return `<div class="insights">${out.slice(0, 2).map(([t, m]) => `<div class="ins ${t}">${icon(t === 'water' ? 'drop' : t === 'warn' ? 'bolt' : 'sparkle')}<span>${esc(m)}</span></div>`).join('')}
    ${show ? `<button class="btn line full" id="sugBtn" style="min-height:40px;margin-top:8px;font-size:14px">${icon('sparkle')} แนะนำเมนูที่พอดีกับที่เหลือ ${fmt(left)} kcal</button>` : ''}</div>`;
}
function openSuggest(left, pl, tot) {
  const gapP = Math.max(0, pl.p - tot.p), naHigh = tot.na > pl.na * 0.7, meal = mealOf(Date.now());
  const mealCats = meal === 's' ? ['ผลไม้', 'ของหวาน', 'เครื่องดื่ม', 'สากล'] : null;
  const freq = new Set(frequentFor(meal, 15).map(o => learnKey(o.name)));
  const target = meal === 's' ? Math.min(left, 250) : Math.min(left, pl.kcal * 0.4);
  const scored = DB.filter(f => f.kcal > 40 && f.kcal <= left * 0.95 && f.cat !== 'เครื่องดื่ม' || (meal === 's' && f.kcal <= left && f.kcal > 20)).filter(f => !mealCats || mealCats.includes(f.cat))
    .map(f => { let sc = -Math.abs(f.kcal - target) / Math.max(target, 1); sc += gapP > 20 ? (f.p * 4 / Math.max(f.kcal, 1)) * 2 : 0; if (naHigh) sc -= f.na / 3000; if (freq.has(learnKey(f.name))) sc += 0.4; return { f, sc }; })
    .sort((a, b) => b.sc - a.sc).slice(0, 8);
  ADD = { meal };
  ADD.sh = sheet('เมนูที่พอดีกับคุณตอนนี้', `<p class="sm mute" style="margin-top:0">เหลือ ${fmt(left)} kcal${gapP > 20 ? ` · โปรตีนยังขาด ${fmt(gapP)} ก. จึงเน้นเมนูโปรตีนสูง` : ''}${naHigh ? ' · เลี่ยงเมนูเค็ม' : ''}</p>
    <div class="card" style="padding:4px 14px">${scored.map(({ f }, i) => `<button class="res" data-sg="${i}"><span class="nm"><b>${esc(f.name)}</b><div class="mute xs">${esc(f.serving)} · P ${fmt(f.p)} C ${fmt(f.c)} F ${fmt(f.f)}${freq.has(learnKey(f.name)) ? ' · ⭐ คุณกินบ่อย' : ''}</div></span><span class="k">${fmt(f.kcal)}</span></button>`).join('') || '<p class="mute">ไม่มีเมนูที่พอดี</p>'}</div>`);
  $$('[data-sg]', ADD.sh.body).forEach(b => b.onclick = () => { const f = scored[+b.dataset.sg].f; openReview({ title: f.name, items: [itemFrom(f, 'db')], meal, src: 'db' }); });
}
function greet() { const h = new Date().getHours(); return h < 11 ? 'อรุณสวัสดิ์' : h < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น'; }

// ================= sheets =================
function sheet(title, html, onClose) {
  const root = $('#sheetRoot');
  root.innerHTML = `<div class="sheet-bg" id="sbg"><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="grab"></div><header><h2>${esc(title)}</h2><button class="icon-btn" id="sClose" aria-label="ปิด">${icon('close')}</button></header><div id="sBody">${html}</div></div></div>`;
  const close = () => { onClose?.(); root.innerHTML = ''; document.body.style.overflow = ''; };
  document.body.style.overflow = 'hidden';
  $('#sClose').onclick = close;
  $('#sbg').addEventListener('click', e => { if (e.target.id === 'sbg') close(); });
  return { body: $('#sBody'), close, setTitle: t => $('.sheet header h2').textContent = t };
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#sClose')) $('#sClose').click(); });

// ---------- add food ----------
let ADD = null;
$('#fab').onclick = () => openAdd({});
function openAdd({ meal, mode }) {
  const lastMode = (() => { try { return localStorage.getItem('imyang.mode'); } catch { return null; } })();
  ADD = { meal: meal || (viewDate === TODAY() ? mealOf(Date.now()) : 'l'), mode: mode || lastMode || 'photo', cat: 'ทั้งหมด', q: '' };
  ADD.sh = sheet('เพิ่มอาหาร', '', stopScanner);
  renderAdd();
}
const MODES = [['photo', 'camera', 'ถ่ายรูป'], ['text', 'text', 'พิมพ์บอก'], ['search', 'search', 'ค้นหา'], ['barcode', 'barcode', 'บาร์โค้ด'], ['quick', 'bolt', 'กรอกเอง']];
function renderAdd() {
  stopScanner();
  const b = ADD.sh.body, m = ADD.mode;
  try { localStorage.setItem('imyang.mode', m); } catch {}
  const noAI = !aiReady() && (m === 'photo' || m === 'text');
  const ap = ADD.appendTo, apK = ap ? Math.round(sumNut(ap.items.map(itemNut)).kcal) : 0;
  b.innerHTML = `${ap ? `<button class="append-bar" id="apBack">${icon('left')}<span><b>กลับไปที่มื้อนี้</b><small>${ap.items.length} รายการ · ${fmt(apK)} kcal · เลือกวิธีเพิ่มด้านล่าง</small></span></button>` : ''}<div class="modes">${MODES.map(([v, ic, l]) => `<button data-mode="${v}" aria-pressed="${v === m}">${icon(ic)}${l}</button>`).join('')}</div>
    ${quickPicksHTML(ADD.meal)}${noAI ? `<div class="note info" style="margin-bottom:12px">ใส่ Gemini API key ของคุณก่อน (ฟรี ใช้เวลา 1 นาที) จึงจะถ่ายรูปให้ AI ได้ <button class="btn line" id="goAI" style="margin-top:10px;width:100%">${icon('key')} ใส่ API key</button></div>` : ''}<div id="addBody"></div>`;
  $$('[data-mode]', b).forEach(x => x.onclick = () => { ADD.mode = x.dataset.mode; renderAdd(); });
  $('#apBack')?.addEventListener('click', () => { stopScanner(); RV = ADD.appendTo; ADD.appendTo = null; ADD.sh.setTitle(RV.gid ? 'แก้ไขรายการ' : 'มื้อนี้'); renderReview(); });
  $$('[data-qp]', b).forEach(x => x.onclick = () => reuseGroup(QP[+x.dataset.qp]));
  $('#goAI')?.addEventListener('click', () => { ADD.sh.close(); openAISettings(); });
  ({ photo: addPhoto, text: addText, search: addSearch, barcode: addBarcode, quick: addQuick })[m]($('#addBody'));
}
function addPhoto(el) {
  el.innerHTML = `<div class="drop" id="drop"><div class="big">${icon('camera')}</div><b style="font-size:18px">ถ่ายรูปอาหารทั้งจาน</b>
    <p class="mute sm" style="margin:4px 0 16px">ถ่ายจากด้านบนหรือเฉียงเล็กน้อย ให้เห็นจาน/ช้อนเพื่อกะขนาด ใส่หลายจานในรูปเดียวได้</p>
    <div class="row wrap" style="justify-content:center"><label class="btn shine">${icon('camera')} ถ่ายรูป<input type="file" accept="image/*" capture="environment" hidden id="pCam"></label>
    <label class="btn line">${icon('image')} เลือกจากคลังภาพ<input type="file" accept="image/*" hidden id="pLib"></label></div></div>
    <div class="row" style="gap:8px;margin-top:14px;align-items:flex-end"><label class="f" style="flex:2">บอก AI เพิ่ม (ไม่บังคับ)<input id="pHint" placeholder="เช่น ไม่กินหนัง, หวานน้อย, ร้านคลีน" maxlength="200"></label>
      <label class="f" style="flex:1">⚖️ ชั่งได้ (ก.)<input id="pW" type="number" inputmode="decimal" step="any" min="1" max="5000" placeholder="ไม่บังคับ"></label></div>`;
  const go = f => { if (!f || !f.type.startsWith('image/')) return; const w = +$('#pW').value || 0; runPhoto(f, [$('#pHint').value.trim(), w ? `Measured total weight of all food (without container): ${w} g` : ''].filter(Boolean).join('. '), { weighed: w }); };
  $('#pCam').onchange = e => go(e.target.files[0]); $('#pLib').onchange = e => go(e.target.files[0]);
  const d = $('#drop');
  d.ondragover = e => { e.preventDefault(); d.classList.add('on'); }; d.ondragleave = () => d.classList.remove('on');
  d.ondrop = e => { e.preventDefault(); d.classList.remove('on'); go(e.dataTransfer.files[0]); };
}
async function runPhoto(file, hint, opts = {}) {
  const bmp = await loadBitmap(file);
  const big = toJpeg(bmp, 1024, 0.85), thumb = toJpeg(bmp, 240, 0.75);
  const el = $('#addBody'), h = imgHash(bmp);
  const same = !opts.force && findSameImage(h);
  if (same?.es) {   // เคยบันทึกรูปนี้แล้ว → ใช้ค่าที่ยืนยันแล้ว
    const items = same.es.map(e => ({ name: e.name, sub: e.serving || '', g0: e.g0 || e.grams, g: e.grams, src: e.src, conf: e.conf ?? null, basis: e.basis || '', base: e.base || { kcal: e.kcal, p: e.p, c: e.c, f: e.f, fib: e.fib, sug: e.sug, na: e.na } }));
    openReview({ title: same.es[0].gname || same.es[0].name, items, photo: thumb, big, hash: h, meal: ADD.meal, src: 'ai', note: same.es.find(e => e.note)?.note || '',
      recalcInfo: `📸 รูปนี้เคยบันทึกแล้ว (${thDate(same.d)}) ใช้ค่าเดิมเพื่อให้ตัวเลขคงที่`, reanalyze: () => runPhoto(file, hint, { force: true }) });
    return;
  }
  if (same?.cached) { const r = smartItems(same.cached, opts.weighed); openReview({ title: same.cached.dish, items: r.items, photo: thumb, big, hash: h, meal: ADD.meal, assumptions: same.cached.assumptions, tip: same.cached.tip, src: 'ai', recalcInfo: '📸 รูปนี้เคยวิเคราะห์แล้ว ใช้ผลเดิม' + (r.info ? ' · ' + r.info : ''), reanalyze: () => runPhoto(file, hint, { force: true }) }); return; }
  const msgs = ['กำลังแยกอาหารในจาน…', 'กำลังกะปริมาณจากขนาดจาน…', 'กำลังคำนวณโปรตีน คาร์บ ไขมัน…', 'เกือบเสร็จแล้ว…'];
  el.innerHTML = `<div class="scan"><img src="${big}" alt="รูปอาหาร"><div class="msg" id="aiMsg">${msgs[0]}</div></div><div class="stack" style="margin-top:14px"><div class="skel" style="width:60%"></div><div class="skel"></div><div class="skel" style="width:80%"></div></div>`;
  let i = 0; const timer = setInterval(() => { const m = $('#aiMsg'); if (m) m.textContent = msgs[Math.min(++i, msgs.length - 1)]; }, 2200);
  try {
    const j = await analyze({ image: big.split(',')[1], hint });
    clearInterval(timer);
    if (j.is_food) { rememberAI('img:' + h, j); save(); }
    if (!j.is_food) { el.innerHTML = `<div class="scan still"><img src="${big}" alt=""></div><div class="note" style="margin-top:12px">ไม่เห็นอาหารในรูปนี้ ลองถ่ายใหม่ให้เห็นจานชัดๆ หรือ <a href="#" id="toText">พิมพ์บอกแทน</a></div>`; $('#toText').onclick = e => { e.preventDefault(); ADD.mode = 'text'; renderAdd(); }; return; }
    const r = smartItems(j, opts.weighed);
    openReview({ title: j.dish, items: r.items, photo: thumb, big, hash: h, meal: ADD.meal, assumptions: j.assumptions, tip: j.tip, src: 'ai', recalcInfo: r.info });
  } catch (e) {
    clearInterval(timer);
    el.innerHTML = `<div class="scan still"><img src="${big}" alt=""></div><div class="note" style="margin-top:12px">${esc(aiErrorText(e))}</div><div class="row" style="margin-top:12px"><button class="btn pri" id="retry">ลองใหม่</button><button class="btn line" id="toSearch">ค้นหาเมนูเอง</button></div>`;
    $('#retry').onclick = () => runPhoto(file, hint); $('#toSearch').onclick = () => { ADD.mode = 'search'; renderAdd(); };
  }
}
function addText(el, pre = '') {
  el.innerHTML = `<label class="f">เล่าให้ AI ฟังว่ากินอะไร ปริมาณเท่าไร<textarea id="tIn" placeholder="เช่น ข้าวมันไก่ต้ม 1 จาน ขอหนังน้อย กับน้ำซุป และชาไทยเย็นหวานน้อย 1 แก้ว" maxlength="600">${esc(pre)}</textarea></label>
    <div class="chips" style="margin-top:10px">${['กะเพราหมูสับไข่ดาว 1 จาน', 'ก๋วยเตี๋ยวเรือ 2 ชาม', 'ส้มตำไทย + ไก่ย่าง 1 ชิ้น + ข้าวเหนียว 1 ห่อ', 'ลาเต้เย็นหวานน้อย 22 oz'].map(s => `<button class="chip" data-s="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    <button class="btn shine full" id="tGo" style="margin-top:14px">${icon('sparkle')} ให้ AI คำนวณ</button><div id="tOut"></div>`;
  $$('[data-s]', el).forEach(c => c.onclick = () => { $('#tIn').value = c.dataset.s; });
  $('#tGo').onclick = async () => {
    const text = $('#tIn').value.trim(); if (!text) { $('#tIn').focus(); return; }
    $('#tGo').disabled = true; $('#tGo').innerHTML = 'กำลังคำนวณ…';
    $('#tOut').innerHTML = '<div class="stack" style="margin-top:16px"><div class="skel" style="width:60%"></div><div class="skel"></div><div class="skel" style="width:75%"></div></div>';
    try {
      const key = 'txt:' + text.toLowerCase().replace(/\s+/g, ' ').trim();
      const hit = (S.aiCache || []).find(x => x.k === key);
      const j = hit ? hit.j : await analyze({ text });
      if (!j.items.length) throw Object.assign(new Error('empty'), { code: 'empty' });
      if (!hit) { rememberAI(key, j); save(); }
      const r = smartItems(j);
      openReview({ title: j.dish, items: r.items, meal: ADD.meal, assumptions: j.assumptions, tip: j.tip, src: 'ai', text, recalcInfo: [hit ? 'เคยถามข้อความนี้แล้ว ใช้ผลเดิม' : '', r.info].filter(Boolean).join(' · ') });
    } catch (e) {
      $('#tOut').innerHTML = `<div class="note" style="margin-top:12px">${esc(aiErrorText(e))}</div>`;
      $('#tGo').disabled = false; $('#tGo').innerHTML = `${icon('sparkle')} ลองอีกครั้ง`;
    }
  };
}
// รูปประกอบในผลค้นหา: ใช้รูปที่ผู้ใช้เคยถ่ายเมนูนั้นเอง ไม่มีก็แสดงไอคอนหมวด
const CAT_IC = { 'ข้าวจานเดียว': '🍛', 'เส้น': '🍜', 'แกงและต้ม': '🥘', 'กับข้าว': '🍳', 'ของหวาน': '🍮', 'ผลไม้': '🍉', 'เครื่องดื่ม': '🥤', 'สากล': '🍔', 'เซเว่น': '🏪', 'ของฉัน': '⭐', 'ไก่': '🍗', 'สุขภาพ': '🥗' };
let PHIDX = null;
function photoIndex() {
  if (PHIDX) return PHIDX;
  PHIDX = {};
  Object.keys(S.log).sort().forEach(d => S.log[d].forEach(e => { if (!e.photo) return; [e.name, e.gname].filter(Boolean).forEach(n => { PHIDX[n.trim().toLowerCase()] = e.gid; }); }));
  return PHIDX;
}
function foodRow(f, i) {
  const fav = S.favs.some(x => x.name === f.name), ph = photoIndex()[f.name.trim().toLowerCase()];
  return `<div class="row"><button class="res" data-i="${i}"><span class="fthumb" ${ph ? `data-photo="${ph}"` : ''}>${CAT_IC[f.cat] || '🍽️'}</span><span class="nm"><b>${esc(f.name)}</b>${f.src7 ? `<span class="tag ${f.src7 === 'label' ? 'ok' : ''}">${f.src7 === 'label' ? 'ฉลาก' : '~ประมาณ'}</span>` : ''}<div class="mute xs">${esc(f.serving || '')}${f.g ? ` · ${fmt(f.g)} ก.` : ''} · P ${fmt(f.p)} C ${fmt(f.c)} F ${fmt(f.f)}</div></span><span class="k">${fmt(f.kcal)}</span></button><button class="icon-btn star ${fav ? 'on' : ''}" data-fav="${i}" aria-label="${fav ? 'เอาออกจาก' : 'เพิ่มเป็น'}เมนูโปรด">${icon('star')}</button></div>`;
}
function toggleFav(f) {
  const i = S.favs.findIndex(x => x.name === f.name);
  if (i >= 0) S.favs.splice(i, 1); else S.favs.unshift({ name: f.name, serving: f.serving, g: f.g, kcal: f.kcal, p: f.p, c: f.c, f: f.f, fib: f.fib || 0, na: f.na || 0, sug: f.sug || 0 });
  save();
}
function addSearch(el) {
  PHIDX = null;
  el.innerHTML = `<input id="sq" type="search" placeholder="ค้นหา เช่น กะเพรา, ก๋วยเตี๋ยว, pizza" value="${esc(ADD.q)}" autocomplete="off">
    <div class="chips" style="margin:10px 0 4px">${CATS.map(c => `<button class="chip" data-cat="${esc(c)}" aria-pressed="${c === ADD.cat}">${esc(c)}</button>`).join('')}</div><div id="sres"></div>`;
  const draw = () => {
    const q = ADD.q.trim().toLowerCase();
    const pool = [...S.mine.map(x => ({ ...x, kw: x.name.toLowerCase(), cat: 'ของฉัน' })), ...DB];
    const score = f => { const n = f.name.toLowerCase(); return n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : 3; };
    const list = pool.filter(f => (ADD.cat === 'ทั้งหมด' || f.cat === ADD.cat) && (!q || q.split(/\s+/).every(w => f.kw.includes(w)))).sort((a, b) => q ? score(a) - score(b) : 0).slice(0, 60);
    $('#sres').innerHTML = (list.length ? `<div class="card" style="padding:6px 14px;margin-top:8px">${list.map(foodRow).join('')}</div>` : `<p class="mute" style="margin-top:12px">ไม่เจอ "${esc(ADD.q)}" ในฐานข้อมูล</p>`) +
      (q ? `<button class="btn line full" id="askAI" style="margin-top:12px">${icon('sparkle')} ให้ AI คำนวณ "${esc(ADD.q.trim())}"</button>` : '');
    fillThumbs($('#sres'));
    $$('#sres [data-i]').forEach(b => b.onclick = () => { const f = list[+b.dataset.i]; openReview({ title: f.name, items: [itemFrom(f, 'db')], meal: ADD.meal, src: 'db' }); });
    $$('#sres [data-fav]').forEach(b => b.onclick = () => { toggleFav(list[+b.dataset.fav]); draw(); });
    $('#askAI')?.addEventListener('click', () => { ADD.mode = 'text'; renderAdd(); addText($('#addBody'), ADD.q.trim()); });
  };
  $('#sq').oninput = e => { ADD.q = e.target.value; draw(); };
  $$('[data-cat]', el).forEach(c => c.onclick = () => { ADD.cat = c.dataset.cat; $$('[data-cat]', el).forEach(x => x.setAttribute('aria-pressed', x === c)); draw(); });
  draw();
  if (matchMedia('(hover:hover)').matches) $('#sq').focus();
}
function addQuick(el) {
  let per = 'total', unit = 'ก.';
  el.innerHTML = `<form id="qf" class="stack"><label class="f">ชื่ออาหาร<input id="qn" required maxlength="60" placeholder="เช่น โปรตีนเชค, ขนมที่ออฟฟิศ"></label>
    <div class="row" style="gap:8px;align-items:flex-end"><label class="f" style="flex:1">ปริมาณที่กิน<input id="qg" type="number" step="any" inputmode="decimal" min="1" max="5000" placeholder="เช่น 250"></label>
      <div class="seg" id="qu" style="flex:none;width:120px">${['ก.', 'มล.'].map(u => `<button type="button" data-u="${u}" aria-pressed="${u === unit}">${u}</button>`).join('')}</div></div>
    <div><div class="eyebrow" style="margin-bottom:6px">ค่าที่กรอกด้านล่างเป็น</div><div class="seg" id="qper"><button type="button" data-p="total" aria-pressed="true">ของปริมาณนี้ทั้งหมด</button><button type="button" data-p="100" aria-pressed="false">ต่อ 100 (ตามฉลาก)</button></div></div>
    <label class="f"><span id="qkL">แคลอรี่ (kcal)</span><input id="qk" type="number" step="any" inputmode="decimal" min="0" max="5000" required></label>
    <div class="row" style="gap:8px"><label class="f" style="flex:1">โปรตีน ก.<input id="qp" type="number" step="any" inputmode="decimal" min="0"></label><label class="f" style="flex:1">คาร์บ ก.<input id="qc" type="number" step="any" inputmode="decimal" min="0"></label><label class="f" style="flex:1">ไขมัน ก.<input id="qfat" type="number" step="any" inputmode="decimal" min="0"></label></div>
    <div class="note info" id="qprev" hidden></div>
    <label class="row" style="gap:10px"><span class="switch"><input type="checkbox" id="qsave"><i></i></span><span>บันทึกเป็น "เมนูของฉัน" ไว้ใช้ครั้งหน้า</span></label>
    <button class="btn pri full">ต่อไป</button></form>`;
  const num = id => +$(id).value || 0;
  const preview = () => {
    const g = num('#qg'), k = num('#qk');
    $('#qkL').textContent = per === '100' ? `แคลอรี่ต่อ 100 ${unit} (kcal)` : 'แคลอรี่ (kcal)';
    const box = $('#qprev');
    if (per === '100' && g && k) { const f = g / 100; box.hidden = false; box.textContent = `${fmt(g)} ${unit} = ${fmt(k * f)} kcal · P ${fmt(num('#qp') * f, 1)} · C ${fmt(num('#qc') * f, 1)} · F ${fmt(num('#qfat') * f, 1)}`; }
    else box.hidden = true;
  };
  $$('#qu [data-u]', el).forEach(b => b.onclick = () => { unit = b.dataset.u; $$('#qu [data-u]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); preview(); });
  $$('#qper [data-p]', el).forEach(b => b.onclick = () => { per = b.dataset.p; $$('#qper [data-p]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); preview(); });
  ['#qg', '#qk', '#qp', '#qc', '#qfat'].forEach(id => $(id).addEventListener('input', preview));
  $('#qf').onsubmit = e => {
    e.preventDefault();
    const g = num('#qg');
    if (per === '100' && !g) { toast('ใส่ปริมาณที่กินด้วย เพื่อคำนวณจากค่าต่อ 100'); $('#qg').focus(); return; }
    const ref = per === '100' ? 100 : (g || 100);
    const f = { name: $('#qn').value.trim(), serving: g ? `${fmt(g)} ${unit}` : '1 ส่วน', g: ref, kcal: num('#qk'), p: num('#qp'), c: num('#qc'), f: num('#qfat'), fib: 0, na: 0, sug: 0 };
    if (S.mine && $('#qsave').checked) { S.mine = S.mine.filter(x => x.name !== f.name); S.mine.unshift({ ...f, id: 'my' + uid(), ...(per === '100' ? { serving: `ต่อ 100 ${unit}` } : {}) }); save(); }
    const it = itemFrom(f, 'quick'); if (g) it.g = g; it.sub = f.serving; if (unit === 'มล.') it.unit = 'มล.';
    openReview({ title: f.name, items: [it], meal: ADD.meal, src: 'quick' });
  };
}

// ---------- เมนูที่กินบ่อยในมื้อนี้ ----------
let QP = [];
function frequentFor(meal, n = 6) {
  const by = {}, cut = addDays(TODAY(), -45);
  for (const [d, es] of Object.entries(S.log)) {
    if (d < cut) continue;
    const gs = {}; for (const e of es) (gs[e.gid] ||= []).push(e);
    for (const g of Object.values(gs)) {
      const name = g[0].gname || g[0].name, k = learnKey(name);
      const o = by[k] ||= { name, n: 0, same: 0, last: '', g, d };
      o.n++; if (g[0].meal === meal) o.same++; if (d >= o.last) { o.last = d; o.g = g; o.d = d; }
    }
  }
  return Object.values(by).map(o => ({ ...o, score: o.same * 2 + o.n + (o.last >= addDays(TODAY(), -3) ? 1 : 0) })).sort((a, b) => b.score - a.score).slice(0, n);
}
function quickPicksHTML(meal) {
  QP = frequentFor(meal); if (!QP.length) return '';
  return `<div class="eyebrow" style="margin:-4px 0 6px">⚡ กินบ่อยช่วง${MEALS[meal].replace('มื้อ', '')}</div><div class="chips" style="margin-bottom:14px">${QP.map((o, i) => `<button class="chip qp" data-qp="${i}">${esc(o.name)} <span class="mute">${fmt(o.g.reduce((a, e) => a + e.kcal, 0))}</span></button>`).join('')}</div>`;
}
function reuseGroup(o) {
  if (!o) return;
  const items = o.g.map(e => ({ name: e.name, sub: e.serving || '', g0: e.g0 || e.grams || 100, g: e.grams || 100, src: e.src === 'ai' ? 'ai-reuse' : e.src, conf: null, basis: '', base: e.base || { kcal: e.kcal, p: e.p, c: e.c, f: e.f, fib: e.fib, sug: e.sug, na: e.na } }));
  if (!o.g[0].base) items.forEach(i => { i.g0 = i.g; });
  openReview({ title: o.name, items, meal: ADD.meal, src: 'recent' });
  if (o.g[0].photo) IDB.get(o.g[0].gid).then(p => { if (p && RV) { RV.photo = p; RV.photoShared = true; renderReview(); } });
}

// ---------- barcode ----------
let scanner = null;
function stopScanner() {
  if (!scanner) return;
  try { scanner.stream?.getTracks().forEach(t => t.stop()); scanner.reader?.reset(); } catch {}
  cancelAnimationFrame(scanner.raf); scanner = null;
}
function addBarcode(el) {
  el.innerHTML = `<div class="scan" id="bcBox"><video id="bcV" playsinline muted></video><div class="frame"></div><div class="msg" id="bcMsg">เล็งบาร์โค้ดให้อยู่ในกรอบ</div></div>
    <form id="bcF" class="row" style="margin-top:12px"><input id="bcIn" inputmode="numeric" pattern="[0-9]{6,14}" placeholder="หรือพิมพ์เลขบาร์โค้ด"><button class="btn pri">ค้นหา</button></form>
    <p class="mute xs">ข้อมูลจาก Open Food Facts (ฐานข้อมูลเปิด) สินค้าไทยบางรายการอาจยังไม่มี</p><div id="bcOut"></div>`;
  $('#bcF').onsubmit = e => { e.preventDefault(); const c = $('#bcIn').value.replace(/\D/g, ''); if (c.length >= 6) lookupBarcode(c); };
  startScanner();
}
async function startScanner() {
  const v = $('#bcV'), msg = t => { const m = $('#bcMsg'); if (m) m.textContent = t; };
  const found = code => { stopScanner(); $('#bcBox')?.classList.add('still'); if (navigator.vibrate) navigator.vibrate(60); lookupBarcode(code); };
  try {
    if ('BarcodeDetector' in window) {
      const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] });
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      scanner = { stream }; v.srcObject = stream; await v.play();
      const tick = async () => { if (!scanner) return; try { const r = await det.detect(v); if (r[0]) return found(r[0].rawValue); } catch {} scanner && (scanner.raf = requestAnimationFrame(tick)); };
      tick();
    } else {
      if (!window.ZXing) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
      const reader = new ZXing.BrowserMultiFormatReader(); scanner = { reader };
      await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, v, r => { if (r && scanner) found(r.getText()); });
    }
  } catch { msg('เปิดกล้องไม่ได้ — พิมพ์เลขบาร์โค้ดด้านล่างแทน'); $('#bcBox')?.classList.add('still'); }
}
async function lookupBarcode(code) {
  const out = $('#bcOut'); if (!out) return;
  out.innerHTML = '<div class="stack" style="margin-top:12px"><div class="skel"></div><div class="skel" style="width:70%"></div></div>';
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_th,product_name_en,brands,nutriments,serving_size,serving_quantity,quantity`);
    const j = await r.json();
    if (j.status !== 1 || !j.product) throw new Error('nf');
    const p = j.product, n = p.nutriments || {};
    const kcal100 = n['energy-kcal_100g'] ?? (n['energy_100g'] ? n['energy_100g'] / 4.184 : null);
    if (kcal100 == null) throw new Error('nonut');
    const g = Number(p.serving_quantity) || 100;
    const f = { name: [p.product_name_th || p.product_name || p.product_name_en, p.brands?.split(',')[0]].filter(Boolean).join(' · ') || 'สินค้า ' + code,
      serving: p.serving_size ? `1 หน่วยบริโภค (${p.serving_size})` : '100 ก.', g: 100,
      kcal: kcal100, p: n.proteins_100g || 0, c: n.carbohydrates_100g || 0, f: n.fat_100g || 0, fib: n.fiber_100g || 0, sug: n.sugars_100g || 0, na: (n.sodium_100g || 0) * 1000 };
    const it = itemFrom(f, 'barcode'); it.g = g; it.sub = f.serving;
    openReview({ title: f.name, items: [it], meal: ADD.meal, src: 'barcode' });
  } catch (e) {
    out.innerHTML = `<div class="note" style="margin-top:12px">${e.message === 'nf' ? `ไม่พบสินค้า ${esc(code)} ในฐานข้อมูล` : e.message === 'nonut' ? 'สินค้านี้ยังไม่มีข้อมูลโภชนาการ' : 'ค้นหาไม่สำเร็จ ตรวจอินเทอร์เน็ต'} — ลองถ่ายรูปฉลากโภชนาการ หรือกรอกเองได้</div>
      <div class="row" style="margin-top:10px"><button class="btn line" id="bcAgain">สแกนใหม่</button><button class="btn line" id="bcQuick">กรอกเอง</button></div>`;
    $('#bcAgain').onclick = () => { ADD.mode = 'barcode'; renderAdd(); }; $('#bcQuick').onclick = () => { ADD.mode = 'quick'; renderAdd(); };
  }
}

// ---------- review / edit ----------
let RV = null;
function openReview(o) {
  stopScanner();
  if (ADD?.appendTo) {   // กำลังเพิ่มรายการเข้ามื้อเดิม → รวมเข้าด้วยกัน
    const base = ADD.appendTo; ADD.appendTo = null;
    base.items = base.items.concat(o.items || []);
    if (!base.photo && o.photo) { base.photo = o.photo; base.big = o.big; base.hash = o.hash; }
    else if (o.photo) (base.extraPhotos ||= []).push(o.photo);
    if (o.assumptions?.length) base.assumptions = (base.assumptions || []).concat(o.assumptions);
    if (!base.tip && o.tip) base.tip = o.tip;
    if (o.src === 'ai' && base.src !== 'ai') base.src = 'mixed';
    if (!base.titleEdited) base.title = [...new Set(base.items.map(i => i.name))].slice(0, 3).join(' + ') + (base.items.length > 3 ? ` +${base.items.length - 3}` : '');
    base.recalcInfo = `เพิ่ม ${o.items?.length || 0} รายการแล้ว · ตอนนี้มี ${base.items.length} รายการในมื้อนี้`;
    base.reanalyze = null; RV = base; ADD.sh.setTitle(RV.gid ? 'แก้ไขรายการ' : 'มื้อนี้'); renderReview();
    ADD.sh.body.parentElement.scrollTo?.({ top: 0 });
    return;
  }
  RV = Object.assign({ meal: 'l', assumptions: [], tip: '', date: viewDate }, o);
  if (!ADD?.sh || !$('#sBody')) ADD = { sh: sheet('ตรวจสอบก่อนบันทึก', '') }; else ADD.sh.setTitle(RV.gid ? 'แก้ไขรายการ' : 'ตรวจสอบก่อนบันทึก');
  renderReview();
}
function confColor(c) { return c >= 0.75 ? 'var(--ok)' : c >= 0.5 ? 'var(--carb)' : 'var(--warn)'; }
function renderReview() {
  const b = ADD.sh.body, nut = RV.items.map(itemNut), t = sumNut(nut);
  const ai = RV.items.filter(i => i.conf != null), conf = ai.length ? ai.reduce((a, i, k) => a + i.conf * (itemNut(i).kcal + 1), 0) / ai.reduce((a, i) => a + itemNut(i).kcal + 1, 0) : null;
  const tc = t.p * 4 + t.c * 4 + t.f * 9 || 1;
  b.innerHTML = `${RV.big || RV.photo ? `<img class="rv-photo" src="${RV.big || RV.photo}" alt="รูปอาหาร">` : `<label class="addpic">📷 เพิ่มรูปประกอบ <span class="mute xs">ครั้งหน้าค้นหาเมนูนี้จะเห็นรูปนี้</span><input type="file" accept="image/*" id="rvPic" hidden></label>`}
  <div class="rv-head" style="margin-top:14px"><div style="flex:1"><input class="rv-title" id="rvT" value="${esc(RV.title)}" aria-label="ชื่อมื้อ" maxlength="80">
    ${conf != null ? `<span class="conf"><i style="background:${confColor(conf)}"></i>AI มั่นใจ${conf >= 0.75 ? 'สูง' : conf >= 0.5 ? 'ปานกลาง' : 'ต่ำ'} ${Math.round(conf * 100)}%</span>` : ''}</div>
    <div style="text-align:right"><div class="num">${fmt(t.kcal)}</div><div class="mute sm">kcal</div></div></div>
  <div class="split" aria-hidden="true"><i style="width:${t.p * 4 / tc * 100}%;background:var(--pro)"></i><i style="width:${t.c * 4 / tc * 100}%;background:var(--carb)"></i><i style="width:${t.f * 9 / tc * 100}%;background:var(--fat)"></i></div>
  <div class="pm" style="font-size:14px"><span class="p">โปรตีน <b>${fmt(t.p, 1)}</b> ก.</span><span class="c">คาร์บ <b>${fmt(t.c, 1)}</b> ก.</span><span class="f">ไขมัน <b>${fmt(t.f, 1)}</b> ก.</span><span>ใยอาหาร ${fmt(t.fib, 1)} ก.</span>${t.sug ? `<span>น้ำตาล ${fmt(t.sug, 1)} ก.</span>` : ''}${t.na ? `<span>โซเดียม ${fmt(t.na)} มก.</span>` : ''}</div>
  ${RV.items.length > 1 || RV.src === 'ai' ? `<div class="row wrap" style="margin-top:12px;gap:6px"><span class="mute sm">กินไปจริง</span>${[[0.25, '¼'], [0.5, '½'], [0.75, '¾'], [1, 'ทั้งหมด']].map(([v, l]) => `<button class="chip" data-por="${v}">${l}</button>`).join('')}</div>` : ''}
  <div class="weigh"><span>⚖️ ชั่งได้จริง</span><input id="rvW" type="number" inputmode="decimal" step="any" min="1" placeholder="${fmt(RV.items.filter(i => i.unit !== 'ส่วน').reduce((a, i) => a + i.g, 0))}"><span class="mute sm">ก.</span><button class="btn line" id="rvWgo">ปรับ</button></div>
  <section class="card" style="margin-top:10px;padding:4px 16px">${RV.items.map((it, i) => { const n = nut[i];
    return `<div class="item"><div class="nmr"><input value="${esc(it.name)}" data-nm="${i}" aria-label="ชื่อรายการ" maxlength="60"><span class="k">${fmt(n.kcal)} kcal</span><button class="icon-btn" data-rm="${i}" aria-label="ลบรายการ">${icon('trash')}</button></div>
      ${it.sub ? `<div class="mute xs">${esc(it.sub)}</div>` : ''}
      <div class="step"><button data-st="${i}" data-d="-1" aria-label="ลดปริมาณ">${icon('minus')}</button><input type="number" inputmode="decimal" min="1" value="${it.unit === 'ส่วน' ? it.g : Math.round(it.g)}" step="any" data-g="${i}" aria-label="${it.unit || 'กรัม'}"><span class="mute sm">${it.unit || 'กรัม'}</span><button data-st="${i}" data-d="1" aria-label="เพิ่มปริมาณ">${icon('plus')}</button>
        ${it.src === 'db' && it.g0 ? `<span class="mute sm" style="margin-left:auto">${fmt(it.g / it.g0, 2)} ส่วน</span>` : ''}</div>
      <div class="pm"><span class="p">P ${fmt(n.p, 1)}</span><span class="c">C ${fmt(n.c, 1)}</span><span class="f">F ${fmt(n.f, 1)}</span>${it.conf != null ? `<span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${confColor(it.conf)}"></i> ${Math.round(it.conf * 100)}%</span>` : ''}</div>
      ${it.basis ? `<div class="basis">${esc(it.basis)}</div>` : ''}</div>`; }).join('') || '<p class="mute">ไม่มีรายการ</p>'}</section>
  <div class="add-more"><div class="eyebrow">เพิ่มอาหารอื่นในมื้อเดียวกัน</div><div class="add-more-row">${MODES.map(([v, ic, l]) => `<button data-more="${v}">${icon(ic)}<span>${l}</span></button>`).join('')}</div></div>
  ${RV.assumptions?.length || RV.tip ? `<details class="card" style="margin-top:12px"><summary style="cursor:pointer;font-weight:600">AI คิดจากอะไร</summary><ul class="sm" style="padding-left:18px">${RV.assumptions.map(a => `<li>${esc(a)}</li>`).join('')}</ul>${RV.tip ? `<p class="sm" style="margin:6px 0 0">💡 ${esc(RV.tip)}</p>` : ''}</details>` : ''}
  <section class="card comment-card" style="margin-top:12px"><label class="f" for="rvNote">💬 คอมเมนต์ / สิ่งที่ไม่ตรง</label>
    <textarea id="rvNote" maxlength="300" placeholder="เช่น ข้าวแค่ครึ่งจาน, ไม่กินหนัง, ชาเย็นหวานน้อย, จริงๆ เป็นข้าวผัดปู">${esc(RV.note || '')}</textarea>
    <div class="row" style="margin-top:10px;gap:8px">${aiReady() ? `<button class="btn shine" id="rvRe" style="flex:1">${icon('sparkle')} ให้ AI คำนวณใหม่</button>` : `<span class="mute xs" style="flex:1">ใส่ AI ก่อนจึงจะคำนวณใหม่จากคอมเมนต์ได้ — คอมเมนต์ยังบันทึกไว้ได้</span>`}</div>
    ${RV.recalcInfo ? `<div class="note ok" style="margin-top:10px">${esc(RV.recalcInfo)}${RV.reanalyze ? ` <button class="btn line" id="rvFresh" style="min-height:34px;padding:4px 12px;margin-top:8px;font-size:13px">วิเคราะห์ใหม่ด้วย AI</button>` : ''}</div>` : ''}</section>
  <div style="margin-top:16px"><div class="mute sm" style="margin-bottom:6px">มื้อ · ${esc(thDate(RV.date))}</div><div class="seg">${MEAL_ORDER.map(m => `<button data-meal="${m}" aria-pressed="${RV.meal === m}">${MEALS[m].replace('มื้อ', '')}</button>`).join('')}</div></div>
  <div class="sticky-save"><button class="btn shine full" id="rvSave" ${RV.items.length ? '' : 'disabled'}>${icon('check')} ${RV.gid ? 'บันทึกการแก้ไข' : 'บันทึก'} · ${fmt(t.kcal)} kcal</button>
    ${RV.gid ? `<button class="btn ghost full" id="rvDel" style="color:var(--warn);margin-top:6px">${icon('trash')} ลบมื้อนี้</button>` : ''}</div>`;
  const upd = () => renderReview();
  $('#rvT').oninput = e => { RV.title = e.target.value; RV.titleEdited = true; };
  $$('[data-nm]', b).forEach(x => x.oninput = () => RV.items[+x.dataset.nm].name = x.value);
  $$('[data-g]', b).forEach(x => x.onchange = () => { const v = parseFloat(x.value); if (v > 0) { RV.items[+x.dataset.g].g = clamp(v, RV.items[+x.dataset.g].unit === 'ส่วน' ? 0.25 : 1, 5000); upd(); } });
  $$('[data-st]', b).forEach(x => x.onclick = () => { const it = RV.items[+x.dataset.st], step = it.unit === 'ส่วน' ? 0.5 : it.g >= 200 ? 25 : it.g >= 50 ? 10 : 5; it.g = clamp(Math.round((it.g + step * +x.dataset.d) / step) * step, step, 5000); upd(); });
  $$('[data-rm]', b).forEach(x => x.onclick = () => { RV.items.splice(+x.dataset.rm, 1); upd(); });
  $$('[data-por]', b).forEach(x => x.onclick = () => { const k = +x.dataset.por; RV.items.forEach(it => it.g = Math.max(1, Math.round((RV.full?.[RV.items.indexOf(it)] ?? it.g0) * k))); upd(); });
  $$('[data-meal]', b).forEach(x => x.onclick = () => { RV.meal = x.dataset.meal; $$('[data-meal]', b).forEach(y => y.setAttribute('aria-pressed', y === x)); });
  $$('[data-more]', b).forEach(x => x.onclick = () => addMore(x.dataset.more));
  $('#rvWgo').onclick = () => { const w = +$('#rvW').value; if (!(w > 0)) { $('#rvW').focus(); return; } if (scaleToWeight(RV.items, w)) { RV.recalcInfo = `⚖️ ปรับทุกรายการให้รวม ${fmt(w, 1)} ก. ตามที่ชั่งได้ (สัดส่วนเดิม)`; upd(); } };
  $('#rvNote').oninput = e => RV.note = e.target.value;
  $('#rvPic')?.addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; try { const img = await loadBitmap(f); const n = $('#rvNote')?.value; if (n != null) RV.note = n; RV.photo = toJpeg(img, 240, 0.8); RV.big = toJpeg(img, 1024, 0.82); RV.photoShared = true; RV.bigNew = true; renderReview(); } catch { toast('เปิดรูปไม่ได้'); } });
  $('#rvFresh')?.addEventListener('click', () => { const f = RV.reanalyze; RV = null; ADD.mode = 'photo'; renderAdd(); f(); });
  $('#rvRe')?.addEventListener('click', async () => {
    const note = $('#rvNote').value.trim(); RV.note = note;
    if (!note) { $('#rvNote').focus(); toast('พิมพ์คอมเมนต์ก่อน ว่าอะไรไม่ตรง'); return; }
    const btn = $('#rvRe'); btn.disabled = true; btn.innerHTML = 'กำลังคำนวณใหม่…';
    const before = Math.round(sumNut(RV.items.map(itemNut)).kcal);
    const current = RV.items.map(it => `${it.name} ${Math.round(it.g)} g`).join(', ');
    const hint = `Current estimate: ${current}. User correction (apply it, keep items they did not mention): ${note}`;
    try {
      const j = await analyze(RV.big ? { image: RV.big.split(',')[1], hint } : { text: (RV.text ? RV.text + '. ' : '') + current, hint: note });
      if (!j.items?.length) throw Object.assign(new Error('empty'), { code: 'empty' });
      const after = j.items.reduce((a, i) => a + i.kcal, 0);
      Object.assign(RV, { title: j.dish || RV.title, items: itemsFromAI(j), assumptions: j.assumptions, tip: j.tip, src: 'ai', recalcInfo: `คำนวณใหม่แล้ว: ${fmt(before)} → ${fmt(after)} kcal` }); upd();
    } catch (e) { toast(aiErrorText(e)); btn.disabled = false; btn.innerHTML = `${icon('sparkle')} ให้ AI คำนวณใหม่`; }
  });
  $('#rvSave').onclick = saveReview;
  $('#rvDel')?.addEventListener('click', () => { if ($('#rvDel').dataset.sure) { deleteGroup(RV.date, RV.gid); ADD.sh.close(); rerender(); toast('ลบแล้ว'); } else { $('#rvDel').dataset.sure = 1; $('#rvDel').textContent = 'แตะอีกครั้งเพื่อยืนยันการลบ'; } });
}
function addMore(mode) {
  const nm = $('#rvNote'); if (nm) RV.note = nm.value;
  ADD.appendTo = RV; ADD.mode = mode; ADD.meal = RV.meal; ADD.cat ||= 'ทั้งหมด'; ADD.q ||= '';
  ADD.sh.setTitle('เพิ่มเข้ามื้อนี้'); renderAdd(); ADD.sh.body.parentElement.scrollTo?.({ top: 0 });
}
function pickExtra() {
  const b = ADD.sh.body; let q = '';
  b.innerHTML = `<button class="btn ghost" id="pxBack">${icon('left')} กลับ</button><input id="pxQ" type="search" placeholder="ค้นหาเมนูที่จะเพิ่ม" style="margin-top:8px"><div id="pxR"></div>`;
  const draw = () => {
    const ql = q.toLowerCase(), list = [...S.mine.map(x => ({ ...x, kw: x.name.toLowerCase() })), ...DB].filter(f => !ql || ql.split(/\s+/).every(w => f.kw.includes(w))).slice(0, 40);
    $('#pxR').innerHTML = `<div class="card" style="padding:6px 14px;margin-top:8px">${list.map((f, i) => `<button class="res" data-i="${i}"><span class="nm"><b>${esc(f.name)}</b><div class="mute xs">${esc(f.serving)}</div></span><span class="k">${fmt(f.kcal)}</span></button>`).join('') || '<p class="mute">ไม่พบ</p>'}</div>`;
    $$('#pxR [data-i]').forEach(x => x.onclick = () => { RV.items.push(itemFrom(list[+x.dataset.i], 'db')); renderReview(); });
  };
  $('#pxQ').oninput = e => { q = e.target.value; draw(); }; $('#pxBack').onclick = renderReview; draw(); $('#pxQ').focus();
}
async function saveReview() {
  learnFrom(RV.items);
  const d = RV.date, gid = RV.gid || uid(), now = Date.now();
  const old = RV.gid ? (S.log[d] || []).filter(e => e.gid === gid) : [];
  const t0 = old[0]?.t || (d === TODAY() ? now : fromKey(d).getTime() + 12 * 36e5);
  S.log[d] = (S.log[d] || []).filter(e => e.gid !== gid);
  const title = RV.title.trim() || RV.items.map(i => i.name).join(' + ');
  RV.items.forEach((it, i) => {
    const n = itemNut(it);
    S.log[d].push({ id: uid(), gid, gname: RV.items.length > 1 ? title : '', t: t0 + i, meal: RV.meal, name: i === 0 && RV.items.length === 1 ? title : it.name, serving: it.sub, grams: Math.round(it.g), g0: it.g0, base: it.base,
      kcal: Math.round(n.kcal), p: r1(n.p), c: r1(n.c), f: r1(n.f), fib: r1(n.fib), sug: r1(n.sug), na: Math.round(n.na), src: it.src || RV.src, conf: it.conf, basis: it.basis, note: (RV.note || '').trim(), unit: it.unit, photo: !!RV.photo || !!old[0]?.photo });
  });
  if (RV.photo && (!RV.gid || RV.photoShared)) { await IDB.put(gid, RV.photo); thumbCache[gid] = RV.photo; }
  (RV.extraPhotos || []).forEach((ph, i) => IDB.put(`${gid}:x${i}`, ph));
  if (RV.big && (!RV.gid || RV.bigNew)) await IDB.put(gid + ':big', toSmaller(RV.big));
  if (RV.hash && !RV.gid) S.imgMem = [{ h: RV.hash, gid, d }, ...(S.imgMem || []).filter(m => m.gid !== gid)].slice(0, 300);
  PHIDX = null; save(); ADD.sh.close(); RV = null;
  if (location.hash !== '#home' && location.hash !== '') location.hash = '#home'; else rerender();
  toast('บันทึกแล้ว');
}
function openEditGroup(d, gid) {
  const es = (S.log[d] || []).filter(e => e.gid === gid); if (!es.length) return;
  ADD = { sh: sheet('แก้ไขรายการ', '') };
  const items = es.map(e => ({ name: e.name, unit: e.unit, sub: e.serving || '', g0: e.g0 || e.grams || 100, g: e.grams || e.g0 || 100, src: e.src, conf: e.conf ?? null, basis: e.basis || '',
    base: e.base || { kcal: e.kcal, p: e.p, c: e.c, f: e.f, fib: e.fib, sug: e.sug, na: e.na } }));
  if (!items.some(i => i.base && i.g0)) items.forEach(i => { i.g0 = i.g = i.g || 100; });
  RV = { gid, date: d, meal: es[0].meal, title: es[0].gname || es[0].name, items, assumptions: [], tip: '', photo: null, hadPhoto: !!es[0].photo, note: es.find(e => e.note)?.note || '' };
  renderReview();
  if (es[0].photo) Promise.all([IDB.get(gid), IDB.get(gid + ':big')]).then(([p, big]) => { if (RV?.gid === gid && (p || big)) { RV.photo = p; if (big) RV.big = big; const n = $('#rvNote')?.value; if (n != null) RV.note = n; renderReview(); } });
}
function deleteGroup(d, gid) { S.log[d] = (S.log[d] || []).filter(e => e.gid !== gid); IDB.del(gid); IDB.del(gid + ':big'); save(); }
const toSmaller = u => u; // รูปที่ส่งให้ AI ถูกย่อไว้แล้ว (1024px)

// ---------- exercise ----------
const EXS = [['เดินเร็ว', 4.3], ['วิ่งเหยาะ (8 กม./ชม.)', 8.3], ['วิ่ง (10 กม./ชม.)', 9.8], ['ปั่นจักรยาน', 7.5], ['ว่ายน้ำ', 6], ['เวทเทรนนิ่ง', 5], ['ฟุตบอล', 7], ['แบดมินตัน', 5.5], ['บาสเกตบอล', 6.5], ['เต้น/แอโรบิก', 7.3], ['โยคะ', 2.5], ['ปีนบันได', 8]];
function openExercise() {
  let sel = 0, min = 30;
  const sh = sheet('ออกกำลังกาย', '');
  const draw = () => {
    const kcal = Math.round(EXS[sel][1] * curWeight() * min / 60 - 1 * curWeight() * min / 60); // หักพลังงานขณะพัก (1 MET) ที่นับอยู่แล้ว
    sh.body.innerHTML = `<div class="chips" style="flex-wrap:wrap">${EXS.map(([n], i) => `<button class="chip" data-x="${i}" aria-pressed="${i === sel}">${n}</button>`).join('')}</div>
      <div class="big-in"><input id="exM" type="number" inputmode="numeric" value="${min}" min="1" max="600"><span>นาที</span></div>
      <div class="card" style="text-align:center"><div class="mute sm">เผาผลาญเพิ่มประมาณ</div><div class="num" style="font-size:40px;color:var(--pro)">${fmt(kcal)} kcal</div><div class="mute xs">คำนวณจากค่า MET × น้ำหนัก ${fmt(curWeight(), 1)} กก. (หักพลังงานขณะพักแล้ว)</div></div>
      <button class="btn pri full" id="exSave" style="margin-top:14px">บันทึก</button>`;
    $$('[data-x]', sh.body).forEach(b => b.onclick = () => { sel = +b.dataset.x; draw(); });
    $('#exM').onchange = e => { min = clamp(+e.target.value || 1, 1, 600); draw(); };
    $('#exSave').onclick = () => { (S.ex[viewDate] ||= []).push({ id: uid(), name: EXS[sel][0], min, kcal }); save(); sh.close(); rerender(); };
  };
  draw();
}

// ================= progress =================
function renderProgress() {
  const pl = plan(), P = S.profile, cw = curWeight(), sw = S.weights[0]?.kg ?? P.weight, t = TODAY();
  const ad = adaptiveTDEE();
  const days = Array.from({ length: 14 }, (_, i) => addDays(t, i - 13));
  const totals = days.map(dayTotals), logged = totals.filter(x => x.kcal > 0);
  const avg = k => logged.length ? logged.reduce((a, x) => a + x[k], 0) / logged.length : 0;
  const mx = Math.max(pl.kcal * 1.25, ...totals.map(x => x.kcal));
  const remain = P.goal === 'maintain' ? 0 : Math.abs(cw - P.target), wk = pl.actualPace ? remain / pl.actualPace : 0;
  const reached = P.goal === 'lose' ? cw <= P.target : P.goal === 'gain' ? cw >= P.target : false;
  const ac = avg('p') * 4 + avg('c') * 4 + avg('f') * 9 || 1;
  $('#view').innerHTML = `<div class="top"><div class="hello"><div class="eyebrow">ภาพรวม</div><h1>ความคืบหน้า</h1></div><a href="#profile">${avatarHTML()}</a></div>
  <section class="card"><div class="row sp"><h3 style="font-size:18px">น้ำหนัก</h3><button class="btn pri" id="wLog" style="min-height:40px;padding:6px 14px">${icon('scale')} บันทึก</button></div>
    <div class="kpis" style="margin-top:12px"><div><div class="mute xs">ตอนนี้</div><div class="num">${fmt(cw, 1)}</div></div><div><div class="mute xs">เปลี่ยนไป</div><div class="num" style="color:${(cw - sw) * (P.goal === 'gain' ? 1 : -1) >= 0 ? 'var(--ok)' : 'var(--warn)'}">${cw - sw > 0 ? '+' : ''}${fmt(cw - sw, 1)}</div></div><div><div class="mute xs">เป้าหมาย</div><div class="num">${P.goal === 'maintain' ? fmt(P.weight, 1) : fmt(P.target, 1)}</div></div></div>
    <div class="fig" id="wFig"></div>
    <p class="sm" style="margin:8px 0 0">${reached ? '🎉 ถึงเป้าหมายแล้ว! ลองตั้งเป้าใหม่ที่หน้าโปรไฟล์' : wk ? `อีก ${fmt(remain, 1)} กก. ถ้าทำตามแผน จะถึงเป้าราว <b>${new Date(Date.now() + wk * 7 * 864e5).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}</b>` : 'รักษาน้ำหนักให้อยู่ในช่วง ±1 กก.'}</p></section>
  <section class="card" style="margin-top:14px"><h3 style="font-size:18px">แคลอรี่ 14 วัน</h3>
    <div class="kpis" style="margin-top:10px"><div><div class="mute xs">เฉลี่ย/วัน</div><div class="num">${fmt(avg('kcal'))}</div></div><div><div class="mute xs">วันที่บันทึก</div><div class="num">${logged.length}/14</div></div><div><div class="mute xs">ต่อเนื่อง</div><div class="num">${streak()} วัน</div></div></div>
    <div class="bars">${days.map((k, i) => { const v = totals[i].kcal; return `<div class="b" title="${esc(thDate(k))}: ${fmt(v)} kcal"><i class="${!v ? 'none' : v > pl.kcal * 1.1 ? 'over' : ''}" style="height:${(v || mx * 0.02) / mx * 100}%"></i>${fromKey(k).getDate()}</div>`; }).join('')}<div class="goal" style="bottom:calc(${pl.kcal / mx * 100}% * (160 - 18) / 160 + 18px)"></div></div>
    <div class="mute xs" style="margin-top:6px">เส้นประ = เป้าหมาย ${fmt(pl.kcal)} kcal · สีส้ม = เกินเป้าเกิน 10%</div></section>
  <section class="card" style="margin-top:14px"><h3 style="font-size:18px">สัดส่วนสารอาหาร (เฉลี่ย)</h3>
    <div class="split"><i style="width:${avg('p') * 4 / ac * 100}%;background:var(--pro)"></i><i style="width:${avg('c') * 4 / ac * 100}%;background:var(--carb)"></i><i style="width:${avg('f') * 9 / ac * 100}%;background:var(--fat)"></i></div>
    <div class="pm" style="font-size:14px"><span class="p">โปรตีน ${fmt(avg('p'))}/${pl.p} ก.</span><span class="c">คาร์บ ${fmt(avg('c'))}/${pl.c} ก.</span><span class="f">ไขมัน ${fmt(avg('f'))}/${pl.f} ก.</span><span>ใยอาหาร ${fmt(avg('fib'))}/${pl.fib} ก.</span><span>โซเดียม ${fmt(avg('na'))} มก.</span></div></section>
  <section class="card" style="margin-top:14px"><h3 style="font-size:18px">การเผาผลาญจริงของคุณ</h3>
    ${ad?.ready ? `<p class="sm">จากที่กินเฉลี่ย ${fmt(ad.intake)} kcal (${ad.days} วัน) และน้ำหนักที่${ad.slopeWeek < 0 ? 'ลด' : 'เพิ่ม'} ${fmt(Math.abs(ad.slopeWeek), 2)} กก./สัปดาห์ ร่างกายคุณใช้จริงราว</p>
      <div class="num" style="font-size:36px">${fmt(ad.tdee)} kcal/วัน</div><p class="mute sm">สูตรประมาณไว้ ${fmt(bmrTdee())} kcal${S.override?.tdee ? ' · ตอนนี้ใช้ค่าจากข้อมูลจริงอยู่' : ''}</p>
      <div class="row wrap">${S.override?.tdee !== ad.tdee ? `<button class="btn pri" id="useAd">ปรับแผนตามค่านี้</button>` : ''}${S.override?.tdee ? `<button class="btn line" id="resetAd">กลับไปใช้สูตร</button>` : ''}</div>`
      : `<p class="sm mute">บันทึกอาหารให้ครบอย่างน้อย 10 วัน และชั่งน้ำหนัก 3 ครั้งขึ้นไปในช่วง 4 สัปดาห์ แอปจะคำนวณว่าร่างกายคุณใช้พลังงานจริงเท่าไร (แม่นกว่าสูตรทั่วไป)</p>
      <div class="bar"><i style="width:${Math.min(100, ((ad?.days || 0) / 10 * 50) + (Math.min(ad?.ws || 0, 3) / 3 * 50))}%;background:var(--pro)"></i></div><p class="mute xs">บันทึกครบ ${ad?.days || 0}/10 วัน · ชั่ง ${Math.min(ad?.ws || 0, 3)}/3 ครั้ง</p>`}</section>`;
  $('#wLog').onclick = openWeight;
  $('#useAd')?.addEventListener('click', () => { S.override = { ...(S.override || {}), tdee: ad.tdee }; save(); rerender(); toast('ปรับแผนแล้ว'); });
  $('#resetAd')?.addEventListener('click', () => { if (S.override) delete S.override.tdee; save(); rerender(); });
  drawWeight();
}
function bmrTdee() { const P = S.profile, w = curWeight(); return (10 * w + 6.25 * P.height - 5 * P.age + (P.sex === 'm' ? 5 : -161)) * P.act; }
let wObs;
function drawWeight() {
  const box = $('#wFig'); if (!box) return;
  const ws = S.weights.slice(-60), P = S.profile;
  const draw = () => {
    const W = box.clientWidth, H = box.clientHeight; if (!W) return;
    if (ws.length < 2) { box.innerHTML = `<div class="mute sm" style="display:grid;place-items:center;height:100%;text-align:center">ชั่งน้ำหนักอย่างน้อย 2 วันเพื่อดูกราฟ<br>แนะนำชั่งตอนเช้าก่อนกินอาหาร</div>`; return; }
    const goal = P.goal === 'maintain' ? null : P.target;
    const vals = ws.map(w => w.kg).concat(goal ? [goal] : []);
    let lo = Math.min(...vals), hi = Math.max(...vals); const pad = Math.max(0.5, (hi - lo) * 0.15); lo -= pad; hi += pad;
    const d0 = ws[0].d, span = Math.max(1, daysBetween(d0, ws[ws.length - 1].d));
    const L = 34, R = 8, T = 10, B = 22;
    const x = d => L + daysBetween(d0, d) / span * (W - L - R), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
    // ค่าเฉลี่ยเคลื่อนที่ 7 วัน เพื่อตัดน้ำหนักที่แกว่งรายวัน
    const trend = ws.map(w => { const xs = ws.filter(o => daysBetween(o.d, w.d) >= 0 && daysBetween(o.d, w.d) < 7); return xs.reduce((a, o) => a + o.kg, 0) / xs.length; });
    const ticks = [lo + pad, (lo + hi) / 2, hi - pad];
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--mute)">${v.toFixed(1)}</text>`).join('')}
      ${goal ? `<line x1="${L}" x2="${W - R}" y1="${y(goal)}" y2="${y(goal)}" stroke="var(--brand)" stroke-dasharray="5 4"/><text x="${W - R}" y="${y(goal) - 5}" text-anchor="end" font-size="11" fill="var(--brand)">เป้า ${goal}</text>` : ''}
      <polyline points="${ws.map((w, i) => `${x(w.d)},${y(trend[i])}`).join(' ')}" fill="none" stroke="var(--pro)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
      ${ws.map(w => `<circle cx="${x(w.d)}" cy="${y(w.kg)}" r="3.5" fill="var(--card)" stroke="var(--pro)" stroke-width="1.5"/>`).join('')}
      <text x="${L}" y="${H - 4}" font-size="11" fill="var(--mute)">${esc(fromKey(d0).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }))}</text><text x="${W - R}" y="${H - 4}" text-anchor="end" font-size="11" fill="var(--mute)">${esc(fromKey(ws[ws.length - 1].d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }))}</text></svg>`;
  };
  wObs?.disconnect(); wObs = new ResizeObserver(draw); wObs.observe(box);
}
function openWeight() {
  const sh = sheet('บันทึกน้ำหนัก', `<div class="big-in"><input id="wIn" type="number" inputmode="decimal" step="0.1" value="${fmt(curWeight(), 1).replace(/,/g, '')}"><span>กก.</span></div>
    <label class="f">วันที่<input id="wD" type="date" value="${TODAY()}" max="${TODAY()}"></label><p class="mute sm">ชั่งเวลาเดิมทุกครั้ง (ตอนเช้าหลังเข้าห้องน้ำ) ค่าจะเทียบกันได้แม่นที่สุด</p>
    <button class="btn pri full" id="wSave">บันทึก</button>${S.weights.length ? `<details style="margin-top:14px"><summary style="cursor:pointer">ประวัติ (${S.weights.length})</summary>${S.weights.slice().reverse().slice(0, 30).map(w => `<div class="row sp" style="padding:6px 0;border-top:1px solid var(--line)"><span>${esc(fromKey(w.d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }))}</span><span class="row"><b>${w.kg} กก.</b><button class="icon-btn" data-wd="${w.d}" aria-label="ลบ">${icon('trash')}</button></span></div>`).join('')}</details>` : ''}`);
  $('#wSave').onclick = () => { const v = parseFloat($('#wIn').value), d = $('#wD').value || TODAY(); if (!(v >= 25 && v <= 350)) { toast('ใส่น้ำหนัก 25–350 กก.'); return; } logWeight(v, d); sh.close(); rerender(); toast('บันทึกน้ำหนักแล้ว'); };
  $$('[data-wd]', sh.body).forEach(b => b.onclick = () => { if (S.weights.length <= 1) return toast('ต้องมีน้ำหนักอย่างน้อย 1 ค่า'); S.weights = S.weights.filter(w => w.d !== b.dataset.wd); save(); sh.close(); rerender(); });
}

// ================= favourites / recent =================
let FTAB = 'recent';
function renderFoods() {
  const seen = new Set(), recent = [];
  for (const d of Object.keys(S.log).sort().reverse()) for (const e of S.log[d].slice().reverse()) {
    const key = e.gid; if (seen.has(key)) continue; seen.add(key);
    const g = S.log[d].filter(x => x.gid === e.gid);
    recent.push({ d, gid: e.gid, name: g[0].gname || g[0].name, items: g, kcal: g.reduce((a, x) => a + x.kcal, 0) });
    if (recent.length >= 40) break;
  }
  const list = FTAB === 'recent' ? recent : FTAB === 'fav' ? S.favs : S.mine;
  $('#view').innerHTML = `<div class="top"><div class="hello"><div class="eyebrow">แตะเพื่อเพิ่มซ้ำได้ทันที</div><h1>เมนูของฉัน</h1></div><a href="#profile">${avatarHTML()}</a></div>
    <div class="seg" style="margin-bottom:14px">${[['recent', 'กินบ่อย/ล่าสุด'], ['fav', 'ที่ชอบ'], ['mine', 'ที่สร้างเอง']].map(([v, l]) => `<button data-ft="${v}" aria-pressed="${FTAB === v}">${l}</button>`).join('')}</div>
    <section class="card" style="padding:6px 16px">${list.length ? list.map((f, i) => `<div class="row"><button class="res" data-i="${i}"><span class="nm"><b>${esc(f.name)}</b><div class="mute xs">${FTAB === 'recent' ? `${esc(thDate(f.d))} · ${f.items.length > 1 ? f.items.length + ' รายการ' : esc(f.items[0].serving || '')}` : esc(f.serving || '')}</div></span><span class="k">${fmt(f.kcal)}</span></button>${FTAB !== 'recent' ? `<button class="icon-btn" data-del="${i}" aria-label="ลบ">${icon('trash')}</button>` : ''}</div>`).join('')
      : `<p class="mute" style="padding:18px 0;text-align:center">${FTAB === 'fav' ? 'กดรูปดาวตอนค้นหาเมนู เพื่อเก็บไว้ที่นี่' : FTAB === 'mine' ? 'สร้างได้จาก + → กรอกเอง' : 'ยังไม่มีประวัติ'}</p>`}</section>`;
  $$('[data-ft]').forEach(b => b.onclick = () => { FTAB = b.dataset.ft; renderFoods(); });
  $$('#view [data-i]').forEach(b => b.onclick = () => {
    const f = list[+b.dataset.i];
    ADD = { sh: sheet('เพิ่มอาหาร', ''), meal: mealOf(Date.now()) };
    viewDate = TODAY();
    if (FTAB === 'recent') {
      const items = f.items.map(e => ({ name: e.name, sub: e.serving || '', g0: e.g0 || e.grams || 100, g: e.grams || 100, src: e.src, conf: null, basis: '', base: e.base || { kcal: e.kcal, p: e.p, c: e.c, f: e.f, fib: e.fib, sug: e.sug, na: e.na } }));
      if (!f.items[0].base) items.forEach(i => { i.g0 = i.g; });
      openReview({ title: f.name, items, meal: ADD.meal, src: 'recent' });
      if (f.items[0].photo) IDB.get(f.gid).then(p => { if (p && RV) { RV.photo = p; renderReview(); } });
    } else openReview({ title: f.name, items: [itemFrom(f, 'db')], meal: ADD.meal, src: 'db' });
  });
  $$('#view [data-del]').forEach(b => b.onclick = () => { (FTAB === 'fav' ? S.favs : S.mine).splice(+b.dataset.del, 1); save(); renderFoods(); });
}

// ================= profile =================
function renderProfile() {
  const P = S.profile, pl = plan(), cw = curWeight(), sw0 = S.weights[0]?.kg ?? P.weight;
  const days = Object.values(S.log).filter(x => x.length).length;
  const keyOk = !!S.settings.apiKey;
  $('#view').innerHTML = `<div class="fade-in">
  <section class="card profile-head beam">
    <div class="av-wrap">${avatarHTML('lg')}<label aria-label="เปลี่ยนรูปโปรไฟล์">${icon('camera')}<input type="file" accept="image/*" hidden id="avIn"></label></div>
    <h1>${esc(P.name || 'ตั้งชื่อของคุณ')}</h1>
    <div class="mute sm" style="margin-top:4px">${P.sex === 'm' ? 'ชาย' : 'หญิง'} · ${P.age} ปี · ${P.height} ซม. · ${fmt(cw, 1)} กก.</div>
    <div class="row" style="margin-top:12px;gap:8px"><button class="btn line" id="pName" style="min-height:38px;padding:6px 14px">แก้ชื่อ</button>${P.avatar ? `<button class="btn ghost" id="avDel" style="min-height:38px;padding:6px 12px;color:var(--mute)">ลบรูป</button>` : ''}</div>
    <div class="stats3"><div><div class="num" data-tick="${streak()}" data-key="pst">${streak()}</div><div class="mute xs">วันติดต่อกัน</div></div><div><div class="num" data-tick="${days}" data-key="pdays">${days}</div><div class="mute xs">วันที่บันทึก</div></div><div><div class="num">${cw - sw0 > 0 ? '+' : ''}${fmt(cw - sw0, 1)}</div><div class="mute xs">กก. ตั้งแต่เริ่ม</div></div></div>
  </section>

  ${syncCardHTML()}
  <section class="card" style="margin-top:14px"><div class="row sp"><h3 style="font-size:16px">แผนต่อวัน</h3><span class="mute sm">${{ lose: 'ลดน้ำหนัก', maintain: 'รักษาน้ำหนัก', gain: 'เพิ่มน้ำหนัก' }[P.goal]}${P.goal !== 'maintain' ? ' → ' + P.target + ' กก.' : ''}</span></div>
    <div class="plan" style="margin-top:12px"><div><div class="eyebrow">แคลอรี่</div><div class="num" style="color:var(--brand)">${fmt(pl.kcal)}</div></div><div><div class="eyebrow">ร่างกายใช้ (TDEE)</div><div class="num">${fmt(pl.tdee)}</div></div>
    <div><div class="eyebrow" style="color:var(--pro)">โปรตีน</div><div class="num">${pl.p} ก.</div></div><div><div class="eyebrow" style="color:var(--carb)">คาร์บ</div><div class="num">${pl.c} ก.</div></div><div><div class="eyebrow" style="color:var(--fat)">ไขมัน</div><div class="num">${pl.f} ก.</div></div><div><div class="eyebrow">น้ำ</div><div class="num">${fmt(pl.water / 1000, 1)} ล.</div></div></div>
    ${pl.floored ? '<div class="note" style="margin-top:10px">เป้าแคลอรี่ถูกตั้งไว้ที่ขั้นต่ำเพื่อความปลอดภัย</div>' : ''}${S.override?.kcal || S.override?.tdee ? `<div class="note info" style="margin-top:10px">ใช้ค่าที่ปรับเอง${S.override.kcal ? ` (แคลอรี่ ${fmt(S.override.kcal)})` : ''}${S.override.tdee ? ' (TDEE จากข้อมูลจริง)' : ''}</div>` : ''}
    <div class="row" style="margin-top:12px;gap:8px"><button class="btn line" id="pEdit" style="flex:1">${icon("user")} แก้ข้อมูล</button><button class="btn line" id="pCustom" style="flex:1">${icon('bolt')} ปรับเป้าเอง</button></div></section>

  <section class="card" style="margin-top:14px"><div class="row sp"><h3 style="font-size:16px">${icon('palette')} หน้าตาแอป</h3></div>
    <div class="seg" style="margin-top:12px">${[['light', 'สว่าง'], ['dark', 'มืด'], ['system', 'ตามเครื่อง']].map(([v, l]) => `<button data-mode="${v}" aria-pressed="${(S.settings.mode || 'system') === v}">${l}</button>`).join('')}</div>
    <div class="eyebrow" style="margin-top:14px">สีธีม</div>
    <div class="swatches">${ACCENTS.map(([c, n]) => `<button class="sw" data-acc="${c}" style="background:${c}" aria-label="สี${n}" aria-pressed="${S.settings.accent === c}">${S.settings.accent === c ? icon('check') : ''}</button>`).join('')}
      <label class="sw" style="background:conic-gradient(red,yellow,lime,cyan,blue,magenta,red);position:relative" aria-label="เลือกสีเอง"><input type="color" id="accCustom" value="${esc(S.settings.accent)}" style="opacity:0;position:absolute;inset:0;width:100%;height:100%;min-height:0;padding:0;cursor:pointer"></label></div></section>

  <section class="card" style="margin-top:14px;padding:4px 16px">
    <button class="list-btn" id="pAI">${icon('key')}<span>AI ของฉัน</span><span class="pill" style="flex:none;${keyOk || workerUrl() ? 'color:var(--ok)' : 'color:var(--warn)'}">${keyOk ? 'key ของฉัน' : workerUrl() ? 'พร้อมใช้' : 'ยังไม่ได้ใส่'}</span></button>
    <button class="list-btn" id="pWpos">${icon('drop')}<span>ย้ายปุ่มน้ำกลับที่เดิม</span><span class="mute xs" style="flex:none">แตะแล้วลากหยดน้ำได้เลย</span></button>
    <button class="list-btn" id="pShare">${icon('share')}<span>ชวนเพื่อนใช้</span>${icon('right')}</button>
    <label class="list-btn">${icon('run')}<span>บวกแคลอรี่จากการออกกำลังเข้างบ</span><span class="switch"><input type="checkbox" id="pEx" ${S.settings.exerciseBack ? 'checked' : ''}><i></i></span></label></section>

  <section class="card" style="margin-top:14px;padding:4px 16px">
    <button class="list-btn" id="pExport">${icon('download')}<span>สำรองข้อมูล (.json)</span></button>
    <label class="list-btn">${icon('upload')}<span>กู้คืนจากไฟล์สำรอง</span><input type="file" accept="application/json,.json" id="pImport" hidden></label>
    <button class="list-btn" id="pCsv">${icon('chart')}<span>ส่งออกบันทึกอาหาร (CSV)</span></button>
    <button class="list-btn" id="pWipe" style="color:var(--warn)">${icon('trash')}<span>ลบข้อมูลทั้งหมดในเครื่องนี้</span></button></section>
  <details class="card" style="margin-top:14px"><summary style="cursor:pointer;font-weight:600">วิธีคำนวณและความแม่นยำ</summary><div class="sm">
    <p><b>AI วิเคราะห์รูป:</b> Google Gemini แยกอาหารทุกอย่างในจาน ประมาณกรัมจากขนาดจาน/ช้อน แล้วคิดสารอาหารโดยอิงค่าอาหารไทยและ USDA แคลอรี่คำนวณจาก โปรตีน×4 + คาร์บ×4 + ไขมัน×9 เสมอ ปรับกรัมเองได้ทุกรายการ</p>
    <p><b>ความคลาดเคลื่อน:</b> การประมาณจากรูปผิดได้ราว 15–30% โดยเฉพาะน้ำมันและน้ำตาลที่มองไม่เห็น บอก AI เพิ่ม (เช่น "หวานน้อย") หรือสแกนบาร์โค้ดจะแม่นขึ้น</p>
    <p><b>เป้าหมาย:</b> BMR (Mifflin–St Jeor) × กิจกรรม = TDEE, 7,700 kcal ต่อ 1 กก. ไม่เกิน 1% ของน้ำหนักต่อสัปดาห์ ขั้นต่ำ 1,200 (หญิง) / 1,500 (ชาย) kcal</p>
    <p class="mute">ข้อมูลและ API key อยู่ในเครื่องนี้เท่านั้น รูปถูกส่งไปที่ Google Gemini เพื่อวิเคราะห์ (key ฟรี Google อาจนำข้อมูลไปปรับปรุงบริการ) แอปนี้ใช้เพื่อการประมาณ ไม่ใช่คำแนะนำทางการแพทย์</p></div></details></div>`;
  ticks($('#view'));
  $('#avIn').onchange = async e => { const a = await pickAvatar(e.target.files[0]); if (a) { S.profile.avatar = a; save(); rerender(); toast('เปลี่ยนรูปโปรไฟล์แล้ว'); } };
  $('#avDel')?.addEventListener('click', () => { S.profile.avatar = ''; save(); rerender(); });
  $('#pName').onclick = () => { const sh = sheet('ชื่อของคุณ', `<input id="nmIn" maxlength="20" value="${esc(P.name)}" placeholder="ชื่อเล่น"><button class="btn pri full" id="nmSave" style="margin-top:12px">บันทึก</button>`); $('#nmIn').focus(); $('#nmSave').onclick = () => { S.profile.name = $('#nmIn').value.trim(); save(); sh.close(); rerender(); }; };
  $$('[data-mode]').forEach(b => b.onclick = () => { S.settings.mode = b.dataset.mode; save(); applyTheme(); rerender(); });
  $$('[data-acc]').forEach(b => b.onclick = () => { S.settings.accent = b.dataset.acc; save(); applyTheme(); rerender(); });
  $('#accCustom').onchange = e => { S.settings.accent = e.target.value; save(); applyTheme(); rerender(); };
  $('#pEdit').onclick = () => { OB = null; renderOnboarding(true); OB.step = 1; renderOnboarding(true); };
  $('#pCustom').onclick = openCustom; $('#pAI').onclick = openAISettings;
  $('#pShare').onclick = openShare;
  bindSyncCard();
  $('#pWpos').onclick = () => { delete S.settings.waterPos; save(); renderWaterFab(); toast('ย้ายปุ่มน้ำกลับมุมซ้ายล่างแล้ว'); };
  $('#pEx').onchange = e => { S.settings.exerciseBack = e.target.checked; save(); };
  $('#pExport').onclick = exportJSON; $('#pCsv').onclick = exportCSV;
  $('#pImport').onchange = e => importJSON(e.target.files[0]);
  $('#pWipe').onclick = e => { const b = e.currentTarget; if (b.dataset.sure) { try { localStorage.removeItem(KEY); localStorage.removeItem(SK); indexedDB.deleteDatabase('imyang'); } catch {} location.hash = ''; location.reload(); } else { b.dataset.sure = 1; b.querySelector('span').textContent = 'แตะอีกครั้งเพื่อยืนยัน (ลบถาวร กู้คืนไม่ได้)'; } };
}
function openShare() {
  const url = location.href.split('#')[0];
  const sh = sheet('ชวนเพื่อนใช้', `<p class="sm">ส่งลิงก์นี้ให้เพื่อน แต่ละคนใช้ Gemini API key ของตัวเอง (ฟรี) และข้อมูลแยกอยู่ในเครื่องของแต่ละคน</p>
    <div class="keybox"><input readonly value="${esc(url)}" id="shUrl"><button class="btn pri" id="shCopy">คัดลอก</button></div>
    <p class="mute xs" style="margin-top:10px">บนมือถือ: เปิดลิงก์แล้วเลือก "เพิ่มไปยังหน้าจอโฮม" จะใช้เหมือนแอป</p>`);
  $('#shCopy').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('คัดลอกลิงก์แล้ว'); } catch { $('#shUrl').select(); toast('กดค้างที่ลิงก์แล้วเลือกคัดลอก'); } };
}
async function testKeyUI(key, out) {
  if (!key) { out.innerHTML = '<div class="note">วาง API key ก่อน</div>'; return false; }
  out.innerHTML = '<div class="skel"></div>';
  try {
    const r = await window.ImyangAI.testKey(key);
    out.innerHTML = r.ok ? `<div class="note ok">✓ key ใช้ได้${r.models?.length ? ` · มีโมเดล ${esc(r.models.slice(0, 3).join(', '))}` : ''}</div>` : `<div class="note">${esc(aiErrorText({ code: r.code }))}</div>`;
    return r.ok;
  } catch { out.innerHTML = '<div class="note">ตรวจไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่</div>'; return false; }
}
function openCustom() {
  const pl = plan(), o = S.override || {};
  const sh = sheet('ปรับเป้าหมายเอง', `<label class="f">แคลอรี่ต่อวัน<input id="cK" type="number" inputmode="numeric" placeholder="อัตโนมัติ (${fmt(pl.kcal)})" value="${o.kcal || ''}"></label>
    <label class="f" style="margin-top:12px">โปรตีน (% ของพลังงาน)<input id="cP" type="number" inputmode="numeric" min="10" max="45" placeholder="อัตโนมัติ (${Math.round(pl.p * 4 / pl.kcal * 100)}%)" value="${o.proPct ? Math.round(o.proPct * 100) : ''}"></label>
    <label class="f" style="margin-top:12px">ไขมัน (% ของพลังงาน)<input id="cF" type="number" inputmode="numeric" min="15" max="60" placeholder="อัตโนมัติ (28%)" value="${o.fatPct ? Math.round(o.fatPct * 100) : ''}"></label>
    <p class="mute sm">คาร์บ = พลังงานที่เหลือ เว้นว่างเพื่อใช้ค่าอัตโนมัติ</p><div id="cWarn"></div>
    <div class="row" style="margin-top:12px"><button class="btn line" id="cReset">ใช้อัตโนมัติ</button><button class="btn pri" id="cSave" style="flex:1">บันทึก</button></div>`);
  $('#cSave').onclick = () => {
    const k = +$('#cK').value, p = +$('#cP').value, f = +$('#cF').value, floor = S.profile.sex === 'm' ? 1500 : 1200;
    if (k && k < floor) { $('#cWarn').innerHTML = `<div class="note">ต่ำกว่า ${fmt(floor)} kcal ไม่ปลอดภัยถ้าไม่ได้อยู่ในการดูแลของแพทย์ แอปจะไม่ตั้งค่านี้ให้</div>`; return; }
    if (p && f && p + f > 90) { $('#cWarn').innerHTML = '<div class="note">โปรตีน + ไขมันรวมกันเกิน 90%</div>'; return; }
    S.override = { ...(S.override?.tdee ? { tdee: S.override.tdee } : {}), ...(k ? { kcal: clamp(k, floor, 6000) } : {}), ...(p ? { proPct: clamp(p, 10, 45) / 100 } : {}), ...(f ? { fatPct: clamp(f, 15, 60) / 100 } : {}) };
    save(); sh.close(); rerender(); toast('ปรับเป้าหมายแล้ว');
  };
  $('#cReset').onclick = () => { S.override = S.override?.tdee ? { tdee: S.override.tdee } : null; save(); sh.close(); rerender(); };
}
function openAISettings() {
  const st = S.settings;
  const builtIn = !!window.IMYANG_CONFIG?.WORKER_URL;
  const sh = sheet('AI ของฉัน', `${builtIn ? `<div class="note ok" style="margin-bottom:12px">✓ ใช้ AI ได้เลย ไม่ต้องตั้งค่าอะไร — แอปเชื่อม Gemini ให้แล้ว${st.apiKey ? ' (ตอนนี้ใช้ key ของคุณแทน)' : ''}</div>
    <details${st.apiKey ? ' open' : ''}><summary class="sm" style="cursor:pointer;font-weight:600">ใช้ Gemini key ของตัวเอง (ไม่บังคับ)</summary><p class="mute xs">ใส่เมื่ออยากมีโควตาของตัวเอง ไม่ต้องแชร์กับคนอื่น</p>` : ''}<p class="sm" style="margin-top:0">ใช้ Google Gemini ด้วย API key ของคุณเอง ฟรี · key เก็บในเครื่องนี้เท่านั้น ไม่ถูกส่งไปที่อื่นนอกจาก Google และไม่อยู่ในไฟล์สำรอง</p>
    <ol class="steps-list"><li>เปิด <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a></li><li>กด <b>Create API key</b> แล้วคัดลอก</li><li>วางในช่องนี้ แล้วกดทดสอบ</li></ol>
    <label class="f" style="margin-top:14px">Gemini API key<div class="keybox"><input id="kIn" type="password" autocomplete="off" spellcheck="false" placeholder="AIza…" value="${esc(st.apiKey)}"><button class="btn line" type="button" id="kShow" aria-label="แสดง/ซ่อน key">👁</button></div></label>
    <label class="f" style="margin-top:12px">โมเดล<select id="kModel"><option value="auto">อัตโนมัติ (แนะนำ)</option>${window.ImyangAI.MODELS.map(m => `<option value="${m}" ${st.model === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
    <div class="row" style="margin-top:14px"><button class="btn line" id="kTest">ทดสอบ</button><button class="btn pri" id="kSave" style="flex:1">บันทึก</button></div>
    <div id="kR" style="margin-top:12px"></div>
    ${builtIn ? '</details>' : ''}${st.apiKey ? `<button class="btn ghost full" id="kDel" style="color:var(--warn);margin-top:4px">${icon('trash')} ลบ key ออกจากเครื่องนี้</button>` : ''}
    <details style="margin-top:12px"><summary class="mute sm" style="cursor:pointer">ขั้นสูง: ใช้ Cloudflare Worker แทน</summary>
      <p class="mute xs">ถ้าไม่ได้ใส่ key แอปจะใช้ Worker URL นี้แทน (สำหรับเจ้าของที่ตั้งเซิร์ฟเวอร์เอง)</p>
      <input id="wIn2" type="url" placeholder="https://xxx.workers.dev" value="${esc(st.workerUrl)}"></details>`);
  $('#kShow').onclick = () => { const i = $('#kIn'); i.type = i.type === 'password' ? 'text' : 'password'; };
  $('#kTest').onclick = () => testKeyUI($('#kIn').value.trim(), $('#kR'));
  $('#kSave').onclick = () => {
    const k = $('#kIn').value.trim(), w = $('#wIn2').value.trim();
    if (k && !/^[\w-]{20,}$/.test(k)) { $('#kR').innerHTML = '<div class="note">รูปแบบ key ไม่ถูกต้อง (ควรขึ้นต้นด้วย AIza…)</div>'; return; }
    if (w && !/^https:\/\//.test(w)) { $('#kR').innerHTML = '<div class="note">Worker URL ต้องขึ้นต้นด้วย https://</div>'; return; }
    st.apiKey = k; st.model = $('#kModel').value; st.workerUrl = w; save(); sh.close(); rerender(); toast(k ? 'บันทึก key แล้ว พร้อมใช้ AI' : 'บันทึกแล้ว');
  };
  $('#kDel')?.addEventListener('click', e => { if (e.currentTarget.dataset.sure) { st.apiKey = ''; save(); sh.close(); rerender(); toast('ลบ key แล้ว'); } else { e.currentTarget.dataset.sure = 1; e.currentTarget.textContent = 'แตะอีกครั้งเพื่อยืนยัน'; } });
}
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
async function exportJSON() { const photos = Object.fromEntries(Object.entries(await IDB.all()).filter(([k]) => !k.endsWith(':big'))); download(`imyang-backup-${TODAY()}.json`, JSON.stringify({ app: 'imyang', v: 2, data: { ...S, settings: { ...S.settings, apiKey: '' } }, photos }), 'application/json'); toast('ดาวน์โหลดไฟล์สำรองแล้ว'); }
function exportCSV() {
  const rows = [['วันที่', 'เวลา', 'มื้อ', 'เมนู', 'รายการ', 'กรัม', 'kcal', 'โปรตีน_ก', 'คาร์บ_ก', 'ไขมัน_ก', 'ใยอาหาร_ก', 'น้ำตาล_ก', 'โซเดียม_มก', 'ที่มา', 'คอมเมนต์']];
  for (const d of Object.keys(S.log).sort()) for (const e of S.log[d]) rows.push([d, new Date(e.t).toTimeString().slice(0, 5), MEALS[e.meal], e.gname || e.name, e.name, e.grams, e.kcal, e.p, e.c, e.f, e.fib, e.sug, e.na, e.src, e.note || '']);
  download(`imyang-log-${TODAY()}.csv`, '﻿' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
}
async function importJSON(file) {
  if (!file) return;
  try {
    const j = JSON.parse(await file.text());
    if (j.app !== 'imyang' || !j.data?.profile) throw 0;
    const key = S.settings.apiKey; S = Object.assign(structuredClone(DEF), j.data); S.settings = Object.assign({}, DEF.settings, S.settings); if (!S.settings.apiKey) S.settings.apiKey = key; applyTheme();
    for (const [k, v] of Object.entries(j.photos || {})) if (typeof v === 'string' && v.startsWith('data:image/')) await IDB.put(k, v);
    save(); toast('กู้คืนข้อมูลแล้ว'); location.hash = '#home'; route();
  } catch { toast('ไฟล์นี้ไม่ใช่ไฟล์สำรองของอิ่มยัง?'); }
}

// ================= บัญชี & ซิงค์ด้วยโค้ด =================
// ข้อมูลเก็บบน Cloudflare D1 ผ่าน Worker · รวมข้อมูลแบบ 3 ทาง (ของเครื่องนี้ / บนเซิร์ฟเวอร์ / ครั้งล่าสุดที่ซิงค์) ไม่ทับกัน
const SK = 'imyang.sync';
let SY = (() => { try { return JSON.parse(localStorage.getItem(SK)) || {}; } catch { return {}; } })();
const saveSY = () => { try { localStorage.setItem(SK, JSON.stringify(SY)); } catch {} };
const syncURL = () => (window.IMYANG_CONFIG?.WORKER_URL || S.settings.workerUrl || '').replace(/\/+$/, '');
const SYNC_SETTINGS = ['mode', 'accent', 'exerciseBack', 'model'];
const eqJ = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function toMaps(st) {
  const by = (obj, f) => { const o = {}; for (const [d, xs] of Object.entries(obj || {})) for (const x of xs || []) o[d + '|' + x.id] = f ? f(x) : x; return o; };
  const m = { log: by(st.log), wlog: by(st.wlog), ex: by(st.ex), weights: {}, favs: {}, mine: {}, imgMem: {}, learn: { ...(st.learn || {}) },
    profile: st.profile || null, override: st.override || null, settings: Object.fromEntries(SYNC_SETTINGS.map(k => [k, st.settings?.[k]])) };
  for (const w of st.weights || []) m.weights[w.d] = w;
  for (const f of st.favs || []) m.favs[f.name] = f;
  for (const f of st.mine || []) m.mine[f.id || f.name] = f;
  for (const x of st.imgMem || []) m.imgMem[x.gid] = x;
  return m;
}
function fromMaps(m, local) {
  const un = mm => { const o = {}; for (const [k, x] of Object.entries(mm || {})) { const d = k.split('|')[0]; (o[d] ||= []).push(x); } for (const d in o) o[d].sort((a, b) => (a.t || 0) - (b.t || 0)); return o; };
  const st = { ...local, log: un(m.log), wlog: un(m.wlog), ex: un(m.ex), weights: Object.values(m.weights || {}).sort((a, b) => a.d < b.d ? -1 : 1),
    favs: Object.values(m.favs || {}), mine: Object.values(m.mine || {}), imgMem: Object.values(m.imgMem || {}).slice(0, 300), learn: m.learn || {},
    profile: m.profile || local.profile, override: m.override ?? null, settings: { ...local.settings, ...Object.fromEntries(Object.entries(m.settings || {}).filter(([, v]) => v !== undefined)) } };
  st.water = {}; for (const [d, xs] of Object.entries(st.wlog)) st.water[d] = xs.reduce((a, x) => a + x.ml, 0);
  return st;
}
function mergeMap(l = {}, r = {}, b = {}) {
  const out = {};
  for (const k of new Set([...Object.keys(l), ...Object.keys(r), ...Object.keys(b)])) {
    const lv = l[k], rv = r[k], bv = b[k];
    const v = bv === undefined ? (lv !== undefined ? lv : rv) : (!eqJ(lv, bv) ? lv : rv);
    if (v !== undefined) out[k] = v;
  }
  return out;
}
function merge3(L, R, B = {}) {
  const M = {};
  for (const k of ['log', 'wlog', 'ex', 'weights', 'favs', 'mine', 'imgMem', 'learn', 'settings']) M[k] = mergeMap(L[k], R[k], B[k]);
  for (const k of ['profile', 'override']) M[k] = B[k] === undefined ? (L[k] ?? R[k] ?? null) : (!eqJ(L[k], B[k]) ? L[k] : R[k]);
  return M;
}
let syncTimer = 0, syncBusy = false, syncAgain = false;
function scheduleSync(ms = 2500) { if (!SY.code) return; clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, ms); }
async function api(method, path, body) {
  const r = await fetch(syncURL() + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})); return { status: r.status, ...j };
}
async function syncNow() {
  if (!SY.code || !syncURL() || !navigator.onLine) return;
  if (syncBusy) { syncAgain = true; return; }
  syncBusy = true; SY.state = 'syncing'; paintSync();
  try {
    let remote = await api('GET', '/sync/' + SY.code);
    if (remote.status === 404) { SY.state = 'gone'; return; }
    if (!remote.ok) throw new Error(remote.error || 'net');
    for (let tries = 0; tries < 4; tries++) {
      const L = toMaps(S), R = remote.data && Object.keys(remote.data).length ? remote.data : null;
      const M = R ? merge3(L, R, SY.base || {}) : L;
      if (!eqJ(M, L)) { SYNC_QUIET = true; S = fromMaps(M, S); save(); SYNC_QUIET = false; if (!$('#sbg') && !$('#waterPop') && S.profile) rerender(); else SY.pendingPaint = true; applyTheme(); }
      if (eqJ(M, R)) { SY.base = M; SY.rev = remote.rev; break; }
      const put = await api('PUT', '/sync/' + SY.code, { base: remote.rev, data: M });
      if (put.ok) { SY.base = M; SY.rev = put.rev; break; }
      if (put.status === 409) { remote = { ok: true, rev: put.rev, data: put.data }; continue; }
      throw new Error(put.error || 'net');
    }
    SY.last = Date.now(); SY.state = 'ok'; saveSY();
    syncPhotos();
  } catch { SY.state = 'error'; }
  finally { syncBusy = false; saveSY(); paintSync(); if (syncAgain) { syncAgain = false; scheduleSync(800); } }
}
async function syncPhotos() {
  try {
    const done = new Set(SY.ph || []), list = await api('GET', '/sync/' + SY.code + '/photo'); if (!list.ok) return;
    const remote = new Set(list.gids), want = new Set();
    for (const es of Object.values(S.log)) for (const e of es) if (e.photo) want.add(e.gid);
    let up = 0, down = 0;
    for (const gid of want) {
      if (!remote.has(gid) && !done.has(gid) && up < 8) { const img = await IDB.get(gid); if (img) { const r = await api('PUT', `/sync/${SY.code}/photo/${gid}`, { img }); if (r.ok) { done.add(gid); up++; } } }
      else if (remote.has(gid) && down < 12 && !(await IDB.get(gid))) { const r = await api('GET', `/sync/${SY.code}/photo/${gid}`); if (r.ok) { await IDB.put(gid, r.img); thumbCache[gid] = r.img; done.add(gid); down++; } }
      else if (remote.has(gid)) done.add(gid);
    }
    SY.ph = [...done]; saveSY(); if (down && !$('#sbg')) fillThumbs($('#view'));
  } catch {}
}
function paintSync() {
  const el = $('#syncStat'); if (!el) return;
  const ago = SY.last ? Math.round((Date.now() - SY.last) / 1000) : null;
  el.textContent = SY.state === 'syncing' ? 'กำลังซิงค์…' : SY.state === 'error' ? 'ซิงค์ไม่สำเร็จ จะลองใหม่อัตโนมัติ' : SY.state === 'gone' ? 'ไม่พบบัญชีนี้บนเซิร์ฟเวอร์' : ago == null ? '' : `ซิงค์แล้ว · ${ago < 60 ? ago + ' วินาที' : Math.round(ago / 60) + ' นาที'}ที่แล้ว`;
  el.className = 'xs ' + (SY.state === 'error' || SY.state === 'gone' ? 'warn-t' : 'mute');
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { syncNow(); if (SY.pendingPaint && !$('#sbg')) { SY.pendingPaint = false; rerender(); } } });
addEventListener('online', () => syncNow());
setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 30000);
setInterval(paintSync, 10000);
const fmtCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16).replace(/(.{4})(?=.)/g, '$1-');
function syncCardHTML() {
  if (!syncURL()) return '';
  if (!SY.code) return `<section class="card" style="margin-top:10px"><h3 style="font-size:16px">${icon('share')} บัญชี & ซิงค์หลายเครื่อง</h3>
    <p class="sm mute" style="margin:6px 0 12px">รับโค้ดบัญชีไว้ใส่ในเครื่องอื่น ข้อมูลทุกอย่างจะซิงค์กันอัตโนมัติ ไม่ต้องใช้อีเมลหรือรหัสผ่าน</p>
    <div class="row" style="gap:8px"><button class="btn shine" id="syNew" style="flex:1">สร้างบัญชี</button><button class="btn line" id="syJoin" style="flex:1">ใส่โค้ด</button></div></section>`;
  const c = fmtCode(SY.code), masked = c.slice(0, 4) + '-••••-••••-' + c.slice(-4);
  return `<section class="card" style="margin-top:10px"><div class="row sp"><h3 style="font-size:16px">${icon('share')} บัญชีของฉัน</h3><span class="pill" style="color:var(--ok)">ซิงค์อัตโนมัติ</span></div>
    <div class="codebox" id="syCode" data-full="${esc(c)}" data-mask="${esc(masked)}">${esc(masked)}</div>
    <div class="row" style="gap:8px"><button class="btn line" id="syShow" style="flex:1">แสดง</button><button class="btn line" id="syCopy" style="flex:1">คัดลอก</button><button class="btn line" id="syNow" aria-label="ซิงค์ตอนนี้">↻</button></div>
    <div id="syncStat" class="xs mute" style="margin-top:8px"></div>
    <p class="xs mute" style="margin:6px 0 0">นำโค้ดนี้ไปใส่ที่ โปรไฟล์ → ใส่โค้ด ในอีกเครื่อง · เก็บเป็นความลับ ใครมีโค้ดจะเห็นข้อมูลของคุณ</p>
    <button class="btn ghost full" id="syOut" style="margin-top:6px;color:var(--mute)">ออกจากบัญชีบนเครื่องนี้</button></section>`;
}
function bindSyncCard() {
  $('#syNew')?.addEventListener('click', async e => {
    const b = e.currentTarget; b.disabled = true; b.textContent = 'กำลังสร้าง…';
    try {
      const r = await api('POST', '/sync/new'); if (!r.ok) throw 0;
      SY = { code: r.code.replace(/-/g, ''), rev: 0, base: null, ph: [] }; saveSY(); await syncNow(); rerender();
      showCode(r.code);
    } catch { b.disabled = false; b.textContent = 'สร้างบัญชี'; toast('สร้างบัญชีไม่สำเร็จ (เซิร์ฟเวอร์อาจยังไม่ได้เปิดระบบซิงค์)'); }
  });
  $('#syJoin')?.addEventListener('click', () => joinSheet());
  $('#syShow')?.addEventListener('click', e => { const el = $('#syCode'), on = el.textContent.includes('•'); el.textContent = on ? el.dataset.full : el.dataset.mask; e.currentTarget.textContent = on ? 'ซ่อน' : 'แสดง'; });
  $('#syCopy')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(fmtCode(SY.code)); toast('คัดลอกโค้ดแล้ว'); } catch { $('#syCode').textContent = fmtCode(SY.code); toast('กดค้างที่โค้ดเพื่อคัดลอก'); } });
  $('#syNow')?.addEventListener('click', () => syncNow());
  $('#syOut')?.addEventListener('click', e => { const b = e.currentTarget; if (b.dataset.sure) { SY = {}; saveSY(); rerender(); toast('ออกจากบัญชีแล้ว ข้อมูลยังอยู่ในเครื่องนี้'); } else { b.dataset.sure = 1; b.textContent = 'แตะอีกครั้งเพื่อยืนยัน (ข้อมูลในเครื่องยังอยู่)'; } });
  paintSync();
}
function showCode(code) {
  sheet('โค้ดบัญชีของคุณ', `<p class="sm">จดหรือคัดลอกโค้ดนี้เก็บไว้ ใช้ใส่ในมือถือ/คอมเครื่องอื่นเพื่อใช้ข้อมูลชุดเดียวกัน</p>
    <div class="codebox big">${esc(fmtCode(code))}</div><button class="btn pri full" id="scCopy">คัดลอกโค้ด</button>
    <p class="xs mute" style="margin-top:10px">ถ้าลืมโค้ดและล้างข้อมูลเครื่องทั้งหมด จะกู้คืนไม่ได้ · ดูโค้ดอีกครั้งได้ที่หน้าโปรไฟล์</p>`);
  $('#scCopy').onclick = async () => { try { await navigator.clipboard.writeText(fmtCode(code)); toast('คัดลอกแล้ว'); } catch { toast('กดค้างที่โค้ดเพื่อคัดลอก'); } };
}
function joinSheet(fromOnboarding) {
  const sh = sheet('ใส่โค้ดบัญชี', `<p class="sm" style="margin-top:0">ใส่โค้ด 16 ตัวจากเครื่องที่ใช้อยู่ (โปรไฟล์ → บัญชีของฉัน → แสดง)</p>
    <input id="jcIn" class="code-in" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" maxlength="19">
    ${S.profile ? '<p class="xs mute">ข้อมูลที่มีอยู่ในเครื่องนี้จะถูกรวมเข้ากับบัญชี ไม่หายไปไหน</p>' : ''}
    <button class="btn shine full" id="jcGo" style="margin-top:8px">เชื่อมบัญชี</button><div id="jcR" style="margin-top:10px"></div>`);
  const inp = $('#jcIn'); inp.focus();
  inp.oninput = () => { const p = inp.selectionStart, v = fmtCode(inp.value); inp.value = v; };
  $('#jcGo').onclick = async () => {
    const c = inp.value.replace(/-/g, ''); if (c.length !== 16) { $('#jcR').innerHTML = '<div class="note">โค้ดต้องมี 16 ตัว</div>'; return; }
    $('#jcGo').disabled = true; $('#jcR').innerHTML = '<div class="skel"></div>';
    try {
      const r = await api('GET', '/sync/' + c);
      if (r.status === 404 || r.status === 400) { $('#jcR').innerHTML = '<div class="note">ไม่พบโค้ดนี้ ตรวจตัวอักษรอีกครั้ง</div>'; $('#jcGo').disabled = false; return; }
      if (!r.ok) throw 0;
      if (!S.profile && !r.data?.profile) { $('#jcR').innerHTML = '<div class="note">บัญชีนี้ยังไม่มีข้อมูล ตั้งค่าโปรไฟล์ในเครื่องแรกก่อน</div>'; $('#jcGo').disabled = false; return; }
      SY = { code: c, rev: r.rev, base: null, ph: [] }; saveSY();
      await syncNow(); sh.close(); OB = null; location.hash = '#home'; route(); toast('เชื่อมบัญชีแล้ว ข้อมูลซิงค์เรียบร้อย');
    } catch { $('#jcR').innerHTML = '<div class="note">เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่</div>'; $('#jcGo').disabled = false; }
  };
}

// ================= ล็อกการซูม (มือถือ) =================
['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1 && !e.target.closest('.crop-stage')) e.preventDefault(); }, { passive: false });

// ================= start =================
applyTheme();
route();
setTimeout(syncNow, 600);
// ข้ามวันขณะเปิดแอปค้างไว้
let lastDay = TODAY();
setInterval(() => { if (TODAY() !== lastDay) { if (viewDate === lastDay) viewDate = TODAY(); lastDay = TODAY(); if (!$('#sbg')) rerender(); } }, 60000);
})();
