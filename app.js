// FitCoach – Schritt 1: Profil, Kalorienzähler, Gewicht, Fotos, Backup.
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r1 = n => Math.round(n * 10) / 10;
const iso = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const todayIso = () => iso(new Date());
const fmtDate = s => new Date(s + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });

const mealByTime = () => { const h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 18 ? 'snack' : 'dinner'; };
const MEALS = { breakfast: 'Frühstück', lunch: 'Mittagessen', dinner: 'Abendessen', snack: 'Snacks' };
const OFF = 'https://world.openfoodfacts.org';
const OFF_FIELDS = 'code,product_name,product_name_de,brands,nutriments,serving_quantity';

const state = { tab: 'today', date: todayIso(), profile: null, progress: 'weight' };

// ---------- Allgemein ----------
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 2200);
}
function openModal(title, html) {
  $('#modalTitle').textContent = title; $('#modalBody').innerHTML = html;
  $('#modal').classList.remove('hidden');
}
function closeModal() { stopScanner(); $('#modal').classList.add('hidden'); $('#modalBody').innerHTML = ''; }
$('#modalClose').onclick = closeModal;
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => {
  if (!state.profile && b.dataset.tab !== 'profile') return toast('Bitte zuerst dein Profil ausfüllen');
  if (b.dataset.tab === state.tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); }
  state.tab = b.dataset.tab; render();
});
$('#prevDay').onclick = () => shiftDay(-1);
$('#nextDay').onclick = () => shiftDay(1);
function shiftDay(n) { const d = new Date(state.date + 'T12:00'); d.setDate(d.getDate() + n); state.date = iso(d); render(); }

async function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
  const dayNav = state.tab === 'today';
  $('#prevDay').style.visibility = $('#nextDay').style.visibility = dayNav ? 'visible' : 'hidden';
  const titles = { progress: 'Fortschritt', training: 'Training', profile: 'Profil', coach: 'Coach' };
  $('#title').textContent = dayNav ? (state.date === todayIso() ? 'Heute' : fmtDate(state.date)) : titles[state.tab];
  document.body.classList.toggle('chat-mode', state.tab === 'coach');
  if (state.tab !== 'training') stopRest();
  const fn = { today: renderToday, progress: renderProgress, training: renderTraining, profile: renderProfile, coach: renderCoach }[state.tab];
  await fn($('#view'));
}

async function currentWeight() {
  const ws = await DB.all('weight');
  const a = Calc.avg7(ws, todayIso());
  return a || state.profile.weight;
}

// ---------- Essen ----------
async function renderToday(v) {
  const p = state.profile;
  const t = Calc.targets(p, await currentWeight());
  const entries = await DB.byDate('food', state.date);
  const acts = await DB.byDate('activity', state.date);
  const actKcal = acts.reduce((s, a) => s + a.kcal, 0);
  const bonus = Math.round(actKcal * Calc.ACTIVITY_SHARE);
  const goal = t.kcal + bonus;
  const sum = Calc.sumDay(entries);
  const left = goal - sum.kcal;
  const pct = Math.min(100, (sum.kcal / goal) * 100);
  const adjLog = (await DB.get('kv', 'adjustLog')) || [];
  const yd = new Date(state.date + 'T12:00'); yd.setDate(yd.getDate() - 1);
  const yEntries = await DB.byDate('food', iso(yd));
  const yMeals = {}; yEntries.forEach(e => { yMeals[e.meal] = Math.round((yMeals[e.meal] || 0) + e.kcal); });
  const lastAdj = adjLog[adjLog.length - 1];
  const showAdj = lastAdj && !lastAdj.seen;
  const bar = (label, val, goal, cls) => `
    <div class="macro"><div class="macro-top"><span>${label}</span><span>${Math.round(val)} / ${goal} g</span></div>
    <div class="bar"><div class="fill ${cls}" style="width:${Math.min(100, val / goal * 100)}%"></div></div></div>`;

  v.innerHTML = `
    ${showAdj ? `<section class="card banner"><h3>Wochen-Check vom Coach</h3><p>${esc(lastAdj.coachText || lastAdj.text)}</p><button id="adjOk" class="secondary full">Verstanden</button></section>` : ''}
    <section class="card summary">
      <div class="ring" style="--p:${pct}">
        <div><strong class="${left < 0 ? 'over' : ''}">${Math.abs(Math.round(left))}</strong><small>${left < 0 ? 'kcal drüber' : 'kcal übrig'}</small></div>
      </div>
      <div class="sum-side">
        <div><small>Ziel</small><b>${goal}</b>${bonus ? `<small class="bonus">inkl. +${bonus} Sport</small>` : ''}</div>
        <div><small>Gegessen</small><b>${Math.round(sum.kcal)}</b></div>
      </div>
    </section>
    <section class="card">${bar('Eiweiß', sum.protein, t.protein, 'p')}${bar('Kohlenhydrate', sum.carbs, t.carbs, 'c')}${bar('Fett', sum.fat, t.fat, 'f')}</section>
    ${Object.entries(MEALS).map(([k, label]) => {
      const list = entries.filter(e => e.meal === k);
      const kc = Math.round(Calc.sumDay(list).kcal);
      return `<section class="card meal">
        <div class="meal-head"><h3>${label}</h3><span>${kc} kcal</span></div>
        ${list.map(e => `<div class="entry" data-id="${e.id}">
          <div><div class="name">${esc(e.name)}</div><small>${e.grams ? e.grams + ' g · ' : ''}E ${r1(e.protein)} · K ${r1(e.carbs)} · F ${r1(e.fat)}</small></div>
          <span>${Math.round(e.kcal)}</span></div>`).join('')}
        <div class="row2"><button class="add" data-meal="${k}">+ Hinzufügen</button>${!list.length && yMeals[k] ? `<button class="add copy" data-copy="${k}">Wie gestern (${yMeals[k]} kcal)</button>` : ''}</div>
      </section>`;
    }).join('')}
    <section class="card meal">
      <div class="meal-head"><h3>Sport</h3><span>${Math.round(actKcal)} kcal</span></div>
      ${acts.map(a => `<div class="entry act" data-id="${a.id}"><div><div class="name">${esc(a.name)}</div><small>${a.minutes} min · ${Math.round(a.kcal * Calc.ACTIVITY_SHARE)} kcal aufs Budget</small></div><span>${Math.round(a.kcal)}</span></div>`).join('')}
      <button class="add" id="addAct">+ Sport eintragen</button>
    </section>`;

  if ($('#adjOk')) $('#adjOk').onclick = async () => { lastAdj.seen = true; await DB.put('kv', adjLog, 'adjustLog'); render(); };
  $('#addAct').onclick = () => openActivity();
  v.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
    for (const e of yEntries.filter(x => x.meal === b.dataset.copy)) { const { id, ...rest } = e; await DB.put('food', { ...rest, date: state.date, createdAt: Date.now() }); }
    toast('Von gestern übernommen'); render();
  });
  v.querySelectorAll('.entry.act').forEach(el => el.onclick = () => openEditActivity(Number(el.dataset.id)));
  v.querySelectorAll('.add[data-meal]').forEach(b => b.onclick = () => openAddFood(b.dataset.meal));
  v.querySelectorAll('.entry:not(.act)').forEach(el => el.onclick = () => openEditEntry(Number(el.dataset.id)));
}

