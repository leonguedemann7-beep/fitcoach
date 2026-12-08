// Oberfläche für Trainingsplan und Training.
let restTimer = null;

async function renderTraining(v) {
  const active = await DB.get('kv', 'activeWorkout');
  if (active) return renderWorkout(v, active);
  const plan = await DB.get('kv', 'plan');
  if (!plan) return renderWizard(v);

  const ws = (await DB.all('workouts')).filter(w => w.finishedAt).sort((a, b) => b.finishedAt - a.finishedAt);
  const lastDayIdx = ws.length ? plan.days.findIndex(d => d.id === ws[0].dayId) : -1;
  const nextIdx = (lastDayIdx + 1) % plan.days.length;
  const monday = new Date(); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const thisWeek = ws.filter(w => w.date >= iso(monday)).length;
  const target = plan.days.length;

  v.innerHTML = `
    <section class="card">
      <div class="meal-head"><h3>${esc(plan.name)}</h3><span>${esc(plan.source)}</span></div>
      ${plan.tip ? `<p class="muted small">${esc(plan.tip)}</p>` : ''}
      <div class="week">${Array.from({ length: target }, (_, i) => `<span class="${i < thisWeek ? 'on' : ''}"></span>`).join('')}<small>${thisWeek} / ${target} diese Woche</small></div>
    </section>
    ${plan.days.map((d, i) => `<section class="card day ${i === nextIdx ? 'next' : ''}">
      <div class="meal-head"><h3>${esc(d.name)}</h3>${i === nextIdx ? '<span class="tag">Als Nächstes</span>' : ''}</div>
      ${d.exercises.map(e => `<div class="entry ex" data-day="${d.id}" data-ex="${e.id}"><div><div class="name">${esc(e.name)}</div>
        <small>${e.sets} × ${e.repsMin}–${e.repsMax}${Training.TIMED.test(e.name) ? ' s' : ''} · Pause ${fmtRest(e.rest)}</small></div><span class="muted">›</span></div>`).join('')}
      <div class="row2"><button class="add" data-addex="${d.id}">+ Übung</button><button class="${i === nextIdx ? 'primary' : 'secondary'} start" data-start="${d.id}">Training starten</button></div>
    </section>`).join('')}
    <section class="card"><h3>Verlauf</h3>
      ${ws.slice(0, 12).map(w => `<div class="entry hist" data-id="${w.id}"><div><div class="name">${esc(w.dayName)}</div><small>${fmtDate(w.date)} · ${w.minutes} min · ${Math.round(w.volume).toLocaleString('de-DE')} kg bewegt</small></div><span class="muted">›</span></div>`).join('') || '<p class="muted">Noch keine Trainings. Starte dein erstes!</p>'}
    </section>
    <button id="newPlan" class="secondary full">Neuen Plan erstellen</button>`;

  v.querySelectorAll('[data-start]').forEach(b => b.onclick = () => startWorkout(plan, b.dataset.start));
  v.querySelectorAll('.entry.ex').forEach(el => el.onclick = () => editExercise(plan, el.dataset.day, el.dataset.ex));
  v.querySelectorAll('[data-addex]').forEach(b => b.onclick = () => addExercise(plan, b.dataset.addex));
  v.querySelectorAll('.entry.hist').forEach(el => el.onclick = () => showWorkout(Number(el.dataset.id)));
  $('#newPlan').onclick = async () => { await DB.put('kv', { ...plan, archived: true }, 'planOld'); await DB.del('kv', 'plan'); render(); };
}
const fmtRest = s => s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : `${s} s`;

