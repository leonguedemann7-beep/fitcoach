// Berechnungen: Tagesbedarf, Makros, Gewichtstrend.
const Calc = {
  ACTIVITY: {
    1.2: 'Kaum Bewegung (Büro, kein Sport)',
    1.375: 'Leicht aktiv (1–2× Sport/Woche)',
    1.55: 'Aktiv (3–4× Sport/Woche)',
    1.725: 'Sehr aktiv (5–6× Sport/Woche)',
    1.9: 'Extrem aktiv (täglich hart / körperliche Arbeit)',
  },
  GOALS: {
    lose: { label: 'Abnehmen (ca. 0,5 kg/Woche)', delta: -500 },
    lose_slow: { label: 'Langsam abnehmen (ca. 0,25 kg/Woche)', delta: -250 },
    maintain: { label: 'Gewicht halten', delta: 0 },
    gain: { label: 'Muskelaufbau (leichter Überschuss)', delta: 300 },
  },

  age(birth) {
    if (!birth) return 30;
    const b = new Date(birth), n = new Date();
    let a = n.getFullYear() - b.getFullYear();
    if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--;
    return a;
  },

  // Mifflin-St Jeor
  bmr(p, weight) {
    const w = weight || p.weight;
    const base = 10 * w + 6.25 * p.height - 5 * Calc.age(p.birth);
    return p.sex === 'f' ? base - 161 : base + 5;
  },

  targets(p, weight) {
    const w = weight || p.weight;
    const tdee = Calc.bmr(p, w) * Number(p.activity || 1.375);
    const goal = Calc.GOALS[p.goal] || Calc.GOALS.maintain;
    const kcal = Math.round((tdee + goal.delta + Number(p.kcalAdjust || 0)) / 10) * 10;
    const protein = Math.round(w * (p.goal === 'maintain' ? 1.6 : 2.0));
    const fat = Math.round((kcal * 0.25) / 9);
    const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
    return { tdee: Math.round(tdee), kcal, protein, fat, carbs };
  },

  // 7-Tage-Durchschnitt bis einschließlich date
  avg7(weights, date) {
    const end = new Date(date);
    const start = new Date(end); start.setDate(start.getDate() - 6);
    const vals = weights.filter(w => {
      const d = new Date(w.date);
      return d >= start && d <= end;
    }).map(w => w.kg);
    if (!vals.length) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  },

  sumDay(entries) {
    return entries.reduce((s, e) => ({
      kcal: s.kcal + (e.kcal || 0),
      protein: s.protein + (e.protein || 0),
      carbs: s.carbs + (e.carbs || 0),
      fat: s.fat + (e.fat || 0),
    }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  },
};
