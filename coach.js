// KI-Coach über Google Gemini (Gratis-Stufe). Schlüssel liegt nur auf diesem Gerät.
const Coach = (() => {
  const API = 'https://generativelanguage.googleapis.com/v1beta';
  const DEFAULT_MODEL = 'gemini-flash-latest';

  async function settings() { return (await DB.get('kv', 'coach')) || {}; }
  async function saveSettings(s) { await DB.put('kv', s, 'coach'); }

  // Falls das Modell nicht (mehr) existiert, automatisch ein Flash-Modell suchen.
  async function pickModel(key, failed) {
    const res = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
    if (!res.ok) throw await apiError(res);
    const data = await res.json();
    const ok = (data.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => m.name.replace('models/', '')).filter(n => n !== failed);
    const pref = ok.filter(n => /flash/.test(n) && !/(image|tts|audio|live|thinking|exp)/.test(n));
    return pref.find(n => /latest/.test(n)) || pref.sort().reverse()[0] || ok[0];
  }

  async function apiError(res) {
    let msg = `Fehler ${res.status}`;
    try { const j = await res.json(); msg = j.error?.message || msg; } catch (e) {}
    if (res.status === 429) msg = 'Das Gratis-Kontingent ist für den Moment aufgebraucht. Versuch es in ein paar Minuten nochmal.';
    if (res.status === 400 && /API key/i.test(msg)) msg = 'Der KI-Schlüssel ist ungültig. Prüf ihn im Profil.';
    const e = new Error(msg); e.status = res.status; return e;
  }

  async function generate(body) {
    const s = await settings();
    if (!s.key) throw new Error('Kein KI-Schlüssel hinterlegt.');
    let model = s.model || DEFAULT_MODEL;
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(`${API}/models/${model}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.key }, body: JSON.stringify(body),
      });
      if (res.ok) {
        const data = await res.json();
        const text = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
        if (!text) throw new Error('Der Coach hat keine Antwort geliefert. Formulier es bitte nochmal anders.');
        return text;
      }
      if (res.status === 404 && attempt === 0) {
        model = await pickModel(s.key, model);
        await saveSettings({ ...s, model });
        continue;
      }
      throw await apiError(res);
    }
  }

  async function test(key) {
    const res = await fetch(`${API}/models?pageSize=1`, { headers: { 'x-goog-api-key': key } });
    if (!res.ok) throw await apiError(res);
    return true;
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
          meal: { type: 'STRING', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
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
    const lines = [
      `Profil: ${p.sex === 'f' ? 'weiblich' : 'männlich'}, ${Calc.age(p.birth)} Jahre, ${p.height} cm, Ziel: ${Calc.GOALS[p.goal]?.label}${p.targetWeight ? `, Zielgewicht ${p.targetWeight} kg` : ''}.`,
      `Gewicht: 7-Tage-Schnitt ${r1(w)} kg. Letzte Wiegungen: ${ws.slice(-10).map(x => `${x.date.slice(5)} ${x.kg}`).join(', ') || 'keine'}.`,
      `Tagesziel: ${t.kcal} kcal (+${bonus} kcal Sportbonus) · Eiweiß ${t.protein} g · KH ${t.carbs} g · Fett ${t.fat} g. Verbrauch ohne Sport ca. ${t.tdee} kcal.`,
      `Heute gegessen: ${Math.round(sum.kcal)} kcal, Eiweiß ${Math.round(sum.protein)} g, KH ${Math.round(sum.carbs)} g, Fett ${Math.round(sum.fat)} g. Übrig: ${Math.round(t.kcal + bonus - sum.kcal)} kcal.`,
      `Heutige Einträge: ${food.map(f => `${f.name} (${Math.round(f.kcal)} kcal)`).join(', ') || 'noch nichts'}.`,
      `Sport heute: ${act.map(a => `${a.name} ${a.minutes} min (${Math.round(a.kcal)} kcal)`).join(', ') || 'keiner'}.`,
      `Letzte 7 Tage: ${last7.join(' | ') || 'keine Einträge'}.`,
      adj.length ? `Letzte Zielanpassung: ${adj[adj.length - 1].text}` : '',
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
    let out;
    try { out = JSON.parse(raw); } catch (e) { out = { reply: raw, foods: [], activities: [] }; }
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

  return { settings, saveSettings, test, ask, explainAdjust };
})();
