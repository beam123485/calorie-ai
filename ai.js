/* อิ่มยัง? — เรียก Gemini ตรงจากเบราว์เซอร์ด้วย API key ของผู้ใช้เอง (key อยู่ในเครื่องผู้ใช้เท่านั้น) */
(() => {
'use strict';
const MODELS = ['gemini-3.5-flash', 'gemini-3.1-flash-lite'];
const THAI_REFERENCE = `
ข้าวสวย 1 ทัพพี | 55 | 80 | 1.5 | 17.5 | 0.2
ข้าวเหนียวนึ่ง 1 ห่อเล็ก | 100 | 220 | 4.5 | 48 | 0.4
ข้าวกะเพราหมูสับ (ไม่รวมไข่) | 350 | 580 | 24 | 70 | 22
ไข่ดาวทอดน้ำมัน | 55 | 110 | 6.5 | 0.5 | 9
ข้าวมันไก่ต้ม | 350 | 600 | 28 | 70 | 22
ข้าวขาหมู | 370 | 690 | 30 | 72 | 31
ข้าวหมูแดง | 350 | 540 | 24 | 78 | 14
ข้าวผัดหมู | 330 | 560 | 18 | 75 | 21
ผัดไทยกุ้งสด | 300 | 550 | 20 | 70 | 21
ผัดซีอิ๊วหมู | 320 | 680 | 22 | 80 | 30
ราดหน้าหมู | 400 | 400 | 18 | 55 | 12
ก๋วยเตี๋ยวน้ำใสหมู | 500 | 300 | 18 | 40 | 7
ก๋วยเตี๋ยวเรือ | 400 | 350 | 20 | 40 | 12
บะหมี่กึ่งสำเร็จรูป 1 ซอง (ต้ม) | 60 (แห้ง) | 300 | 6 | 39 | 13
ส้มตำไทย | 150 | 120 | 4 | 18 | 4
ลาบหมู | 150 | 210 | 20 | 7 | 11
ไก่ย่าง สะโพกติดหนัง | 120 | 250 | 26 | 1 | 16
หมูปิ้ง 1 ไม้ | 35 | 100 | 6 | 4 | 7
ต้มยำกุ้งน้ำใส 1 ถ้วย | 250 | 100 | 14 | 6 | 2
ต้มข่าไก่ 1 ถ้วย | 250 | 300 | 15 | 8 | 23
แกงเขียวหวานไก่ 1 ถ้วย | 250 | 240 | 14 | 8 | 17
ข้าวเหนียวมะม่วง | 250 | 450 | 6 | 80 | 12
ชาไทยเย็น 16 oz | 400 | 300 | 4 | 50 | 9
น้ำมันพืช 1 ช้อนโต๊ะ | 14 | 120 | 0 | 0 | 14
`.trim();

const PROMPT = `You are a registered dietitian who specialises in Thai and international food, estimating nutrition for a calorie-tracking app.
Analyse the meal and return ONLY one JSON object, no markdown.

Method — follow in order:
1. List every separately visible or mentioned item: main dish, rice, egg, sides, sauces/dips, soup, drinks, dessert. Count pieces (e.g. 3 skewers = one item with grams for all 3).
2. Estimate the edible weight in grams of each item using visual scale cues: a standard Thai rice plate is ~23 cm wide, a noodle bowl ~18 cm, a tablespoon 15 ml, one ทัพพี of rice ≈ 55 g cooked. Typical Thai street-food plates hold 150–220 g rice. Do not default to "1 serving"; reason from what is actually there.
3. For Thai dishes, use values consistent with the Thai Food Composition Database (INMU, Mahidol) and the reference table below; for others use USDA FoodData Central. Include hidden cooking oil (stir-fries and fried items typically absorb 1–2 tbsp per plate), coconut milk, sugar in drinks and sauces.
4. Give macros for the estimated grams. Calories will be computed from macros (4/4/9, alcohol 7), so make the macros right.
5. If the user gives a hint (e.g. "ate half", "no skin", "less sweet"), apply it.
6. If the picture shows no food or drink, set is_food=false and items=[].

Reference values (Thai, per typical serving: name | grams | kcal | protein g | carb g | fat g):
${THAI_REFERENCE}

JSON shape:
{"is_food":true,"dish_name_th":"ชื่อเมนูรวมภาษาไทยสั้นๆ",
 "items":[{"name_th":"ชื่อภาษาไทย","name_en":"English name","grams":0,"protein_g":0,"carb_g":0,"fat_g":0,"fiber_g":0,"sugar_g":0,"sodium_mg":0,"alcohol_g":0,"confidence":0.0,"basis_th":"สั้นๆ ว่าประมาณปริมาณจากอะไร"}],
 "assumptions_th":["สิ่งที่สมมติไว้ เช่น ทอดด้วยน้ำมัน 1 ช้อนโต๊ะ"],
 "tip_th":"คำแนะนำสั้นๆ 1 ประโยค เชิงบวก ไม่ตัดสิน"}
confidence is 0–1 for how sure you are of the identity AND portion. Write Thai text in natural Thai.`;

const num = (v, max) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0; };
const r1 = n => Math.round(n * 10) / 10;

// ตรวจและทำความสะอาดผลจาก AI: ตัวเลขต้องสมเหตุสมผล แคลอรี่คำนวณจากสารอาหารเสมอ
function clean(raw) {
  let o;
  try {
    const s = String(raw).replace(/```json|```/g, '');
    o = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
  } catch { return null; }
  const items = (Array.isArray(o.items) ? o.items : []).slice(0, 15).map(it => {
    const grams = num(it.grams, 3000) || 100;
    let p = num(it.protein_g, 500), c = num(it.carb_g, 1000), f = num(it.fat_g, 500), fi = num(it.fiber_g, 100), a = num(it.alcohol_g, 200);
    // มวลสารอาหารรวมต้องไม่เกินน้ำหนักอาหาร (ยกเว้นเครื่องดื่มที่ AI อาจให้ grams เป็น ml ก็ยังใช้กฎเดียวกันได้)
    const mass = p + c + f + fi + a;
    if (mass > grams) { const k = grams / mass; p *= k; c *= k; f *= k; fi *= k; a *= k; }
    const sugar = Math.min(num(it.sugar_g, 500), c);
    return {
      name_th: String(it.name_th || it.name_en || 'อาหาร').slice(0, 60),
      name_en: String(it.name_en || '').slice(0, 60),
      grams: Math.round(grams),
      kcal: Math.round(4 * p + 4 * c + 9 * f + 7 * a),
      protein_g: r1(p), carb_g: r1(c), fat_g: r1(f), fiber_g: r1(fi), sugar_g: r1(sugar),
      sodium_mg: Math.round(num(it.sodium_mg, 10000)), alcohol_g: r1(a),
      confidence: Math.max(0, Math.min(1, Number(it.confidence) || 0.5)),
      basis_th: String(it.basis_th || '').slice(0, 140)
    };
  }).filter(it => it.kcal > 0 || it.grams > 0);
  const totals = items.reduce((t, i) => {
    for (const k of ['kcal', 'protein_g', 'carb_g', 'fat_g', 'fiber_g', 'sugar_g', 'sodium_mg']) t[k] += i[k];
    return t;
  }, { kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0, fiber_g: 0, sugar_g: 0, sodium_mg: 0 });
  for (const k in totals) totals[k] = k === 'kcal' || k === 'sodium_mg' ? Math.round(totals[k]) : r1(totals[k]);
  return {
    is_food: o.is_food !== false && items.length > 0,
    dish: String(o.dish_name_th || items.map(i => i.name_th).join(' + ') || '').slice(0, 80),
    items, totals,
    assumptions: (Array.isArray(o.assumptions_th) ? o.assumptions_th : []).slice(0, 5).map(s => String(s).slice(0, 160)),
    tip: String(o.tip_th || '').slice(0, 200)
  };
}

async function call(key, model, parts, signal) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const base = { contents: [{ role: 'user', parts }] };
  for (const cfg of [{ temperature: 0, seed: 7, responseMimeType: 'application/json' }, { temperature: 0, responseMimeType: 'application/json' }, { temperature: 0 }]) {
    const res = await fetch(url, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(cfg ? { ...base, generationConfig: cfg } : base) });
    if (res.ok) {
      const j = await res.json();
      return { ok: true, text: (j.candidates?.[0]?.content?.parts || []).filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('') };
    }
    const t = await res.text();
    if (res.status === 400 && !/API_KEY|api key/i.test(t)) continue;
    return { ok: false, status: res.status, body: t };
  }
  return { ok: false, status: 400, body: '' };
}
function errCode(r) {
  if (/API_KEY_INVALID|API key not valid|api key/i.test(r.body)) return 'bad_key';
  if (r.status === 429) return 'quota';
  if (r.status === 403) return 'forbidden';
  return 'gemini_' + r.status;
}
// payload: { image?: base64 jpeg, text?, hint? }
async function analyze(key, payload, { model, signal } = {}) {
  const parts = [{ text: PROMPT }];
  if (payload.image) parts.push({ inline_data: { mime_type: 'image/jpeg', data: payload.image } });
  parts.push({ text: (payload.image ? 'Analyse this photo.' : `The user ate: "${String(payload.text || '').slice(0, 600)}"`) + (payload.hint ? ` User hint: "${String(payload.hint).slice(0, 300)}"` : '') });
  const list = model && model !== 'auto' ? [model] : MODELS;
  let last = 'unknown';
  for (const m of list) {
    const r = await call(key, m, parts, signal);
    if (r.ok) { const out = clean(r.text); if (out) return { ok: true, model: m, ...out }; last = 'unparseable'; continue; }
    last = errCode(r);
    if (last === 'bad_key' || last === 'forbidden') break;
    if (![404, 429, 500, 503].includes(r.status)) break;
  }
  throw Object.assign(new Error(last), { code: last });
}
// ตรวจว่า key ใช้ได้ (ใช้โควตาน้อยมาก)
async function testKey(key) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=50', { headers: { 'x-goog-api-key': key } });
  if (res.ok) { const j = await res.json().catch(() => ({})); return { ok: true, models: (j.models || []).map(m => m.name.replace('models/', '')).filter(n => /flash/.test(n)) }; }
  const t = await res.text();
  return { ok: false, code: errCode({ status: res.status, body: t }) };
}
window.ImyangAI = { analyze, testKey, MODELS };
})();
