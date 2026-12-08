// Trainingsplan: Übungsbibliothek, Vorlagen, Coach-Plan, Training protokollieren.
const Training = (() => {
  // Übungen je "Slot" (Bewegungsmuster) und Ausstattung: gym = Studio, db = Kurzhanteln, bw = Körpergewicht
  const LIB = {
    squat: { gym: ['Kniebeuge (Langhantel)', 'Beinpresse', 'Hackenschmidt-Kniebeuge'], db: ['Goblet Squat', 'Kurzhantel-Kniebeuge'], bw: ['Kniebeuge', 'Bulgarische Kniebeuge'] },
    hinge: { gym: ['Rumänisches Kreuzheben', 'Kreuzheben', 'Hip Thrust (Langhantel)'], db: ['Rumänisches Kreuzheben (Kurzhantel)', 'Hip Thrust (Kurzhantel)'], bw: ['Hip Thrust (einbeinig)', 'Glute Bridge'] },
    lunge: { gym: ['Ausfallschritte (Kurzhantel)', 'Bulgarische Kniebeuge (Kurzhantel)', 'Step-ups'], db: ['Ausfallschritte (Kurzhantel)', 'Bulgarische Kniebeuge (Kurzhantel)'], bw: ['Ausfallschritte', 'Step-ups'] },
    legcurl: { gym: ['Beinbeuger (Maschine)', 'Nordic Curls'], db: ['Beinbeuger mit Kurzhantel'], bw: ['Nordic Curls', 'Slider-Beinbeuger'] },
    hpush: { gym: ['Bankdrücken (Langhantel)', 'Brustpresse', 'Bankdrücken (Kurzhantel)'], db: ['Bankdrücken (Kurzhantel)', 'Liegestütze'], bw: ['Liegestütze', 'Dips'] },
    incline: { gym: ['Schrägbankdrücken (Kurzhantel)', 'Schrägbankdrücken (Langhantel)'], db: ['Schrägbankdrücken (Kurzhantel)'], bw: ['Liegestütze (Füße erhöht)'] },
    vpush: { gym: ['Schulterdrücken (Kurzhantel)', 'Military Press'], db: ['Schulterdrücken (Kurzhantel)', 'Arnold Press'], bw: ['Pike-Liegestütze'] },
    hpull: { gym: ['Rudern am Kabel', 'Langhantelrudern', 'Brustgestütztes Rudern'], db: ['Kurzhantelrudern einarmig', 'Brustgestütztes Rudern (Kurzhantel)'], bw: ['Rudern am Tisch / Ringe', 'Australian Pull-ups'] },
    vpull: { gym: ['Latzug', 'Klimmzüge', 'Latzug eng'], db: ['Klimmzüge', 'Pullover (Kurzhantel)'], bw: ['Klimmzüge', 'Negative Klimmzüge'] },
    lateral: { gym: ['Seitheben (Kurzhantel)', 'Seitheben am Kabel'], db: ['Seitheben (Kurzhantel)'], bw: ['Y-Raises (liegend)'] },
    rear: { gym: ['Face Pulls', 'Reverse Flys (Maschine)'], db: ['Reverse Flys (Kurzhantel)'], bw: ['Y-T-W Raises'] },
    biceps: { gym: ['Bizepscurls (Kurzhantel)', 'Bizepscurls am Kabel', 'Hammercurls'], db: ['Bizepscurls (Kurzhantel)', 'Hammercurls'], bw: ['Klimmzüge im Untergriff'] },
    triceps: { gym: ['Trizepsdrücken am Kabel', 'French Press (SZ)', 'Dips'], db: ['French Press (Kurzhantel)', 'Trizeps-Kickbacks'], bw: ['Enge Liegestütze', 'Bank-Dips'] },
    calves: { gym: ['Wadenheben (Maschine)', 'Wadenheben stehend'], db: ['Wadenheben (Kurzhantel)'], bw: ['Wadenheben einbeinig'] },
    core: { gym: ['Kabel-Crunch', 'Hängendes Beinheben', 'Pallof Press'], db: ['Plank', 'Russian Twists'], bw: ['Plank', 'Hollow Hold', 'Seitstütz'] },
  };
  const ISO = new Set(['lateral', 'rear', 'biceps', 'triceps', 'calves', 'core', 'legcurl']);
  const TIMED = /Plank|Hollow|Seitstütz/; // Halteübungen: "Wdh." = Sekunden

  const DAYS = {
    fbA: { name: 'Ganzkörper A', slots: ['squat', 'hpush', 'hpull', 'vpush', 'core'] },
    fbB: { name: 'Ganzkörper B', slots: ['hinge', 'vpull', 'incline', 'lunge', 'biceps', 'triceps'] },
    fbC: { name: 'Ganzkörper C', slots: ['squat:1', 'hpush:2', 'hpull:1', 'lateral', 'legcurl', 'core:1'] },
    upA: { name: 'Oberkörper A', slots: ['hpush', 'hpull', 'vpush', 'vpull', 'biceps', 'triceps'] },
    loA: { name: 'Unterkörper A', slots: ['squat', 'hinge', 'lunge', 'calves', 'core'] },
    upB: { name: 'Oberkörper B', slots: ['incline', 'vpull:1', 'hpull:1', 'lateral', 'rear', 'triceps:1'] },
    loB: { name: 'Unterkörper B', slots: ['hinge:1', 'squat:1', 'legcurl', 'calves', 'core:1'] },
    push: { name: 'Push (Brust, Schulter, Trizeps)', slots: ['hpush', 'vpush', 'incline', 'lateral', 'triceps'] },
    pull: { name: 'Pull (Rücken, Bizeps)', slots: ['vpull', 'hpull', 'rear', 'biceps', 'biceps:1'] },
    legs: { name: 'Beine', slots: ['squat', 'hinge', 'lunge', 'legcurl', 'calves'] },
  };
  const SPLITS = { 2: ['fbA', 'fbB'], 3: ['fbA', 'fbB', 'fbC'], 4: ['upA', 'loA', 'upB', 'loB'], 5: ['upA', 'loA', 'push', 'pull', 'legs'], 6: ['push', 'pull', 'legs', 'upB', 'loB', 'fbC'] };
  const EQUIP = { gym: 'Fitnessstudio', db: 'Zuhause mit Kurzhanteln', bw: 'Nur Körpergewicht' };

  const uid = () => Math.random().toString(36).slice(2, 9);

  function pick(slotSpec, equip) {
    const [slot, idx] = slotSpec.split(':');
    const list = LIB[slot][equip] || LIB[slot].bw;
    return { slot, name: list[Number(idx || 0) % list.length] };
  }

  function fromTemplate(opts) {
    const n = Math.max(2, Math.min(6, Number(opts.days) || 3));
    const long = Number(opts.minutes) >= 75, short = Number(opts.minutes) <= 45;
    return {
      name: `${n}× pro Woche · ${EQUIP[opts.equip]}`, source: 'Vorlage', createdAt: todayIso(), opts,
      days: SPLITS[n].map(k => {
        let slots = DAYS[k].slots;
        if (short) slots = slots.slice(0, 4);
        return {
          id: uid(), name: DAYS[k].name,
          exercises: slots.map(s => {
            const { slot, name } = pick(s, opts.equip);
            const iso = ISO.has(slot);
            return { id: uid(), slot, name, sets: iso ? (short ? 2 : 3) : (long ? 4 : 3), repsMin: iso ? 10 : 6, repsMax: iso ? 15 : 10,
              rest: iso ? 60 : 120, note: '' };
          }),
        };
      }),
    };
  }

  function allNames() { return [...new Set(Object.values(LIB).flatMap(o => Object.values(o).flat()))]; }
  function slotOf(name) {
    for (const [slot, o] of Object.entries(LIB)) if (Object.values(o).flat().includes(name)) return slot;
    return null;
  }
  function alternatives(ex, equip) {
    const slot = ex.slot || slotOf(ex.name);
    if (!slot) return allNames().slice(0, 0);
    const o = LIB[slot];
    return [...new Set([...(o[equip] || []), ...o.gym, ...o.db, ...o.bw])].filter(n => n !== ex.name);
  }

  async function fromCoach(opts) {
    const p = state.profile;
    const prompt = `Erstelle einen Trainingsplan als JSON für diese Person:
- ${p.sex === 'f' ? 'Frau' : 'Mann'}, ${Calc.age(p.birth)} Jahre, ${p.height} cm, ${p.weight} kg, Ziel: ${Calc.GOALS[p.goal]?.label}
- Krafttraining an ${opts.days} Tagen pro Woche, je ca. ${opts.minutes} Minuten, Ausstattung: ${EQUIP[opts.equip]}
- Weiterer Sport: ${opts.sport || 'keiner'}
- Einschränkungen/Wünsche: ${opts.notes || 'keine'}
Regeln: genau ${opts.days} Trainingstage, pro Tag 4–7 Übungen, sinnvoller Split, Grundübungen zuerst. Berücksichtige den weiteren Sport (z. B. bei Hockey: Beine nicht am Tag vor dem Spiel zerstören, Rumpf und Hüfte stärken, Verletzungsprophylaxe).
Verwende möglichst Übungsnamen aus dieser Liste: ${allNames().join(', ')}.
Format: {"name": "kurzer Planname", "tip": "1–2 Sätze, warum der Plan so aufgebaut ist", "days": [{"name": "Tagname", "exercises": [{"name": "...", "sets": 3, "repsMin": 8, "repsMax": 12, "rest": 90, "note": "kurzer Technik-Hinweis oder leer"}]}]}
Antworte nur mit dem JSON.`;
    const raw = await Coach.generate({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.5 } });
    const j = Coach.parseJson(raw);
    if (!j || !Array.isArray(j.days) || !j.days.length) throw new Error('Der Coach hat keinen gültigen Plan geliefert.');
    return {
      name: String(j.name || 'Coach-Plan').slice(0, 60), tip: j.tip || '', source: 'Coach', createdAt: todayIso(), opts,
      days: j.days.slice(0, 7).map(d => ({
        id: uid(), name: String(d.name || 'Tag').slice(0, 40),
        exercises: (d.exercises || []).slice(0, 10).map(e => ({
          id: uid(), name: String(e.name || 'Übung').slice(0, 60), slot: slotOf(e.name),
          sets: clamp(e.sets, 1, 8, 3), repsMin: clamp(e.repsMin, 1, 100, 8), repsMax: clamp(e.repsMax, 1, 100, 12), rest: clamp(e.rest, 15, 600, 90), note: String(e.note || '').slice(0, 140),
        })),
      })).filter(d => d.exercises.length),
    };
  }
  const clamp = (v, a, b, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };

  // Verlauf einer Übung
  async function lastFor(name) {
    const ws = (await DB.all('workouts')).filter(w => w.finishedAt).sort((a, b) => b.finishedAt - a.finishedAt);
    for (const w of ws) {
      const e = w.exercises.find(x => x.name === name);
      if (e && e.sets.some(s => s.done)) return { date: w.date, sets: e.sets.filter(s => s.done) };
    }
    return null;
  }
  const e1rm = (kg, reps) => kg * (1 + reps / 30); // Epley

  // Doppelte Progression: alle Sätze oben am Wiederholungsbereich → Gewicht rauf
  function suggest(ex, last) {
    if (!last) return null;
    const top = last.sets.reduce((m, s) => Math.max(m, s.kg || 0), 0);
    const allTop = last.sets.length >= ex.sets && last.sets.every(s => s.reps >= ex.repsMax);
    if (!top) return allTop ? { kg: 0, text: `Letztes Mal alle Sätze geschafft: heute ${ex.repsMax + 2} Wdh. anpeilen oder schwerere Variante.` } : null;
    if (allTop) {
      const step = /Kurzhantel|Curls|Seitheben|Kickbacks|Flys/.test(ex.name) ? 1 : 2.5;
      return { kg: top + step, text: `Stark! Heute ${fmtKg(top + step)} kg probieren.` };
    }
    return { kg: top, text: `Bleib bei ${fmtKg(top)} kg und hol mehr Wiederholungen.` };
  }
  const fmtKg = n => (Math.round(n * 4) / 4).toLocaleString('de-DE');

  return { LIB, EQUIP, TIMED, fromTemplate, fromCoach, alternatives, lastFor, suggest, e1rm, fmtKg, uid };
})();