async function renderWizard(v) {
  const old = await DB.get('kv', 'planOld');
  const o = old?.opts || { days: 3, minutes: 60, equip: 'gym', sport: '', notes: '' };
  const hasKey = !!(await Coach.settings()).key;
  v.innerHTML = `
    <section class="card intro"><h2>Dein Trainingsplan</h2><p class="muted">Ein paar Angaben, dann baut dir der Coach einen Plan, der zu deinem Ziel und deinem Alltag passt.</p></section>
    <section class="card">
      <label>Krafttraining pro Woche<select id="wD">${[2, 3, 4, 5, 6].map(n => `<option value="${n}" ${n == o.days ? 'selected' : ''}>${n} Tage</option>`).join('')}</select></label>
      <label>Zeit pro Training<select id="wM">${[45, 60, 75, 90].map(n => `<option value="${n}" ${n == o.minutes ? 'selected' : ''}>${n} Minuten</option>`).join('')}</select></label>
      <label>Wo trainierst du?</label>
      <div class="seg" id="wE">${Object.entries(Training.EQUIP).map(([k, l]) => `<button data-e="${k}" class="${k === o.equip ? 'active' : ''}">${l.replace('Zuhause mit ', '')}</button>`).join('')}</div>
      <label>Anderer Sport<input id="wS" value="${esc(o.sport)}" placeholder="z. B. Hockey Di + Do, Spiel am Samstag"></label>
      <label>Wünsche oder Beschwerden<input id="wN" value="${esc(o.notes)}" placeholder="z. B. mehr Oberkörper, Knie empfindlich"></label>
      ${hasKey ? '<button id="wCoach" class="primary full">Vom Coach erstellen lassen</button>' : ''}
      <button id="wTpl" class="${hasKey ? 'secondary' : 'primary'} full">Bewährte Vorlage nehmen</button>
      ${hasKey ? '' : '<p class="muted small">Mit verbundenem Coach wird der Plan individuell (inkl. deinem Sport). Die Vorlage funktioniert ohne KI.</p>'}
    </section>`;
  let equip = o.equip;
  v.querySelectorAll('#wE button').forEach(b => b.onclick = () => { equip = b.dataset.e; v.querySelectorAll('#wE button').forEach(x => x.classList.toggle('active', x === b)); });
  const opts = () => ({ days: Number($('#wD').value), minutes: Number($('#wM').value), equip, sport: $('#wS').value.trim(), notes: $('#wN').value.trim() });
  $('#wTpl').onclick = async () => { await DB.put('kv', Training.fromTemplate(opts()), 'plan'); toast('Plan erstellt'); render(); };
  if ($('#wCoach')) $('#wCoach').onclick = async () => {
    const b = $('#wCoach'); b.disabled = true; b.textContent = 'Coach plant … (bis zu 30 s)';
    try { await DB.put('kv', await Training.fromCoach(opts()), 'plan'); toast('Dein Plan ist fertig'); render(); }
    catch (e) {
      b.disabled = false; b.textContent = 'Vom Coach erstellen lassen';
      openModal('Hat nicht geklappt', `<p>${esc(e.message)}</p><p class="muted">Du kannst stattdessen die Vorlage nehmen und später neu erstellen.</p><button id="fb" class="primary full">Vorlage nehmen</button>`);
      $('#fb').onclick = async () => { await DB.put('kv', Training.fromTemplate(opts()), 'plan'); closeModal(); render(); };
    }
  };
}

function findEx(plan, dayId, exId) { const d = plan.days.find(x => x.id === dayId); return { d, e: d && d.exercises.find(x => x.id === exId) }; }

function editExercise(plan, dayId, exId) {
  const { d, e } = findEx(plan, dayId, exId); if (!e) return;
  const alts = Training.alternatives(e, plan.opts?.equip || 'gym');
  openModal(e.name, `
    ${e.note ? `<p class="muted small">${esc(e.note)}</p>` : ''}
    ${alts.length ? `<label>Übung tauschen<select id="xA"><option value="">${esc(e.name)} (behalten)</option>${alts.map(a => `<option>${esc(a)}</option>`).join('')}</select></label>` : ''}
    <div class="grid2">
      <label>Sätze<input id="xS" type="number" inputmode="numeric" value="${e.sets}"></label>
      <label>Pause (Sek.)<input id="xR" type="number" inputmode="numeric" value="${e.rest}"></label>
      <label>Wdh. von<input id="xMin" type="number" inputmode="numeric" value="${e.repsMin}"></label>
      <label>Wdh. bis<input id="xMax" type="number" inputmode="numeric" value="${e.repsMax}"></label>
    </div>
    <div class="row2"><button id="xUp" class="secondary">↑ Nach oben</button><button id="xDown" class="secondary">↓ Nach unten</button></div>
    <button id="xSave" class="primary full">Speichern</button><button id="xDel" class="danger full">Aus Plan entfernen</button>`);
  const save = async () => { await DB.put('kv', plan, 'plan'); closeModal(); render(); };
  $('#xSave').onclick = () => {
    if ($('#xA') && $('#xA').value) e.name = $('#xA').value;
    e.sets = Math.max(1, Number($('#xS').value) || e.sets); e.rest = Math.max(15, Number($('#xR').value) || e.rest);
    e.repsMin = Math.max(1, Number($('#xMin').value) || e.repsMin); e.repsMax = Math.max(e.repsMin, Number($('#xMax').value) || e.repsMax);
    save();
  };
  const move = dir => { const i = d.exercises.indexOf(e), j = i + dir; if (j < 0 || j >= d.exercises.length) return; [d.exercises[i], d.exercises[j]] = [d.exercises[j], d.exercises[i]]; save(); };
  $('#xUp').onclick = () => move(-1); $('#xDown').onclick = () => move(1);
  $('#xDel').onclick = () => { d.exercises = d.exercises.filter(x => x !== e); save(); };
}

