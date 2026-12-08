// KI-Coach über Google Gemini (Gratis-Stufe). Schlüssel liegt nur auf diesem Gerät.
const Coach = (() => {
  const API = 'https://generativelanguage.googleapis.com/v1beta';
  // Reihenfolge: beste Gratis-Modelle zuerst. Fällt eins aus (nicht vorhanden, Kontingent leer),
  // wird automatisch das nächste probiert.
  const CANDIDATES = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-flash-latest',
    'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest'];
  const SKIP = /(image|tts|audio|live|transcribe|embedding|robotics|omni|veo|lyria|imagen|aqa|banana)/;

  async function settings() { return (await DB.get('kv', 'coach')) || {}; }
  async function saveSettings(s) { await DB.put('kv', s, 'coach'); }
  const cleanKey = k => String(k || '').trim().replace(/^["'“”„]+|["'“”„]+$/g, '').replace(/\s+/g, '');

  function friendly(status, raw) {
    const m = raw || '';
    if (/API key not valid|API_KEY_INVALID|invalid api key/i.test(m)) return 'Der KI-Schlüssel ist ungültig. Kopier ihn nochmal komplett aus Google AI Studio und speichere ihn im Profil.';
    if (/location is not supported|User location/i.test(m)) return 'Google bietet die Gratis-KI an deinem Standort gerade nicht an.';
    if (/SERVICE_DISABLED|has not been used in project|is disabled/i.test(m)) return 'Die Gemini-API ist in deinem Google-Projekt nicht aktiviert. Erstelle den Schlüssel am besten direkt auf aistudio.google.com/apikey.';
    if (status === 429) return 'Das Gratis-Kontingent aller Modelle ist für den Moment aufgebraucht. In ein paar Minuten geht es wieder, spätestens morgen.';
    if (status === 0) return 'Keine Verbindung zu Google. Bist du online?';
    if (status >= 500) return 'Google ist gerade überlastet. Versuch es gleich nochmal.';
    return 'Der Coach ist gerade nicht erreichbar.';
  }
  function mkErr(status, raw) { const e = new Error(friendly(status, raw)); e.status = status; e.raw = raw; return e; }

  async function call(url, opts, timeout = 45000) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(url, { ...opts, signal: ctl.signal });
      let body = null; try { body = await res.json(); } catch (e) {}
      return { status: res.status, ok: res.ok, body };
    } catch (e) {
      return { status: 0, ok: false, body: { error: { message: e.name === 'AbortError' ? 'Zeitüberschreitung' : e.message } } };
    } finally { clearTimeout(t); }
  }

  async function listModels(key) {
    const r = await call(`${API}/models?pageSize=1000`, { headers: { 'x-goog-api-key': key } }, 20000);
    if (!r.ok) throw mkErr(r.status, r.body?.error?.message);
    return (r.body.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => m.name.replace('models/', ''));
  }

  function orderModels(available) {
    const set = new Set(available);
    const known = CANDIDATES.filter(m => set.has(m));
    const extra = available.filter(n => /flash/.test(n) && !SKIP.test(n) && !known.includes(n)).sort().reverse();
    return [...known, ...extra];
  }

  // Schlüssel prüfen + verfügbare Modelle merken
  async function connect(rawKey) {
    const key = cleanKey(rawKey);
    if (!/^[A-Za-z0-9_\-]{20,}$/.test(key)) throw new Error('Das sieht nicht wie ein Google-KI-Schlüssel aus (beginnt meist mit „AIza“).');
    const models = orderModels(await listModels(key));
    if (!models.length) throw new Error('Für diesen Schlüssel ist kein passendes Gemini-Modell freigeschaltet.');
    const s = await settings();
    await saveSettings({ ...s, key, models, model: null, modelsAt: Date.now() });
    return models;
  }

  // Kern: Anfrage mit automatischem Modellwechsel
  async function generate(body, log) {
    const s = await settings();
    if (!s.key) throw new Error('Kein KI-Schlüssel hinterlegt. Trag ihn im Coach-Tab oder im Profil ein.');
    let models = s.models && s.models.length ? s.models : CANDIDATES;
    if (!s.modelsAt || Date.now() - s.modelsAt > 7 * 864e5) {
      try { models = orderModels(await listModels(s.key)); await saveSettings({ ...s, models, modelsAt: Date.now() }); } catch (e) {}
    }
    const order = s.model && models.includes(s.model) ? [s.model, ...models.filter(m => m !== s.model)] : models;
    let last = null;
    for (const model of order.slice(0, 8)) {
      let b = body;
      for (let variant = 0; variant < 2; variant++) {
        const r = await call(`${API}/models/${model}:generateContent`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.key }, body: JSON.stringify(b),
        });
        const msg = r.body?.error?.message || '';
        log && log.push(`${model}: ${r.ok ? 'OK' : r.status + ' ' + msg.slice(0, 140)}`);
        if (r.ok) {
          const cand = r.body.candidates?.[0];
          const text = (cand?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
          if (!text) { last = mkErr(200, 'leer: ' + (cand?.finishReason || r.body.promptFeedback?.blockReason || '?')); break; }
          if (s.model !== model) await saveSettings({ ...(await settings()), model });
          return text;
        }
        last = mkErr(r.status, msg);
        if (r.status === 400 && /API key/i.test(msg)) throw last;
        // Schema nicht unterstützt → ohne Schema nochmal
        if (r.status === 400 && variant === 0 && b.generationConfig?.responseSchema) {
          b = { ...b, generationConfig: { ...b.generationConfig, responseSchema: undefined } };
          continue;
        }
        break; // nächstes Modell
      }
      if (last && last.status === 0) throw last; // offline → nicht weiter probieren
    }
    throw last || new Error('Kein Modell verfügbar.');
  }

  async function diagnose() {
    const log = [];
    const s = await settings();
    if (!s.key) return { ok: false, log: ['Kein Schlüssel gespeichert.'] };
    try {
      const models = orderModels(await listModels(s.key));
      log.push(`Schlüssel gültig. Modelle: ${models.slice(0, 6).join(', ') || 'keine'}`);
      await saveSettings({ ...s, models, modelsAt: Date.now() });
    } catch (e) { log.push('Modellliste: ' + (e.raw || e.message)); return { ok: false, log, error: e.message }; }
    try {
      const t = await generate({ contents: [{ role: 'user', parts: [{ text: 'Antworte nur mit: OK' }] }] }, log);
      return { ok: true, log, model: (await settings()).model, reply: t.trim() };
    } catch (e) { return { ok: false, log, error: e.message }; }
  }

  function parseJson(raw) {
    try { return JSON.parse(raw); } catch (e) {}
    const m = raw.match(/\{[\s\S]*\}/); // falls das Modell Text drumherum schreibt
    if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
    return null;
  }

  // Strukturierte Antwort: Text + Einträge für Essen und Sport
  const SCHEMA = {
    type: 'OBJECT',
    properties: {
      reply: { type: 'STRING', description: 'Antwort an den Nutzer, Deutsch, kurz und persönlich.' },
      foods: {
        type: 'ARRAY', description: 'Lebensmittel, die der Nutzer gegessen HAT und die eingetragen werden sollen. Leer, wenn nichts gegessen wurde.',
        items: { type: 'OBJECT', properties: {
          name: { type: 'STRING' }, grams: { type: 'NUMBER', description: 'geschätzte Menge in Gramm' },
          kcal: { type: 'NUMBER' }, protein: { type: 'NUMBER' }, carbs: { type: 'NUMBER' }, fat: { type: 'NUMBER' },
          meal: { type: 'STRING', description: 'breakfast, lunch, dinner oder snack' },
        }, required: ['name', 'grams', 'kcal', 'protein', 'carbs', 'fat', 'meal'] },
      },
      activities: {
        type: 'ARRAY', description: 'Sport/Bewegung, die der Nutzer gemacht HAT. Leer, wenn keine.',
        items: { type: 'OBJECT', properties: {
          name: { type: 'STRING' }, minutes: { type: 'NUMBER' },
          kcal: { type: 'NUMBER', description: 'Gesamtverbrauch der Aktivität (brutto), per MET × Körpergewicht × Stunden, oder der vom Nutzer genannte Uhrwert.' },
        }, required: ['name', 'minutes', 'kcal'] },
      },
    },
    required: ['reply', 'foods', 'activities'],
  };

  function systemPrompt(ctx) {
    return `Du bist "FitCoach", der persönliche Fitness- und Ernährungscoach von ${ctx.name || 'deinem Nutzer'}.
Sprich Deutsch, duze, sei motivierend, ehrlich und konkret. Antworte kurz (meist 2–5 Sätze), außer es wird ausdrücklich mehr verlangt.
Du bist kein Arzt: bei Schmerzen, Verletzungen oder Krankheit empfiehlst du ärztlichen Rat.

EINTRAGEN:
- Wenn der Nutzer sagt, dass er etwas gegessen/getrunken HAT, trage es in "foods" ein. Schätze realistische Mengen und Nährwerte (deutsche Standardportionen). Fragen wie "Was soll ich essen?" trägst du NICHT ein.
- Wähle "meal" passend zur Aussage, sonst nach Uhrzeit (jetzt: ${ctx.time}).
- Wenn der Nutzer Sport/Bewegung gemacht HAT, trage es in "activities" ein. Verbrauch = MET × ${ctx.weight} kg × Stunden (z. B. Eishockey/Feldhockey ca. 8 MET, Krafttraining ca. 5, Joggen 10 km/h ca. 10, Radfahren moderat ca. 7, Spazieren ca. 3,5). Nennt der Nutzer einen Wert seiner Uhr, nimm diesen.
- Bestätige in "reply" kurz, was du eingetragen hast (mit kcal), und was das für den Rest des Tages heißt.
- Sportverbrauch zählt nur zu ${Math.round(Calc.ACTIVITY_SHARE * 100)} % ins Budget (Puffer gegen Überschätzung). Erwähne das bei Sport kurz.

AKTUELLE DATEN (${ctx.dateLabel}):
${ctx.summary}

Antworte IMMER als JSON-Objekt mit den Feldern reply (Text), foods (Liste) und activities (Liste).

Nutze diese Daten für persönliche Tipps. Erfinde keine Daten, die hier nicht stehen. Die Kalorienziele werden einmal pro Woche automatisch über den Gewichtstrend angepasst; du änderst sie nicht selbst.`;
  }

  async function context() {
    const p = state.profile;
    const today = todayIso();
    const ws = (await DB.all('weight')).sort((a, b) => a.date.localeCompare(b.date));
    const w = Calc.avg7(ws, today) || p.weight;
    const t = Calc.targets(p, w);
    const food = await DB.byDate('food', today);
    const act = await DB.byDate('activity', today);
    const sum = Calc.sumDay(food);
    const bonus = Math.round(act.reduce((s, a) => s + a.kcal, 0) * Calc.ACTIVITY_SHARE);
    const last7 = [];
    for (let i = 1; i <= 7; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = iso(d); const s = Calc.sumDay(await DB.byDate('food', k));
      if (s.kcal) last7.push(`${k}: ${Math.round(s.kcal)} kcal, ${Math.round(s.protein)} g Eiweiß`);
    }
    const adj = await DB.get('kv', 'adjustLog') || [];
    const plan = await DB.get('kv', 'plan');
    const wos = (await DB.all('workouts')).filter(x => x.finishedAt).sort((a, b) => b.finishedAt - a.finishedAt).slice(0, 4);
    const lines = [
      `Profil: ${p.sex === 'f' ? 'weiblich' : 'männlich'}, ${Calc.age(p.birth)} Jahre, ${p.height} cm, Ziel: ${Calc.GOALS[p.goal]?.label}${p.targetWeight ? `, Zielgewicht ${p.targetWeight} kg` : ''}.`,
      `Gewicht: 7-Tage-Schnitt ${r1(w)} kg. Letzte Wiegungen: ${ws.slice(-10).map(x => `${x.date.slice(5)} ${x.kg}`).join(', ') || 'keine'}.`,
      `Tagesziel: ${t.kcal} kcal (+${bonus} kcal Sportbonus) · Eiweiß ${t.protein} g · KH ${t.carbs} g · Fett ${t.fat} g. Verbrauch ohne Sport ca. ${t.tdee} kcal.`,
      `Heute gegessen: ${Math.round(sum.kcal)} kcal, Eiweiß ${Math.round(sum.protein)} g, KH ${Math.round(sum.carbs)} g, Fett ${Math.round(sum.fat)} g. Übrig: ${Math.round(t.kcal + bonus - sum.kcal)} kcal.`,
      `Heutige Einträge: ${food.map(f => `${f.name} (${Math.round(f.kcal)} kcal)`).join(', ') || 'noch nichts'}.`,
      `Sport heute: ${act.map(a => `${a.name} ${a.minutes} min (${Math.round(a.kcal)} kcal)`).join(', ') || 'keiner'}.`,
      `Letzte 7 Tage: ${last7.join(' | ') || 'keine Einträge'}.`,
      adj.length ? `Letzte Zielanpassung: ${adj[adj.length - 1].text}` : '',
      plan ? `Trainingsplan "${plan.name}": ${plan.days.map(d => `${d.name} (${d.exercises.map(e => e.name).join(', ')})`).join(' | ')}` : 'Noch kein Trainingsplan (im Tab Training erstellbar).',
      wos.length ? `Letzte Trainings: ${wos.map(w => `${w.date} ${w.dayName}: ${w.exercises.map(e => `${e.name} ${e.sets.map(s => (s.kg ? s.kg + 'x' : '') + s.reps).join('/')}`).join('; ')}`).join(' || ')}` : '',
    ].filter(Boolean);
    return {
      name: p.name, weight: r1(w), time: new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }),
      dateLabel: new Date().toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }),
      summary: lines.join('\n'),
    };
  }

  async function ask(userText) {
    const ctx = await context();
    const history = (await DB.all('chat')).slice(-16);
    const contents = history.map(m => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.text }] }));
    contents.push({ role: 'user', parts: [{ text: userText }] });
    const raw = await generate({
      systemInstruction: { parts: [{ text: systemPrompt(ctx) }] },
      contents,
      generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0.6 },
    });
    const out = parseJson(raw) || { reply: raw, foods: [], activities: [] };
    out.foods = Array.isArray(out.foods) ? out.foods : []; out.activities = Array.isArray(out.activities) ? out.activities : [];
    return out;
  }

  async function explainAdjust(text) {
    try {
      const raw = await generate({
        contents: [{ role: 'user', parts: [{ text: `Du bist ein motivierender Fitnesscoach. Erkläre dem Nutzer in 2–3 kurzen Sätzen auf Deutsch (du-Form) diese wöchentliche Anpassung seines Kalorienziels und gib einen kleinen Tipp für die Woche: ${text}` }] }],
        generationConfig: { temperature: 0.6 },
      });
      return raw.trim();
    } catch (e) { return null; }
  }

  return { settings, saveSettings, connect, diagnose, generate, parseJson, ask, explainAdjust };
})();