function openAddFood(meal) {
  openModal(`${MEALS[meal]} hinzufügen`, `
    <div class="search-row">
      <input id="q" type="search" placeholder="Lebensmittel suchen, z. B. Skyr" autocomplete="off">
      <button id="scanBtn" class="icon-btn big" aria-label="Barcode scannen">▥</button>
      <label class="icon-btn big photo-btn" aria-label="Essen fotografieren"><svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>
        <input id="foodPhoto" type="file" accept="image/*" capture="environment" hidden></label>
    </div>
    <div id="scanArea"></div>
    <div id="results"><p class="muted">Zuletzt gegessen wird geladen …</p></div>
    <button id="manualBtn" class="secondary full">Eigenes Lebensmittel / Gericht eingeben</button>`);
  const q = $('#q');
  let timer;
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(() => searchFood(q.value.trim(), meal), 450); };
  q.onkeydown = e => { if (e.key === 'Enter') { clearTimeout(timer); searchFood(q.value.trim(), meal); } };
  $('#scanBtn').onclick = () => startScanner(meal);
  $('#manualBtn').onclick = () => openManual(meal);
  $('#foodPhoto').onchange = e => { const f = e.target.files[0]; if (f) analyzePhoto(f, meal); };
  showRecent(meal);
}

async function showRecent(meal) {
  const rec = (await DB.all('recent')).sort((a, b) => b.used - a.used).slice(0, 15);
  const box = $('#results'); if (!box) return;
  if (!rec.length) { box.innerHTML = '<p class="muted">Suche nach einem Lebensmittel oder scanne einen Barcode.</p>'; return; }
  box.innerHTML = '<h4>Zuletzt gegessen</h4>' + rec.map((r, i) => resultRow(r, i)).join('');
  bindResults(box, rec, meal);
}

function resultRow(f, i) {
  return `<button class="result" data-i="${i}"><div><div class="name">${esc(f.name)}</div>
    <small>${esc(f.brand || '')} ${f.brand ? '·' : ''} ${Math.round(f.per100.kcal)} kcal/100 g</small></div><span>›</span></button>`;
}
function bindResults(box, foods, meal) {
  box.querySelectorAll('.result').forEach(b => b.onclick = () => openPortion(foods[Number(b.dataset.i)], meal));
}

function fromOff(p) {
  const n = p.nutriments || {};
  let kcal = n['energy-kcal_100g'];
  if (kcal == null && n['energy_100g'] != null) kcal = n['energy_100g'] / 4.184;
  if (kcal == null) return null;
  return {
    key: 'off:' + p.code,
    name: p.product_name_de || p.product_name || 'Unbenannt',
    brand: (p.brands || '').split(',')[0],
    serving: Number(p.serving_quantity) || null,
    per100: { kcal: Number(kcal), protein: Number(n.proteins_100g || 0), carbs: Number(n.carbohydrates_100g || 0), fat: Number(n.fat_100g || 0) },
  };
}

async function searchFood(term, meal) {
  const box = $('#results'); if (!box) return;
  if (term.length < 2) return showRecent(meal);
  box.innerHTML = '<p class="muted">Suche …</p>';
  try {
    const url = `${OFF}/cgi/search.pl?search_terms=${encodeURIComponent(term)}&search_simple=1&action=process&json=1&page_size=25&lc=de&cc=de&fields=${OFF_FIELDS}`;
    const res = await fetch(url);
    const data = await res.json();
    const foods = (data.products || []).map(fromOff).filter(Boolean);
    if ($('#q')?.value.trim() !== term) return;
    box.innerHTML = foods.length ? foods.map(resultRow).join('') : '<p class="muted">Nichts gefunden. Probier einen anderen Begriff oder gib es selbst ein.</p>';
    bindResults(box, foods, meal);
  } catch (e) {
    box.innerHTML = '<p class="muted">Suche gerade nicht erreichbar (offline?). Du kannst das Lebensmittel selbst eingeben.</p>';
  }
}

async function lookupBarcode(code, meal) {
  const box = $('#results'); if (box) box.innerHTML = '<p class="muted">Suche Barcode ' + esc(code) + ' …</p>';
  try {
    const res = await fetch(`${OFF}/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`);
    const data = await res.json();
    const f = data.status === 1 && data.product ? fromOff({ ...data.product, code }) : null;
    if (f) return openPortion(f, meal);
    if (box) box.innerHTML = '<p class="muted">Produkt nicht in der Datenbank. Gib die Werte von der Verpackung selbst ein.</p>';
  } catch (e) {
    if (box) box.innerHTML = '<p class="muted">Keine Verbindung zur Datenbank.</p>';
  }
}

// Barcode-Scanner: nutzt BarcodeDetector, sonst ZXing (iPhone/Safari).
let scanCtl = null;
function stopScanner() { if (scanCtl) { try { scanCtl.stop(); } catch (e) {} scanCtl = null; } }
async function loadZXing() {
  if (window.ZXingBrowser) return;
  await new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'vendor/zxing-browser.min.js';
    s.onload = ok; s.onerror = fail; document.head.appendChild(s);
  });
}
async function startScanner(meal) {
  stopScanner();
  const area = $('#scanArea');
  area.innerHTML = `<div class="scanner"><video id="cam" playsinline muted></video><div class="scanline"></div></div>
    <div class="search-row"><input id="code" inputmode="numeric" placeholder="oder Barcode-Nummer eintippen"><button id="codeGo" class="secondary">OK</button></div>`;
  $('#codeGo').onclick = () => { const c = $('#code').value.trim(); if (c) { stopScanner(); area.innerHTML = ''; lookupBarcode(c, meal); } };
  const done = code => { stopScanner(); area.innerHTML = ''; if (navigator.vibrate) navigator.vibrate(60); lookupBarcode(code, meal); };
  const video = $('#cam');
  try {
    if ('BarcodeDetector' in window) {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      video.srcObject = stream; await video.play();
      const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
      let alive = true;
      scanCtl = { stop() { alive = false; stream.getTracks().forEach(t => t.stop()); } };
      const loop = async () => {
        if (!alive) return;
        try { const c = await det.detect(video); if (c.length) return done(c[0].rawValue); } catch (e) {}
        requestAnimationFrame(loop);
      };
      loop();
    } else {
      await loadZXing();
      const reader = new ZXingBrowser.BrowserMultiFormatReader();
      scanCtl = await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, video, (result) => {
        if (result) done(result.getText());
      });
    }
  } catch (e) {
    area.querySelector('.scanner').innerHTML = '<p class="muted pad">Kamera nicht verfügbar. Erlaube den Kamerazugriff oder tippe die Nummer ein.</p>';
  }
}