function addExercise(plan, dayId) {
  const d = plan.days.find(x => x.id === dayId);
  const groups = { squat: 'Beine (Kniebeuge)', hinge: 'Hüfte (Kreuzheben)', lunge: 'Beine einbeinig', legcurl: 'Beinbeuger', hpush: 'Brust', incline: 'Obere Brust',
    vpush: 'Schulter', hpull: 'Rücken (Rudern)', vpull: 'Rücken (Lat)', lateral: 'Seitliche Schulter', rear: 'Hintere Schulter', biceps: 'Bizeps', triceps: 'Trizeps', calves: 'Waden', core: 'Rumpf' };
  openModal('Übung hinzufügen', `
    <label>Übung<select id="nE">${Object.entries(Training.LIB).map(([slot, o]) => `<optgroup label="${groups[slot]}">${[...new Set(Object.values(o).flat())].map(n => `<option data-slot="${slot}">${esc(n)}</option>`).join('')}</optgroup>`).join('')}</select></label>
    <label>Oder eigener Name<input id="nO" placeholder="z. B. Schlittenschieben"></label>
    <button id="nSave" class="primary full">Hinzufügen</button>`);
  $('#nSave').onclick = async () => {
    const sel = $('#nE').selectedOptions[0];
    const name = $('#nO').value.trim() || sel.value; const slot = $('#nO').value.trim() ? null : sel.dataset.slot;
    const iso = ['lateral', 'rear', 'biceps', 'triceps', 'calves', 'core', 'legcurl'].includes(slot);
    d.exercises.push({ id: Training.uid(), name, slot, sets: 3, repsMin: iso ? 10 : 6, repsMax: iso ? 15 : 10, rest: iso ? 60 : 120, note: '' });
    await DB.put('kv', plan, 'plan'); closeModal(); render();
  };
}

// ---------- Training läuft ----------
async function startWorkout(plan, dayId) {
  const d = plan.days.find(x => x.id === dayId);
  const exercises = [];
  for (const e of d.exercises) {
    const last = await Training.lastFor(e.name);
    const sug = Training.suggest(e, last);
    const kg = sug ? sug.kg : (last ? last.sets[0].kg : '');
    exercises.push({ ...e, lastText: last ? last.sets.map(s => `${s.kg ? Training.fmtKg(s.kg) + '×' : ''}${s.reps}`).join(', ') : '', sugText: sug?.text || '',
      log: Array.from({ length: e.sets }, () => ({ kg: kg || '', reps: '', done: false })) });
  }
  await DB.put('kv', { dayId, dayName: d.name, date: todayIso(), startedAt: Date.now(), exercises }, 'activeWorkout');
  render();
}

