import type { Diet, Workout } from "@/server/fitness";

/**
 * Plain-text editing format for plan drafts so trainers can edit on a phone without a complex
 * editor. Workout:  "## Day 1 — Push" then "Exercise | sets | reps | rest | notes" lines.
 * Diet: "calories: 2100" style header lines, then "## 08:30 Breakfast" with "- item" lines.
 * Free text after "Notes:" lines become notes.
 */
export function workoutToText(w: Workout): string {
  const out = [`Summary: ${w.summary}`, ""];
  for (const d of w.days) {
    out.push(`## ${d.name} — ${d.focus}`);
    for (const e of d.exercises) out.push([e.name, e.sets, e.reps, e.rest, e.notes].filter((x, i) => i < 4 || x).join(" | "));
    out.push("");
  }
  for (const n of w.notes) out.push(`Note: ${n}`);
  return out.join("\n").trim();
}

export function textToWorkout(text: string): Workout {
  const w: Workout = { summary: "", days: [], notes: [] };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^summary:/i.test(line)) w.summary = line.replace(/^summary:\s*/i, "").slice(0, 400);
    else if (/^note:/i.test(line)) w.notes.push(line.replace(/^note:\s*/i, "").slice(0, 200));
    else if (line.startsWith("##")) {
      const [name, focus] = line.replace(/^#+\s*/, "").split(/\s+[—-]\s+/);
      w.days.push({ name: (name || `Day ${w.days.length + 1}`).slice(0, 60), focus: (focus ?? "").slice(0, 80), exercises: [] });
    } else {
      if (!w.days.length) w.days.push({ name: "Day 1", focus: "", exercises: [] });
      const [name, sets, reps, rest, notes] = line.split("|").map((s) => s.trim());
      const n = Math.max(1, Math.min(10, parseInt(sets ?? "3", 10) || 3));
      w.days[w.days.length - 1].exercises.push({ name: name.slice(0, 80), sets: n, reps: (reps || "10").slice(0, 20), rest: (rest || "60 s").slice(0, 20), notes: (notes ?? "").slice(0, 120) });
    }
  }
  w.days = w.days.filter((d) => d.exercises.length);
  return w;
}

export function dietToText(d: Diet): string {
  const out = [`Summary: ${d.summary}`, `Calories: ${d.calories}`, `Protein: ${d.proteinG}`, `Carbs: ${d.carbsG}`, `Fat: ${d.fatG}`, ""];
  for (const m of d.meals) {
    out.push(`## ${m.time} ${m.name}`);
    for (const i of m.items) out.push(`- ${i}`);
    out.push("");
  }
  for (const n of d.notes) out.push(`Note: ${n}`);
  return out.join("\n").trim();
}

export function textToDiet(text: string): Diet {
  const d: Diet = { summary: "", calories: 2000, proteinG: 100, carbsG: 220, fatG: 60, meals: [], notes: [] };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const kv = /^(summary|calories|protein|carbs|fat):\s*(.*)$/i.exec(line);
    if (kv) {
      const k = kv[1].toLowerCase();
      const num = parseInt(kv[2], 10);
      if (k === "summary") d.summary = kv[2].slice(0, 400);
      else if (Number.isFinite(num)) {
        if (k === "calories") d.calories = num;
        if (k === "protein") d.proteinG = num;
        if (k === "carbs") d.carbsG = num;
        if (k === "fat") d.fatG = num;
      }
    } else if (/^note:/i.test(line)) d.notes.push(line.replace(/^note:\s*/i, "").slice(0, 200));
    else if (line.startsWith("##")) {
      const rest = line.replace(/^#+\s*/, "");
      const mt = /^(\d{1,2}:\d{2})\s+(.*)$/.exec(rest);
      d.meals.push({ time: mt ? mt[1] : "", name: (mt ? mt[2] : rest).slice(0, 40) || "Meal", items: [] });
    } else {
      if (!d.meals.length) d.meals.push({ time: "", name: "Meal", items: [] });
      d.meals[d.meals.length - 1].items.push(line.replace(/^[-*•]\s*/, "").slice(0, 120));
    }
  }
  d.meals = d.meals.filter((m) => m.items.length);
  return d;
}
