// FitCoach – Schritt 1: Profil, Kalorienzähler, Gewicht, Fotos, Backup.
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r1 = n => Math.round(n * 10) / 10;
const iso = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const todayIso = () => iso(new Date());
const fmtDate = s => new Date(s + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });

const MEALS = { breakfast: 'Frühstück', lunch: 'Mittagessen', dinner: 'Abendessen', snack: 'Snacks' };
const OFF = 'https://world.openfoodfacts.org';
const OFF_FIELDS = 'code,product_name,product_name_de,brands,nutriments,serving_quantity';

const state = { tab: 'today', date: todayIso(), profile: null };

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
  state.tab = b.dataset.tab; render();
});
$('#prevDay').onclick = () => shiftDay(-1);
$('#nextDay').onclick = () => shiftDay(1);
function shiftDay(n) { const d = new Date(state.date + 'T12:00'); d.setDate(d.getDate() + n); state.date = iso(d); render(); }

async function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
  const dayNav = state.tab === 'today';
  $('#prevDay').style.visibility = $('#nextDay').style.visibility = dayNav ? 'visible' : 'hidden';
  const titles = { weight: 'Gewicht', photos: 'Fortschrittsfotos', profile: 'Profil' };
  $('#title').textContent = dayNav ? (state.date === todayIso() ? 'Heute' : fmtDate(state.date)) : titles[state.tab];
  const fn = { today: renderToday, weight: renderWeight, photos: renderPhotos, profile: renderProfile }[state.tab];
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
  const sum = Calc.sumDay(entries);
  const left = t.kcal - sum.kcal;
  const pct = Math.min(100, (sum.kcal / t.kcal) * 100);
  const bar = (label, val, goal, cls) => `
    <div class="macro"><div class="macro-top"><span>${label}</span><span>${Math.round(val)} / ${goal} g</span></div>
    <div class="bar"><div class="fill ${cls}" style="width:${Math.min(100, val / goal * 100)}%"></div></div></div>`;

  v.innerHTML = `
    <section class="card summary">
      <div class="ring" style="--p:${pct}">
        <div><strong class="${left < 0 ? 'over' : ''}">${Math.abs(Math.round(left))}</strong><small>${left < 0 ? 'kcal drüber' : 'kcal übrig'}</small></div>
      </div>
      <div class="sum-side">
        <div><small>Ziel</small><b>${t.kcal}</b></div>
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
        <button class="add" data-meal="${k}">+ Hinzufügen</button>
      </section>`;
    }).join('')}`;

  v.querySelectorAll('.add').forEach(b => b.onclick = () => openAddFood(b.dataset.meal));
  v.querySelectorAll('.entry').forEach(el => el.onclick = () => openEditEntry(Number(el.dataset.id)));
}

function openAddFood(meal) {
  openModal(`${MEALS[meal]} hinzufügen`, `
    <div class="search-row">
      <input id="q" type="search" placeholder="Lebensmittel suchen, z. B. Skyr" autocomplete="off">
      <button id="scanBtn" class="icon-btn big" aria-label="Barcode scannen">▥</button>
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

async function compress(file) {
  const img = await createImageBitmap(file);
  const max = 1200, s = Math.min(1, max / Math.max(img.width, img.height));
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
      <p>${hasThisWeek ? '✅ Foto für diese Woche ist drin.' : '📅 Für diese Woche fehlt noch dein Fortschrittsfoto.'}</p>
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
    await DB.put('kv', np, 'profile');
    if (!(await DB.get('weight', todayIso()))) await DB.put('weight', { date: todayIso(), kg: np.weight });
    state.profile = np;
    toast('Gespeichert');
    if (first) state.tab = 'today';
    render();
  };
  if ($('#exp')) $('#exp').onclick = exportData;
  if ($('#imp')) $('#imp').onchange = e => importData(e.target.files[0]);
}

const b64 = blob => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
async function exportData() {
  toast('Backup wird erstellt …');
  const photos = await Promise.all((await DB.all('photos')).map(async p => ({ ...p, blob: await b64(p.blob) })));
  const data = { app: 'fitcoach', version: 1, exportedAt: new Date().toISOString(),
    profile: await DB.get('kv', 'profile'), food: await DB.all('food'), weight: await DB.all('weight'), recent: await DB.all('recent'), photos };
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
    for (const s of ['food', 'weight', 'recent', 'photos']) await DB.clear(s);
    if (data.profile) await DB.put('kv', data.profile, 'profile');
    for (const f of data.food || []) await DB.put('food', f);
    for (const w of data.weight || []) await DB.put('weight', w);
    for (const r of data.recent || []) await DB.put('recent', r);
    for (const p of data.photos || []) await DB.put('photos', { ...p, blob: await (await fetch(p.blob)).blob() });
    state.profile = await DB.get('kv', 'profile');
    toast('Backup wiederhergestellt'); render();
  } catch (e) { toast('Datei ist kein gültiges FitCoach-Backup'); }
}
function confirmInline() { return window.confirm('Alle aktuellen Daten auf diesem Handy werden durch das Backup ersetzt. Fortfahren?'); }

// ---------- Start ----------
(async () => {
  state.profile = await DB.get('kv', 'profile');
  if (!state.profile) state.tab = 'profile';
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