async function renderWorkout(v, w) {
  const save = () => DB.put('kv', w, 'activeWorkout');
  const timed = n => Training.TIMED.test(n);
  v.innerHTML = `
    <section class="card wo-head"><div><h3>${esc(w.dayName)}</h3><small class="muted" id="elapsed"></small></div>
      <button id="woFinish" class="primary">Beenden</button></section>
    ${w.exercises.map((e, ei) => `<section class="card wo-ex">
      <div class="meal-head"><h3 class="exname" data-ei="${ei}">${esc(e.name)}</h3><span>${e.repsMin}–${e.repsMax}${timed(e.name) ? ' s' : ' Wdh.'}</span></div>
      ${e.note ? `<p class="muted small">${esc(e.note)}</p>` : ''}
      ${e.lastText ? `<p class="muted small">Letztes Mal: ${esc(e.lastText)}</p>` : ''}
      ${e.sugText ? `<p class="sug small">${esc(e.sugText)}</p>` : ''}
      <div class="sets"><div class="set head"><span>Satz</span><span>kg</span><span>${timed(e.name) ? 'Sek.' : 'Wdh.'}</span><span></span></div>
      ${e.log.map((s, si) => `<div class="set ${s.done ? 'done' : ''}"><span>${si + 1}</span>
        <input type="number" inputmode="decimal" step="0.25" data-ei="${ei}" data-si="${si}" data-f="kg" value="${s.kg}" placeholder="–">
        <input type="number" inputmode="numeric" data-ei="${ei}" data-si="${si}" data-f="reps" value="${s.reps}" placeholder="${e.repsMax}">
        <button class="check" data-ei="${ei}" data-si="${si}" aria-label="Satz erledigt">✓</button></div>`).join('')}</div>
      <button class="add" data-addset="${ei}">+ Satz</button>
    </section>`).join('')}
    <button id="woCancel" class="danger full">Training verwerfen</button>`;

  const tick = () => { const el = $('#elapsed'); if (!el) return clearInterval(renderWorkout.t); const m = Math.floor((Date.now() - w.startedAt) / 60000); const n = w.exercises.reduce((n, e) => n + e.log.filter(s => s.done).length, 0); el.textContent = `${m} min · ${n} ${n === 1 ? 'Satz' : 'Sätze'} erledigt`; };
  clearInterval(renderWorkout.t); renderWorkout.t = setInterval(tick, 15000); tick();

  v.querySelectorAll('.sets input').forEach(inp => inp.oninput = () => {
    const s = w.exercises[inp.dataset.ei].log[inp.dataset.si];
    s[inp.dataset.f] = inp.value === '' ? '' : Number(inp.value); save();
  });
  v.querySelectorAll('.check').forEach(b => b.onclick = () => {
    const e = w.exercises[b.dataset.ei]; const si = Number(b.dataset.si); const s = e.log[si];
    if (!s.done && (s.reps === '' || s.reps == null)) s.reps = e.repsMax;
    s.done = !s.done;
    // Gewicht in die nächsten leeren Sätze übernehmen
    if (s.done && s.kg !== '') e.log.slice(si + 1).forEach(n => { if (n.kg === '' && !n.done) n.kg = s.kg; });
    save(); renderWorkout(v, w);
    if (s.done) startRest(e.rest);
    tick();
  });
  v.querySelectorAll('[data-addset]').forEach(b => b.onclick = () => {
    const e = w.exercises[b.dataset.addset]; const l = e.log[e.log.length - 1];
    e.log.push({ kg: l ? l.kg : '', reps: '', done: false }); save(); renderWorkout(v, w);
  });
  v.querySelectorAll('.exname').forEach(h => h.onclick = async () => {
    const e = w.exercises[h.dataset.ei]; const plan = await DB.get('kv', 'plan');
    const alts = Training.alternatives(e, plan?.opts?.equip || 'gym');
    if (!alts.length) return;
    openModal('Übung tauschen', `<p class="muted small">Gerät besetzt? Nimm eine Alternative für heute.</p>${alts.map(a => `<button class="result alt">${esc(a)}</button>`).join('')}`);
    document.querySelectorAll('.alt').forEach(b => b.onclick = async () => {
      const last = await Training.lastFor(b.textContent);
      Object.assign(e, { name: b.textContent, lastText: last ? last.sets.map(s => `${s.kg ? Training.fmtKg(s.kg) + '×' : ''}${s.reps}`).join(', ') : '', sugText: '' });
      e.log.forEach(s => { if (!s.done) s.kg = last ? last.sets[0].kg : ''; });
      await save(); closeModal(); renderWorkout(v, w);
    });
  });
  $('#woCancel').onclick = () => {
    openModal('Training verwerfen?', '<p>Alle Einträge dieses Trainings gehen verloren.</p><button id="yes" class="danger full">Ja, verwerfen</button>');
    $('#yes').onclick = async () => { stopRest(); await DB.del('kv', 'activeWorkout'); closeModal(); render(); };
  };
  $('#woFinish').onclick = () => finishWorkout(w);
}