function openPortion(f, meal) {
  stopScanner();
  const def = f.lastGrams || f.serving || 100;
  openModal(f.name, `
    <p class="muted">${esc(f.brand || '')}</p>
    <div class="per100">pro 100 g: <b>${Math.round(f.per100.kcal)} kcal</b> · E ${r1(f.per100.protein)} · K ${r1(f.per100.carbs)} · F ${r1(f.per100.fat)}</div>
    <label>Menge in Gramm<input id="grams" type="number" inputmode="decimal" value="${def}"></label>
    ${f.serving ? `<button class="chip" data-g="${f.serving}">1 Portion (${f.serving} g)</button>` : ''}
    <button class="chip" data-g="100">100 g</button>
    <label>Mahlzeit<select id="meal">${Object.entries(MEALS).map(([k, l]) => `<option value="${k}" ${k === meal ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <div id="calc" class="calc"></div>
    <button id="save" class="primary full">Eintragen</button>`);
  const g = $('#grams');
  const upd = () => {
    const x = Number(g.value) || 0;
    $('#calc').innerHTML = `<b>${Math.round(f.per100.kcal * x / 100)} kcal</b> · E ${r1(f.per100.protein * x / 100)} g · K ${r1(f.per100.carbs * x / 100)} g · F ${r1(f.per100.fat * x / 100)} g`;
  };
  g.oninput = upd; upd();
  document.querySelectorAll('.chip').forEach(c => c.onclick = () => { g.value = c.dataset.g; upd(); });
  $('#save').onclick = async () => {
    const x = Number(g.value) || 0;
    if (x <= 0) return toast('Bitte Menge eingeben');
    await DB.put('food', {
      date: state.date, meal: $('#meal').value, name: f.name, grams: x,
      kcal: f.per100.kcal * x / 100, protein: f.per100.protein * x / 100, carbs: f.per100.carbs * x / 100, fat: f.per100.fat * x / 100,
      source: f.key, per100: f.per100, createdAt: Date.now(),
    });
    await DB.put('recent', { ...f, key: f.key, lastGrams: x, used: Date.now() });
    closeModal(); toast('Eingetragen'); render();
  };
}

// Essen per Foto: Bild geht einmalig an Gemini, wird nicht gespeichert.
async function analyzePhoto(file, meal) {
  if (!(await Coach.settings()).key) { openModal('Coach nicht verbunden', '<p>Für die Foto-Erkennung braucht es den kostenlosen KI-Schlüssel. Richte ihn im Coach-Tab ein.</p>'); return; }
  const blob = await compress(file, 1024);
  const url = URL.createObjectURL(blob);
  openModal('Foto wird analysiert', `<img class="food-img" src="${url}" alt=""><p class="muted">Der Coach schaut sich dein Essen an …</p>`);
  const data = (await b64(blob)).split(',')[1];
  const prompt = `Analysiere das Essen auf dem Foto. Erkenne jede Komponente, schätze die Menge in Gramm realistisch (Tellergröße, Besteck als Maßstab) und die Nährwerte.
Antworte nur mit JSON: {"items": [{"name": "deutscher Name", "grams": 0, "kcal": 0, "protein": 0, "carbs": 0, "fat": 0}], "comment": "1 kurzer Satz, z. B. Unsicherheit oder Tipp"}
Wenn kein Essen zu sehen ist: {"items": [], "comment": "Kein Essen erkannt."}`;
  try {
    const raw = await Coach.generate({ contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/jpeg', data } }, { text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.3 } });
    const j = Coach.parseJson(raw) || {};
    const items = (j.items || []).filter(i => i && i.name).map(i => ({ ...i, g0: Number(i.grams) || 100 }));
    if (!items.length) { $('#modalBody').innerHTML = `<img class="food-img" src="${url}"><p>${esc(j.comment || 'Kein Essen erkannt.')}</p>`; return; }
    $('#modalTitle').textContent = 'Erkannt';
    $('#modalBody').innerHTML = `<img class="food-img" src="${url}" alt="">
      ${j.comment ? `<p class="muted small">${esc(j.comment)}</p>` : ''}
      ${items.map((it, i) => `<div class="pitem"><label class="pchk"><input type="checkbox" data-i="${i}" checked><span>${esc(it.name)}</span></label>
        <div class="pg"><input type="number" inputmode="numeric" data-g="${i}" value="${Math.round(it.g0)}"><small>g</small><b data-k="${i}">${Math.round(it.kcal)} kcal</b></div></div>`).join('')}
      <label>Mahlzeit<select id="pMeal">${Object.entries(MEALS).map(([k, l]) => `<option value="${k}" ${k === meal ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div id="pSum" class="calc"></div>
      <p class="muted small">Schätzung der KI, prüf die Mengen kurz. Das Foto wird nicht gespeichert.</p>
      <button id="pSave" class="primary full">Eintragen</button>`;
    const factor = i => (Number($(`[data-g="${i}"]`).value) || 0) / items[i].g0;
    const upd = () => {
      let k = 0;
      items.forEach((it, i) => { const kc = it.kcal * factor(i); $(`[data-k="${i}"]`).textContent = `${Math.round(kc)} kcal`; if ($(`[data-i="${i}"]`).checked) k += kc; });
      $('#pSum').innerHTML = `<b>Gesamt ${Math.round(k)} kcal</b>`;
    };
    document.querySelectorAll('.pitem input').forEach(x => x.oninput = upd); upd();
    $('#pSave').onclick = async () => {
      const m = $('#pMeal').value; let n = 0;
      for (let i = 0; i < items.length; i++) {
        if (!$(`[data-i="${i}"]`).checked) continue;
        const it = items[i], f = factor(i), g = Math.round(it.g0 * f);
        const per100 = it.g0 ? { kcal: it.kcal / it.g0 * 100, protein: (+it.protein || 0) / it.g0 * 100, carbs: (+it.carbs || 0) / it.g0 * 100, fat: (+it.fat || 0) / it.g0 * 100 } : null;
        await DB.put('food', { date: state.date, meal: m, name: it.name, grams: g, kcal: it.kcal * f, protein: (+it.protein || 0) * f, carbs: (+it.carbs || 0) * f, fat: (+it.fat || 0) * f,
          per100, source: 'photo', createdAt: Date.now() });
        if (per100) await DB.put('recent', { key: 'photo:' + it.name.toLowerCase(), name: it.name, brand: 'Foto', per100, lastGrams: g, used: Date.now() });
        n++;
      }
      URL.revokeObjectURL(url); closeModal(); toast(`${n} ${n === 1 ? 'Eintrag' : 'Einträge'} gespeichert`); render();
    };
  } catch (e) {
    $('#modalBody').innerHTML = `<img class="food-img" src="${url}"><p>${esc(e.message)}</p><p class="muted small">Du kannst das Essen auch suchen oder dem Coach schreiben.</p>`;
  }
}

function openManual(meal) {
  openModal('Selbst eingeben', `
    <p class="muted">Werte von der Verpackung oder geschätzt. Wird für später gespeichert.</p>
    <label>Name<input id="mName" placeholder="z. B. Omas Lasagne"></label>
    <div class="seg"><button class="active" data-mode="100">pro 100 g</button><button data-mode="total">Gesamte Portion</button></div>
    <div class="grid2">
      <label>kcal<input id="mK" type="number" inputmode="decimal"></label>
      <label>Eiweiß g<input id="mP" type="number" inputmode="decimal"></label>
      <label>Kohlenh. g<input id="mC" type="number" inputmode="decimal"></label>
      <label>Fett g<input id="mF" type="number" inputmode="decimal"></label>
    </div>
    <label id="gWrap">Gegessene Menge in Gramm<input id="mG" type="number" inputmode="decimal" value="100"></label>
    <button id="mSave" class="primary full">Eintragen</button>`);
  let mode = '100';
  document.querySelectorAll('.seg button').forEach(b => b.onclick = () => {
    mode = b.dataset.mode;
    document.querySelectorAll('.seg button').forEach(x => x.classList.toggle('active', x === b));
    $('#gWrap').style.display = mode === '100' ? '' : 'none';
  });
  $('#mSave').onclick = async () => {
    const name = $('#mName').value.trim();
    const v = id => Number($(id).value) || 0;
    if (!name || !v('#mK')) return toast('Name und kcal angeben');
    if (mode === '100') {
      const f = { key: 'own:' + name.toLowerCase(), name, brand: 'Eigenes', serving: null,
        per100: { kcal: v('#mK'), protein: v('#mP'), carbs: v('#mC'), fat: v('#mF') } };
      const x = v('#mG') || 100;
      await DB.put('food', { date: state.date, meal, name, grams: x, kcal: f.per100.kcal * x / 100, protein: f.per100.protein * x / 100,
        carbs: f.per100.carbs * x / 100, fat: f.per100.fat * x / 100, source: f.key, per100: f.per100, createdAt: Date.now() });
      await DB.put('recent', { ...f, lastGrams: x, used: Date.now() });
    } else {
      await DB.put('food', { date: state.date, meal, name, grams: null, kcal: v('#mK'), protein: v('#mP'), carbs: v('#mC'), fat: v('#mF'),
        source: 'own-total', createdAt: Date.now() });
    }
    closeModal(); toast('Eingetragen'); render();
  };
}

async function openEditEntry(id) {
  const all = await DB.byDate('food', state.date);
  const e = all.find(x => x.id === id); if (!e) return;
  openModal(e.name, `
    ${e.per100 ? `<label>Menge in Gramm<input id="eG" type="number" inputmode="decimal" value="${e.grams}"></label>` : `<p>${Math.round(e.kcal)} kcal</p>`}
    <label>Mahlzeit<select id="eM">${Object.entries(MEALS).map(([k, l]) => `<option value="${k}" ${k === e.meal ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <button id="eSave" class="primary full">Speichern</button>
    <button id="eDel" class="danger full">Löschen</button>`);
  $('#eSave').onclick = async () => {
    e.meal = $('#eM').value;
    if (e.per100) {
      const x = Number($('#eG').value) || 0;
      Object.assign(e, { grams: x, kcal: e.per100.kcal * x / 100, protein: e.per100.protein * x / 100, carbs: e.per100.carbs * x / 100, fat: e.per100.fat * x / 100 });
    }
    await DB.put('food', e); closeModal(); render();
  };
  $('#eDel').onclick = async () => { await DB.del('food', id); closeModal(); toast('Gelöscht'); render(); };
}

// ---------- Sport ----------
const SPORTS = { 'Hockey': 8, 'Krafttraining': 5, 'Joggen': 9.8, 'Radfahren': 7, 'Fußball': 7, 'Schwimmen': 6, 'Spazieren': 3.5, 'Wandern': 6 };
async function openActivity() {
  const w = await currentWeight();
  openModal('Sport eintragen', `
    <p class="muted small">Schneller geht's im Coach: einfach „2 Stunden Hockey gespielt“ schreiben.</p>
    <label>Sportart<select id="aS">${Object.keys(SPORTS).map(k => `<option>${k}</option>`).join('')}<option value="">Andere …</option></select></label>
    <label id="aOW" style="display:none">Name<input id="aO" placeholder="z. B. Tennis"></label>
    <label>Dauer (Minuten)<input id="aM" type="number" inputmode="numeric" value="60"></label>
    <label>Verbrauch (kcal), geschätzt oder von der Uhr<input id="aK" type="number" inputmode="numeric"></label>
    <p class="muted small">${Math.round(Calc.ACTIVITY_SHARE * 100)} % davon kommen auf dein Tagesbudget.</p>
    <button id="aSave" class="primary full">Eintragen</button>`);
  const est = () => { const met = SPORTS[$('#aS').value] || 6; $('#aK').value = Math.round(met * w * (Number($('#aM').value) || 0) / 60); };
  $('#aS').onchange = () => { $('#aOW').style.display = $('#aS').value ? 'none' : ''; est(); };
  $('#aM').oninput = est; est();
  $('#aSave').onclick = async () => {
    const name = $('#aS').value || $('#aO').value.trim() || 'Sport';
    await DB.put('activity', { date: state.date, name, minutes: Number($('#aM').value) || 0, kcal: Number($('#aK').value) || 0, createdAt: Date.now() });
    closeModal(); toast('Sport eingetragen'); render();
  };
}
async function openEditActivity(id) {
  const a = (await DB.byDate('activity', state.date)).find(x => x.id === id); if (!a) return;
  openModal(a.name, `<label>Dauer (Minuten)<input id="eaM" type="number" value="${a.minutes}"></label>
    <label>Verbrauch (kcal)<input id="eaK" type="number" value="${Math.round(a.kcal)}"></label>
    <button id="eaS" class="primary full">Speichern</button><button id="eaD" class="danger full">Löschen</button>`);
  $('#eaS').onclick = async () => { a.minutes = Number($('#eaM').value) || 0; a.kcal = Number($('#eaK').value) || 0; await DB.put('activity', a); closeModal(); render(); };
  $('#eaD').onclick = async () => { await DB.del('activity', id); closeModal(); render(); };
}

// ---------- Coach ----------
const md = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
async function renderCoach(v) {
  const s = await Coach.settings();
  if (!s.key) {
    v.innerHTML = `<section class="card intro"><h2>Dein Coach wartet</h2>
      <p>Damit der Coach antworten kann, brauchst du einen kostenlosen KI-Schlüssel von Google. Das dauert zwei Minuten:</p>
      <ol class="steps"><li>Öffne <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> und melde dich mit einem Google-Konto an.</li>
      <li>Tippe auf „API-Schlüssel erstellen“ und kopiere ihn.</li><li>Füge ihn hier ein.</li></ol>
      <label>KI-Schlüssel<input id="kIn" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="AIza…"></label>
      <button id="kSave" class="primary full">Verbinden</button>
      <p class="muted small">🔒 Der Schlüssel bleibt nur auf diesem Handy. Was du dem Coach schreibst, und deine Tageswerte gehen zur Beantwortung an Google. Fotos gehen nie raus.</p></section>`;
    $('#kSave').onclick = () => saveKey($('#kIn').value.trim());
    return;
  }
  const msgs = await DB.all('chat');
  v.innerHTML = `<div id="chat">${msgs.length ? '' : `<div class="msg bot">Hi ${esc(state.profile.name || '')}! Ich bin dein Coach. Sag mir einfach, was du gegessen oder trainiert hast, z. B. „2 Brötchen mit Käse zum Frühstück“ oder „2 Stunden Hockey gespielt“. Oder frag mich, was du heute noch essen kannst.</div>`}
    ${msgs.map(msgHtml).join('')}</div>
    <div id="chips">${['Was kann ich heute noch essen?', 'Wie läuft meine Woche?', 'Eiweißreicher Snack?'].map(c => `<button class="chip">${c}</button>`).join('')}</div>
    <form id="chatForm"><label class="icon-btn photo-btn chatcam" aria-label="Essen fotografieren"><svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><input id="chatPhoto" type="file" accept="image/*" capture="environment" hidden></label><textarea id="chatIn" rows="1" placeholder="Schreib deinem Coach …"></textarea><button class="primary send" aria-label="Senden">↑</button></form>`;
  const box = $('#chat'); box.scrollTop = box.scrollHeight; window.scrollTo(0, document.body.scrollHeight);
  const inp = $('#chatIn');
  inp.oninput = () => { inp.style.height = 'auto'; inp.style.height = Math.min(120, inp.scrollHeight) + 'px'; };
  $('#chatForm').onsubmit = e => { e.preventDefault(); send(inp.value.trim()); };
  inp.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); send(inp.value.trim()); } };
  v.querySelectorAll('#chips .chip').forEach(c => c.onclick = () => send(c.textContent));
  v.querySelectorAll('.diag').forEach(c => c.onclick = runDiagnose);
  $('#chatPhoto').onchange = e => { const f = e.target.files[0]; if (f) { state.date = todayIso(); analyzePhoto(f, mealByTime()); } };
}
function msgHtml(m) {
  const logs = (m.logged || []).map(l => `<div class="logged">✓ ${esc(l)}</div>`).join('');
  const diag = m.error ? `<button class="chip diag">Verbindung prüfen</button>` : '';
  return `<div class="msg ${m.role === 'user' ? 'me' : 'bot'}">${md(m.text)}${logs}${diag}</div>`;
}
async function saveKey(key) {
  if (!key) return toast('Bitte Schlüssel einfügen');
  toast('Prüfe Schlüssel …');
  try { await Coach.connect(key); toast('Coach verbunden'); render(); }
  catch (e) { openModal('Verbindung fehlgeschlagen', `<p>${esc(e.message)}</p>${e.raw ? `<p class="muted small">Details: ${esc(e.raw)}</p>` : ''}`); }
}
async function runDiagnose() {
  openModal('Verbindung prüfen', '<p class="muted">Teste den KI-Zugang …</p>');
  const r = await Coach.diagnose();
  $('#modalBody').innerHTML = `<p>${r.ok ? `✓ Alles in Ordnung. Der Coach nutzt <b>${esc(r.model)}</b>.` : `✕ ${esc(r.error || 'Fehler')}`}</p>
    <details><summary class="muted small">Technische Details</summary><pre class="log">${esc(r.log.join('\n'))}</pre></details>
    ${r.ok ? '' : '<p class="muted small">Tipp: Erstelle auf aistudio.google.com/apikey einen neuen Schlüssel und speichere ihn im Profil neu.</p>'}`;
}
let sending = false;
async function send(text) {
  if (!text || sending) return;
  sending = true;
  const box = $('#chat');
  await DB.put('chat', { role: 'user', text, at: Date.now() });
  box.insertAdjacentHTML('beforeend', msgHtml({ role: 'user', text }) + '<div class="msg bot typing"><span></span><span></span><span></span></div>');
  $('#chatIn').value = ''; $('#chatIn').style.height = 'auto';
  box.scrollTop = box.scrollHeight; window.scrollTo(0, document.body.scrollHeight);
  try {
    const out = await Coach.ask(text);
    const logged = [];
    const today = todayIso();
    for (const f of out.foods || []) {
      const g = Number(f.grams) || 0;
      const per100 = g > 0 ? { kcal: f.kcal / g * 100, protein: f.protein / g * 100, carbs: f.carbs / g * 100, fat: f.fat / g * 100 } : null;
      await DB.put('food', { date: today, meal: MEALS[f.meal] ? f.meal : 'snack', name: f.name, grams: g || null, kcal: +f.kcal || 0, protein: +f.protein || 0,
        carbs: +f.carbs || 0, fat: +f.fat || 0, per100, source: 'coach', createdAt: Date.now() });
      logged.push(`${f.name} · ${Math.round(f.kcal)} kcal → ${MEALS[f.meal] || 'Snacks'}`);
    }
    for (const a of out.activities || []) {
      await DB.put('activity', { date: today, name: a.name, minutes: Math.round(+a.minutes || 0), kcal: Math.round(+a.kcal || 0), source: 'coach', createdAt: Date.now() });
      logged.push(`${a.name} · ${Math.round(a.minutes)} min · ${Math.round(a.kcal)} kcal (+${Math.round(a.kcal * Calc.ACTIVITY_SHARE)} aufs Budget)`);
    }
    await DB.put('chat', { role: 'bot', text: out.reply || 'Erledigt.', logged, at: Date.now() });
  } catch (e) {
    await DB.put('chat', { role: 'bot', text: '⚠️ ' + e.message, error: true, at: Date.now() });
  }
  sending = false;
  if (state.tab === 'coach') render();
}

// Wöchentlicher Check: läuft beim Öffnen, höchstens alle 7 Tage
async function weeklyCheck() {
  const p = state.profile; if (!p) return;
  const today = todayIso();
  if (p.lastAdjust) {
    const days = (new Date(today) - new Date(p.lastAdjust)) / 864e5;
    if (days < 7) return;
  } else if (!p.createdAt) { p.createdAt = today; await DB.put('kv', p, 'profile'); return; }
  else if ((new Date(today) - new Date(p.createdAt)) / 864e5 < 14) return;
  const ws = await DB.all('weight');
  let logged = 0;
  for (let i = 1; i <= 7; i++) { const d = new Date(); d.setDate(d.getDate() - i); if ((await DB.byDate('food', iso(d))).length) logged++; }
  const r = Calc.weeklyAdjust(p, ws, logged, today);
  let text;
  if (r.skip) text = `Diese Woche keine Anpassung: ${r.skip}`;
  else {
    const dir = r.actual < 0 ? 'abgenommen' : 'zugenommen';
    const de = n => r1(n).toLocaleString('de-DE');
    const base = `Dein 7-Tage-Schnitt ist von ${de(r.before)} auf ${de(r.now)} kg gegangen (${de(Math.abs(r.actual))} kg ${dir}, Ziel: ${r.expected > 0 ? '+' : ''}${de(r.expected)} kg/Woche).`;
    if (r.change) { p.kcalAdjust = (Number(p.kcalAdjust) || 0) + r.change; text = `${base} Dein Tagesziel ändert sich um ${r.change > 0 ? '+' : ''}${r.change} kcal.`; }
    else text = `${base} Das passt, dein Ziel bleibt gleich.`;
  }
  p.lastAdjust = today;
  await DB.put('kv', p, 'profile'); state.profile = p;
  const log = (await DB.get('kv', 'adjustLog')) || [];
  const entry = { date: today, text, change: r.change || 0 };
  log.push(entry); await DB.put('kv', log, 'adjustLog');
  if (!r.skip && (await Coach.settings()).key) {
    entry.coachText = await Coach.explainAdjust(text);
    if (entry.coachText) entry.coachText += `\n\n(${text})`;
    await DB.put('kv', log, 'adjustLog');
  }
}

// ---------- Fortschritt (Gewicht + Fotos) ----------
async function renderProgress(v) {
  v.innerHTML = `<div class="seg top" id="prSeg"><button data-p="weight" class="${state.progress === 'weight' ? 'active' : ''}">Gewicht</button><button data-p="photos" class="${state.progress === 'photos' ? 'active' : ''}">Fotos</button><button data-p="stats" class="${state.progress === 'stats' ? 'active' : ''}">Statistik</button></div><div id="prBody"></div>`;
  v.querySelectorAll('#prSeg button').forEach(b => b.onclick = () => { state.progress = b.dataset.p; render(); });
  const body = $('#prBody');
  if (state.progress === 'photos') return renderPhotos(body);
  if (state.progress === 'stats') return renderStats(body);
  return renderWeight(body);
}

async function renderStats(v) {
  const p = state.profile;
  const days = [];
  for (let i = 0; i < 28; i++) { const d = new Date(); d.setDate(d.getDate() - i); days.push(iso(d)); }
  const foodAll = await DB.all('food');
  const byDay = {}; foodAll.forEach(f => { (byDay[f.date] ||= []).push(f); });
  const logged = days.filter(d => byDay[d]?.length);
  let streak = 0; for (const d of days) { if (byDay[d]?.length) streak++; else if (d !== todayIso()) break; }
  const t = Calc.targets(p, await currentWeight());
  const last7 = days.slice(0, 7).filter(d => byDay[d]?.length && d !== todayIso());
  const avg = k => last7.length ? last7.reduce((s, d) => s + Calc.sumDay(byDay[d])[k], 0) / last7.length : 0;
  const ws = (await DB.all('workouts')).filter(w => w.finishedAt);
  const w28 = ws.filter(w => w.date >= days[27]).length;
  const bars = days.slice(0, 14).reverse().map(d => { const k = byDay[d] ? Calc.sumDay(byDay[d]).kcal : 0; return { d, k }; });
  const max = Math.max(t.kcal * 1.3, ...bars.map(b => b.k));
  v.innerHTML = `
    <section class="card stats">
      <div><small>Tage in Folge</small><b>${streak} 🔥</b></div>
      <div><small>Eingetragen (28 T.)</small><b>${logged.length} Tage</b></div>
      <div><small>Ø kcal (7 T.)</small><b>${Math.round(avg('kcal')) || '–'}</b></div>
      <div><small>Ø Eiweiß (7 T.)</small><b>${Math.round(avg('protein')) || '–'} g</b></div>
      <div><small>Trainings (28 T.)</small><b>${w28}</b></div>
      <div><small>Rekorde gesamt</small><b>${ws.reduce((n, w) => n + (w.prs || []).length, 0)}</b></div>
    </section>
    <section class="card"><h3>Kalorien, letzte 14 Tage</h3>
      <div class="kbars">${bars.map(b => `<div class="kb"><div class="kbf ${b.k > t.kcal * 1.05 ? 'over' : ''}" style="height:${(b.k / max) * 100}%"></div><small>${new Date(b.d + 'T12:00').getDate()}</small></div>`).join('')}
      <div class="kline" style="bottom:calc(18px + ${(t.kcal / max).toFixed(3)} * 142px)"></div></div>
      <p class="legend"><span class="linel"></span>Tagesziel ${t.kcal} kcal</p>
    </section>`;
}

// ---------- Gewicht ----------
async function renderWeight(v) {
  const ws = (await DB.all('weight')).sort((a, b) => a.date.localeCompare(b.date));
  const today = ws.find(w => w.date === todayIso());
  const avgNow = Calc.avg7(ws, todayIso());
  const d7 = new Date(); d7.setDate(d7.getDate() - 7);
  const avgPrev = Calc.avg7(ws, iso(d7));
  const diff = avgNow && avgPrev ? avgNow - avgPrev : null;

  v.innerHTML = `
    <section class="card">
      <label>Gewicht heute (kg)<div class="search-row"><input id="wIn" type="number" inputmode="decimal" step="0.1" value="${today ? today.kg : ''}" placeholder="z. B. 82,4"><button id="wSave" class="primary">Speichern</button></div></label>
      <p class="muted small">Tipp: jeden Morgen nach dem Aufstehen, vor dem Essen wiegen.</p>
    </section>
    <section class="card stats">
      <div><small>7-Tage-Schnitt</small><b>${avgNow ? r1(avgNow) + ' kg' : '–'}</b></div>
      <div><small>vs. Vorwoche</small><b class="${diff == null ? '' : diff <= 0 ? 'good' : 'warn'}">${diff == null ? '–' : (diff > 0 ? '+' : '') + r1(diff) + ' kg'}</b></div>
    </section>
    <section class="card">${chart(ws)}</section>
    <section class="card"><h3>Verlauf</h3>
      ${ws.slice().reverse().slice(0, 60).map(w => `<div class="entry" data-d="${w.date}"><div>${fmtDate(w.date)}</div><span>${r1(w.kg)} kg</span></div>`).join('') || '<p class="muted">Noch keine Einträge.</p>'}
    </section>`;

  $('#wSave').onclick = async () => {
    const kg = Number(String($('#wIn').value).replace(',', '.'));
    if (!(kg > 25 && kg < 400)) return toast('Bitte gültiges Gewicht eingeben');
    await DB.put('weight', { date: todayIso(), kg });
    toast('Gewicht gespeichert'); render();
  };
  v.querySelectorAll('.entry').forEach(el => el.onclick = () => {
    const w = ws.find(x => x.date === el.dataset.d);
    openModal(fmtDate(w.date), `<label>Gewicht (kg)<input id="ew" type="number" inputmode="decimal" step="0.1" value="${w.kg}"></label>
      <button id="ewS" class="primary full">Speichern</button><button id="ewD" class="danger full">Löschen</button>`);
    $('#ewS').onclick = async () => { await DB.put('weight', { date: w.date, kg: Number($('#ew').value) }); closeModal(); render(); };
    $('#ewD').onclick = async () => { await DB.del('weight', w.date); closeModal(); render(); };
  });
}

function chart(ws) {
  const pts = ws.slice(-60);
  if (pts.length < 2) return '<p class="muted">Ab zwei Einträgen siehst du hier deinen Verlauf.</p>';
  const W = 340, H = 160, P = 24;
  const avg = pts.map(p => Calc.avg7(ws, p.date));
  const all = pts.map(p => p.kg).concat(avg);
  const min = Math.min(...all) - 0.5, max = Math.max(...all) + 0.5;
  const x = i => P + (i / (pts.length - 1)) * (W - 2 * P);
  const y = k => H - P - ((k - min) / (max - min)) * (H - 2 * P);
  const line = avg.map((a, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(a).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Gewichtsverlauf">
    <text x="${P}" y="14" class="axis">${r1(max)} kg</text><text x="${P}" y="${H - 6}" class="axis">${r1(min)} kg</text>
    ${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.kg).toFixed(1)}" r="2.5" class="dot"/>`).join('')}
    <path d="${line}" class="trend"/></svg>
    <p class="legend"><span class="dotl"></span>Tageswert <span class="linel"></span>7-Tage-Schnitt</p>`;
}

// ---------- Fotos ----------
function weekKey(dateStr) {
  const d = new Date(dateStr + 'T12:00');
  const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day + 3);
  const firstThu = new Date(d.getFullYear(), 0, 4);
  const wk = 1 + Math.round(((d - firstThu) / 864e5 - 3 + ((firstThu.getDay() + 6) % 7)) / 7);
  return `KW ${wk} / ${d.getFullYear()}`;
}

async function loadImage(file) {
  try { return await createImageBitmap(file); } catch (e) {
    const url = URL.createObjectURL(file);
    try { return await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; }); }
    finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
}
async function compress(file, max = 1200) {
  const img = await loadImage(file);
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
}

const urls = [];
function blobUrl(b) { const u = URL.createObjectURL(b); urls.push(u); return u; }

async function renderPhotos(v) {
  urls.splice(0).forEach(u => URL.revokeObjectURL(u));
  const ps = (await DB.all('photos')).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const thisWeek = weekKey(todayIso());
  const hasThisWeek = ps.some(p => weekKey(p.date) === thisWeek);
  const groups = {};
  ps.forEach(p => (groups[weekKey(p.date)] ||= []).push(p));

  v.innerHTML = `
    <section class="card">
      <p>${hasThisWeek ? '✓ Foto für diese Woche ist drin.' : 'Für diese Woche fehlt noch dein Fortschrittsfoto.'}</p>
      <div class="grid2">
        ${['front', 'side', 'back'].map(pose => `<label class="upload">${{ front: 'Vorne', side: 'Seite', back: 'Hinten' }[pose]}
          <input type="file" accept="image/*" capture="environment" data-pose="${pose}" hidden><span>+ Foto</span></label>`).join('')}
        <button id="cmp" class="secondary" ${Object.keys(groups).length < 2 ? 'disabled' : ''}>Vergleichen</button>
      </div>
      <p class="muted small">🔒 Fotos bleiben nur auf diesem Handy und werden nirgends hochgeladen. Tipp: gleiches Licht, gleiche Uhrzeit, gleiche Pose.</p>
    </section>
    ${Object.entries(groups).map(([wk, list]) => `<section class="card"><h3>${wk}</h3><div class="thumbs">
      ${list.map(p => `<figure data-id="${p.id}"><img src="${blobUrl(p.blob)}" alt=""><figcaption>${{ front: 'Vorne', side: 'Seite', back: 'Hinten' }[p.pose] || ''}</figcaption></figure>`).join('')}
    </div></section>`).join('')}`;

  v.querySelectorAll('input[type=file]').forEach(inp => inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    toast('Speichere …');
    const blob = await compress(f);
    await DB.put('photos', { date: todayIso(), pose: inp.dataset.pose, blob, createdAt: Date.now() });
    toast('Foto gespeichert'); render();
  });
  v.querySelectorAll('figure').forEach(fig => fig.onclick = () => {
    const p = ps.find(x => x.id === Number(fig.dataset.id));
    openModal(`${fmtDate(p.date)}`, `<img class="full-img" src="${blobUrl(p.blob)}" alt=""><button id="pDel" class="danger full">Foto löschen</button>`);
    $('#pDel').onclick = async () => { await DB.del('photos', p.id); closeModal(); render(); };
  });
  const cmp = $('#cmp');
  if (cmp) cmp.onclick = () => openCompare(groups);
}

function openCompare(groups) {
  const weeks = Object.keys(groups);
  const opts = sel => weeks.map((w, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${w}</option>`).join('');
  openModal('Vergleich', `
    <div class="grid2"><select id="cA">${opts(weeks.length - 1)}</select><select id="cB">${opts(0)}</select></div>
    <div class="seg" id="poseSeg"><button class="active" data-p="front">Vorne</button><button data-p="side">Seite</button><button data-p="back">Hinten</button></div>
    <div class="compare" id="cmpOut"></div>`);
  let pose = 'front';
  const draw = () => {
    const pick = i => (groups[weeks[i]].find(p => p.pose === pose) || null);
    const a = pick(Number($('#cA').value)), b = pick(Number($('#cB').value));
    const cell = (p, w) => p ? `<figure><img src="${blobUrl(p.blob)}"><figcaption>${weeks[w]}</figcaption></figure>` : `<figure class="empty"><span>kein Foto</span></figure>`;
    $('#cmpOut').innerHTML = cell(a, Number($('#cA').value)) + cell(b, Number($('#cB').value));
  };
  $('#cA').onchange = $('#cB').onchange = draw;
  document.querySelectorAll('#poseSeg button').forEach(b => b.onclick = () => {
    pose = b.dataset.p; document.querySelectorAll('#poseSeg button').forEach(x => x.classList.toggle('active', x === b)); draw();
  });
  draw();
}

// ---------- Profil ----------
async function renderProfile(v) {
  const p = state.profile || { sex: 'm', activity: 1.55, goal: 'maintain' };
  const t = state.profile ? Calc.targets(p, await currentWeight()) : null;
  v.innerHTML = `
    ${!state.profile ? `<section class="card intro"><h2>Willkommen bei FitCoach 👋</h2><p>Erzähl mir kurz etwas über dich, dann berechne ich deinen Tagesbedarf. Alles bleibt nur auf diesem Handy.</p></section>` : ''}
    <section class="card">
      <label>Name<input id="pName" value="${esc(p.name || '')}" placeholder="Wie soll dich der Coach nennen?"></label>
      <div class="seg" id="sexSeg"><button data-s="m" class="${p.sex !== 'f' ? 'active' : ''}">Männlich</button><button data-s="f" class="${p.sex === 'f' ? 'active' : ''}">Weiblich</button></div>
      <div class="grid2">
        <label>Geburtsdatum<input id="pBirth" type="date" value="${p.birth || ''}"></label>
        <label>Größe (cm)<input id="pH" type="number" inputmode="numeric" value="${p.height || ''}"></label>
        <label>Gewicht (kg)<input id="pW" type="number" inputmode="decimal" step="0.1" value="${p.weight || ''}"></label>
        <label>Zielgewicht (kg)<input id="pTW" type="number" inputmode="decimal" step="0.1" value="${p.targetWeight || ''}"></label>
      </div>
      <label>Alltag &amp; Sport<select id="pAct">${Object.entries(Calc.ACTIVITY).map(([k, l]) => `<option value="${k}" ${Number(k) === Number(p.activity) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Ziel<select id="pGoal">${Object.entries(Calc.GOALS).map(([k, g]) => `<option value="${k}" ${k === p.goal ? 'selected' : ''}>${g.label}</option>`).join('')}</select></label>
      <button id="pSave" class="primary full">${state.profile ? 'Speichern' : 'Los geht\'s'}</button>
    </section>
    ${t ? `<section class="card"><h3>Dein Tagesbedarf</h3>
      <div class="stats"><div><small>Verbrauch</small><b>${t.tdee} kcal</b></div><div><small>Ziel</small><b>${t.kcal} kcal</b></div></div>
      <p class="muted small">Eiweiß ${t.protein} g · Kohlenhydrate ${t.carbs} g · Fett ${t.fat} g. Berechnet mit deinem 7-Tage-Gewichtsschnitt. Ab Schritt 2 passt der Coach das wöchentlich an.</p></section>
    <section class="card"><h3>Coach</h3>
      <p class="muted small" id="keyState">…</p>
      <label>KI-Schlüssel (Google AI Studio)<input id="pKey" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="AIza…"></label>
      <button id="pKeySave" class="secondary full">Schlüssel speichern</button>
      <button id="pDiag" class="secondary full">Verbindung prüfen</button>
      ${p.kcalAdjust ? `<p class="muted small">Bisherige Anpassungen durch den Wochen-Check: ${p.kcalAdjust > 0 ? '+' : ''}${p.kcalAdjust} kcal. <a href="#" id="resetAdj">Zurücksetzen</a></p>` : ''}
    </section>
    <button id="help" class="secondary full">So funktioniert die App</button>
    <section class="card"><h3>Backup</h3>
      <p class="muted small">Deine Daten liegen nur auf diesem Handy. Mach ab und zu ein Backup (z. B. in iCloud Drive speichern), damit bei Handyverlust nichts weg ist.</p>
      <button id="exp" class="secondary full">Backup exportieren</button>
      <label class="secondary full filebtn">Backup importieren<input id="imp" type="file" accept="application/json,.json" hidden></label>
    </section>` : ''}`;

  let sex = p.sex || 'm';
  v.querySelectorAll('#sexSeg button').forEach(b => b.onclick = () => { sex = b.dataset.s; v.querySelectorAll('#sexSeg button').forEach(x => x.classList.toggle('active', x === b)); });
  $('#pSave').onclick = async () => {
    const np = { ...p, name: $('#pName').value.trim(), sex, birth: $('#pBirth').value, height: Number($('#pH').value),
      weight: Number(String($('#pW').value).replace(',', '.')), targetWeight: Number($('#pTW').value) || null,
      activity: Number($('#pAct').value), goal: $('#pGoal').value };
    if (!np.birth || !(np.height > 100) || !(np.weight > 25)) return toast('Bitte Geburtsdatum, Größe und Gewicht ausfüllen');
    const first = !state.profile;
    if (first) np.createdAt = todayIso();
    await DB.put('kv', np, 'profile');
    if (!(await DB.get('weight', todayIso()))) await DB.put('weight', { date: todayIso(), kg: np.weight });
    state.profile = np;
    toast('Gespeichert');
    if (first) state.tab = 'today';
    render();
  };
  if ($('#exp')) $('#exp').onclick = exportData;
  if ($('#help')) $('#help').onclick = showHelp;
  if ($('#pKeySave')) {
    const cs = await Coach.settings();
    $('#keyState').textContent = cs.key ? `Verbunden (Schlüssel endet auf …${cs.key.slice(-4)}).` : 'Noch nicht verbunden.';
    $('#pKeySave').onclick = () => saveKey($('#pKey').value.trim());
    $('#pDiag').onclick = runDiagnose;
  }
  if ($('#resetAdj')) $('#resetAdj').onclick = async e => { e.preventDefault(); state.profile.kcalAdjust = 0; await DB.put('kv', state.profile, 'profile'); render(); };
  if ($('#imp')) $('#imp').onchange = e => importData(e.target.files[0]);
}

const b64 = blob => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
async function exportData() {
  toast('Backup wird erstellt …');
  const photos = await Promise.all((await DB.all('photos')).map(async p => ({ ...p, blob: await b64(p.blob) })));
  const data = { app: 'fitcoach', version: 1, exportedAt: new Date().toISOString(),
    profile: await DB.get('kv', 'profile'), food: await DB.all('food'), weight: await DB.all('weight'), recent: await DB.all('recent'), activity: await DB.all('activity'),
    chat: await DB.all('chat'), adjustLog: await DB.get('kv', 'adjustLog'), workouts: await DB.all('workouts'), plan: await DB.get('kv', 'plan'), photos }; // KI-Schlüssel bewusst NICHT im Backup
  const file = new File([JSON.stringify(data)], `fitcoach-backup-${todayIso()}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'FitCoach Backup' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
}
async function importData(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'fitcoach') throw new Error('kein Backup');
    if (!confirmInline()) return;
    for (const s of ['food', 'weight', 'recent', 'photos', 'activity', 'chat', 'workouts']) await DB.clear(s);
    if (data.profile) await DB.put('kv', data.profile, 'profile');
    for (const f of data.food || []) await DB.put('food', f);
    for (const w of data.weight || []) await DB.put('weight', w);
    for (const r of data.recent || []) await DB.put('recent', r);
    for (const a of data.activity || []) await DB.put('activity', a);
    for (const c of data.chat || []) await DB.put('chat', c);
    if (data.adjustLog) await DB.put('kv', data.adjustLog, 'adjustLog');
    for (const w of data.workouts || []) await DB.put('workouts', w);
    if (data.plan) await DB.put('kv', data.plan, 'plan');
    for (const p of data.photos || []) await DB.put('photos', { ...p, blob: await (await fetch(p.blob)).blob() });
    state.profile = await DB.get('kv', 'profile');
    toast('Backup wiederhergestellt'); render();
  } catch (e) { toast('Datei ist kein gültiges FitCoach-Backup'); }
}
function confirmInline() { return window.confirm('Alle aktuellen Daten auf diesem Handy werden durch das Backup ersetzt. Fortfahren?'); }

// ---------- Fehler abfangen ----------
window.addEventListener('error', e => { console.error(e.error || e.message); toast('Etwas ist schiefgelaufen. Lade die App neu, falls etwas hängt.'); });
window.addEventListener('unhandledrejection', e => { console.error(e.reason); toast(e.reason?.name === 'QuotaExceededError' ? 'Speicher voll: lösch ein paar Fotos oder mach ein Backup.' : 'Etwas ist schiefgelaufen.'); });

function showHelp() {
  openModal('So funktioniert FitCoach', `
    <h3>Essen</h3><p class="muted small">Auf „+ Hinzufügen“ tippen: suchen, Barcode scannen (▥), fotografieren (Kamera) oder selbst eingeben. Einträge antippen zum Ändern oder Löschen. „Wie gestern“ übernimmt eine Mahlzeit vom Vortag.</p>
    <h3>Coach</h3><p class="muted small">Schreib einfach normal: „2 Brötchen mit Käse“, „1,5 Stunden Hockey“, „Was kann ich heute noch essen?“. Er trägt Essen und Sport selbst ein. Sport zählt zu 50 % ins Budget.</p>
    <h3>Training</h3><p class="muted small">Plan erstellen, „Training starten“, pro Satz Gewicht und Wiederholungen eintragen und ✓ tippen. Dann läuft der Pausentimer. Übungsnamen antippen, um sie zu tauschen.</p>
    <h3>Fortschritt</h3><p class="muted small">Jeden Morgen wiegen. Einmal pro Woche Fotos (vorne, Seite, hinten). Alle 7 Tage passt die App dein Kalorienziel an den Gewichtstrend an.</p>
    <h3>Deine Daten</h3><p class="muted small">Alles liegt nur auf diesem Handy. Mach ab und zu ein Backup im Profil. Was du dem Coach schreibst und Essensfotos gehen zur Auswertung an Google, Körperfotos nie.</p>`);
}

// ---------- Start ----------
(async () => {
  state.profile = await DB.get('kv', 'profile');
  if (!state.profile) state.tab = 'profile';
  else await weeklyCheck().catch(() => {});
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