async function finishWorkout(w) {
  stopRest();
  const minutes = Math.max(1, Math.round((Date.now() - w.startedAt) / 60000));
  const exercises = w.exercises.map(e => ({ name: e.name, sets: e.log.filter(s => s.done).map(s => ({ kg: Number(s.kg) || 0, reps: Number(s.reps) || 0, done: true })) }))
    .filter(e => e.sets.length);
  if (!exercises.length) return toast('Noch kein Satz abgehakt');
  const volume = exercises.reduce((v, e) => v + e.sets.reduce((a, s) => a + s.kg * s.reps, 0), 0);
  // Rekorde (geschätztes 1RM)
  const prev = (await DB.all('workouts')).filter(x => x.finishedAt);
  const prs = [];
  for (const e of exercises) {
    const best = e.sets.reduce((m, s) => Math.max(m, s.kg ? Training.e1rm(s.kg, s.reps) : 0), 0);
    const old = prev.flatMap(x => x.exercises.filter(y => y.name === e.name)).flatMap(y => y.sets).reduce((m, s) => Math.max(m, s.kg ? Training.e1rm(s.kg, s.reps) : 0), 0);
    if (best > 0 && old > 0 && best > old + 0.01) prs.push(`${e.name}: ${Training.fmtKg(best)} kg (geschätztes Maximum)`);
  }
  const weight = await currentWeight();
  const kcal = Math.round(5 * weight * minutes / 60);
  const id = await DB.put('workouts', { dayId: w.dayId, dayName: w.dayName, date: w.date, startedAt: w.startedAt, finishedAt: Date.now(), minutes, volume, exercises, prs });
  await DB.put('activity', { date: w.date, name: `Krafttraining: ${w.dayName}`, minutes, kcal, source: 'training', workoutId: id, createdAt: Date.now() });
  await DB.del('kv', 'activeWorkout');
  render();
  openModal('Training geschafft 💪', `
    <div class="stats"><div><small>Dauer</small><b>${minutes} min</b></div><div><small>Bewegt</small><b>${Math.round(volume).toLocaleString('de-DE')} kg</b></div>
    <div><small>Sätze</small><b>${exercises.reduce((n, e) => n + e.sets.length, 0)}</b></div><div><small>Verbrauch</small><b>~${kcal} kcal</b></div></div>
    ${prs.length ? `<h3 class="pr">Neue Rekorde</h3>${prs.map(p => `<p>🏆 ${esc(p)}</p>`).join('')}` : ''}
    <p class="muted small">Als Sport eingetragen, ${Math.round(kcal * Calc.ACTIVITY_SHARE)} kcal kommen aufs Budget.</p>`);
}

async function showWorkout(id) {
  const w = (await DB.all('workouts')).find(x => x.id === id); if (!w) return;
  openModal(`${w.dayName}`, `<p class="muted">${fmtDate(w.date)} · ${w.minutes} min · ${Math.round(w.volume).toLocaleString('de-DE')} kg</p>
    ${w.exercises.map(e => `<div class="entry"><div><div class="name">${esc(e.name)}</div><small>${e.sets.map(s => `${s.kg ? Training.fmtKg(s.kg) + ' kg × ' : ''}${s.reps}`).join(' · ')}</small></div></div>`).join('')}
    ${(w.prs || []).map(p => `<p>🏆 ${esc(p)}</p>`).join('')}
    <button id="wDel" class="danger full">Training löschen</button>`);
  $('#wDel').onclick = async () => {
    await DB.del('workouts', id);
    for (const a of await DB.byDate('activity', w.date)) if (a.workoutId === id) await DB.del('activity', a.id);
    closeModal(); render();
  };
}

// ---------- Pausentimer ----------
let audioCtx = null;
function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25, 0.5].forEach(t => { const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.frequency.value = 880; g.gain.value = 0.15;
      o.connect(g); g.connect(audioCtx.destination); o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.15); });
  } catch (e) {}
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
function startRest(sec) {
  stopRest();
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) {}
  let end = Date.now() + sec * 1000;
  const bar = document.createElement('div'); bar.id = 'rest';
  bar.innerHTML = `<button data-d="-15">−15</button><div><small>Pause</small><b id="restT"></b></div><button data-d="15">+15</button><button id="restSkip">Weiter</button>`;
  document.body.appendChild(bar);
  bar.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { end += Number(b.dataset.d) * 1000; upd(); });
  $('#restSkip').onclick = stopRest;
  const upd = () => {
    const left = Math.round((end - Date.now()) / 1000);
    if (left <= 0) { beep(); stopRest(); return; }
    $('#restT').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  };
  restTimer = setInterval(upd, 250); upd();
}
function stopRest() { clearInterval(restTimer); restTimer = null; const b = $('#rest'); if (b) b.remove(); }
