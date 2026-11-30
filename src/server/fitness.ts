import { z } from "zod";

/** Shapes shared by template generators, AI drafts (validated) and the editors. */
export const WorkoutSchema = z.object({
  summary: z.string().max(400),
  days: z
    .array(
      z.object({
        name: z.string().max(60),
        focus: z.string().max(80),
        exercises: z.array(z.object({ name: z.string().max(80), sets: z.number().int().min(1).max(10), reps: z.string().max(20), rest: z.string().max(20), notes: z.string().max(120).default("") })).min(1).max(12),
      }),
    )
    .min(1)
    .max(7),
  notes: z.array(z.string().max(200)).max(10),
});
export type Workout = z.infer<typeof WorkoutSchema>;

export const DietSchema = z.object({
  summary: z.string().max(400),
  calories: z.number().int().min(800).max(6000),
  proteinG: z.number().int().min(20).max(400),
  carbsG: z.number().int().min(20).max(900),
  fatG: z.number().int().min(10).max(300),
  meals: z.array(z.object({ time: z.string().max(20), name: z.string().max(40), items: z.array(z.string().max(120)).min(1).max(10) })).min(3).max(8),
  notes: z.array(z.string().max(200)).max(10),
});
export type Diet = z.infer<typeof DietSchema>;

export const GOALS = ["fat_loss", "muscle_gain", "general_fitness", "strength", "endurance"] as const;
export const EXPERIENCE = ["beginner", "intermediate", "advanced"] as const;
export const DIET_PREFS = ["veg", "egg", "non_veg", "vegan", "jain"] as const;
export type Goal = (typeof GOALS)[number];

type Ex = [name: string, sets: number, reps: string];
const LIB: Record<string, Ex[]> = {
  push: [["Barbell bench press", 4, "6-10"], ["Incline dumbbell press", 3, "8-12"], ["Seated dumbbell shoulder press", 3, "8-12"], ["Cable lateral raise", 3, "12-15"], ["Triceps rope pushdown", 3, "10-15"], ["Push-ups", 2, "AMRAP"]],
  pull: [["Lat pulldown", 4, "8-12"], ["Seated cable row", 3, "8-12"], ["One-arm dumbbell row", 3, "10-12"], ["Face pull", 3, "12-15"], ["Dumbbell biceps curl", 3, "10-12"], ["Hammer curl", 2, "12"]],
  legs: [["Barbell back squat", 4, "6-10"], ["Romanian deadlift", 3, "8-10"], ["Leg press", 3, "10-12"], ["Walking lunges", 3, "10/leg"], ["Leg curl", 3, "12"], ["Standing calf raise", 3, "15"]],
  upper: [["Dumbbell bench press", 3, "8-12"], ["Lat pulldown", 3, "8-12"], ["Machine shoulder press", 3, "10-12"], ["Seated cable row", 3, "10-12"], ["Biceps curl + triceps pushdown superset", 3, "12"]],
  lower: [["Goblet squat", 3, "10-12"], ["Leg press", 3, "10-12"], ["Hip thrust", 3, "10-12"], ["Leg curl", 3, "12"], ["Plank", 3, "30-45 s"]],
  full: [["Goblet squat", 3, "10-12"], ["Dumbbell bench press", 3, "10-12"], ["Lat pulldown", 3, "10-12"], ["Dumbbell Romanian deadlift", 3, "10-12"], ["Seated shoulder press", 2, "12"], ["Plank", 3, "30 s"]],
  conditioning: [["Treadmill incline walk", 1, "20 min"], ["Kettlebell swings", 4, "15"], ["Battle ropes", 4, "30 s"], ["Rowing machine intervals", 6, "250 m"], ["Mountain climbers", 3, "30 s"]],
  strength: [["Back squat (heavy)", 5, "3-5"], ["Bench press (heavy)", 5, "3-5"], ["Deadlift", 3, "3-5"], ["Overhead press", 4, "5"], ["Weighted pull-up / assisted", 4, "5-8"]],
};

function day(name: string, focus: string, key: keyof typeof LIB, exp: string, goal: Goal): Workout["days"][number] {
  const setAdj = exp === "beginner" ? -1 : exp === "advanced" ? 1 : 0;
  const rest = goal === "strength" ? "2-3 min" : goal === "fat_loss" || goal === "endurance" ? "45-60 s" : "60-90 s";
  const list = LIB[key].slice(0, exp === "beginner" ? 5 : 6);
  return { name, focus, exercises: list.map(([n, sets, reps]) => ({ name: n, sets: Math.max(1, Math.min(10, sets + (reps.includes("min") || reps.includes(" m") ? 0 : setAdj))), reps, rest, notes: "" })) };
}

/** Rule-based training split from goal x experience x days per week. */
export function workoutTemplate(input: { goal: Goal; experience: string; daysPerWeek: number; medicalNotes?: string }): Workout {
  const d = Math.max(3, Math.min(6, input.daysPerWeek));
  const g = input.goal, e = input.experience;
  let days: Workout["days"];
  if (g === "strength") days = [day("Day 1", "Squat + bench", "strength", e, g), day("Day 2", "Upper accessories", "upper", e, g), day("Day 3", "Deadlift + press", "strength", e, g), day("Day 4", "Lower accessories", "lower", e, g)].slice(0, Math.min(d, 4));
  else if (d === 3) days = e === "beginner" ? [day("Day 1", "Full body A", "full", e, g), day("Day 2", "Full body B", "upper", e, g), day("Day 3", "Full body C", "lower", e, g)] : [day("Day 1", "Push", "push", e, g), day("Day 2", "Pull", "pull", e, g), day("Day 3", "Legs", "legs", e, g)];
  else if (d === 4) days = [day("Day 1", "Upper", "upper", e, g), day("Day 2", "Lower", "lower", e, g), day("Day 3", "Upper (volume)", "push", e, g), day("Day 4", "Lower (volume)", "legs", e, g)];
  else days = [day("Day 1", "Push", "push", e, g), day("Day 2", "Pull", "pull", e, g), day("Day 3", "Legs", "legs", e, g), day("Day 4", "Upper", "upper", e, g), day("Day 5", "Lower", "lower", e, g), day("Day 6", "Conditioning", "conditioning", e, g)].slice(0, d);
  if ((g === "fat_loss" || g === "endurance") && !days.some((x) => x.focus === "Conditioning")) {
    for (const x of days) x.exercises.push({ name: "Cardio finisher (cycle/treadmill)", sets: 1, reps: "15-20 min", rest: "—", notes: "Zone 2, conversational pace" });
  }
  const notes = [
    "Warm up 8-10 minutes (light cardio + mobility) before every session.",
    e === "beginner" ? "Learn the movement first: stop 2-3 reps before failure for the first 4 weeks." : "Progressive overload: add reps, then weight, week to week.",
    g === "fat_loss" ? "Aim for 8,000-10,000 steps a day outside the gym." : g === "muscle_gain" ? "Train each muscle twice a week; sleep 7-8 hours." : "Keep a training log; review with your trainer every 4 weeks.",
  ];
  if (input.medicalNotes?.trim()) notes.unshift("Medical notes on file — trainer must review exercise selection before starting.");
  const label = g.replace("_", " ");
  return { summary: `${d}-day ${label} plan for ${/^[aeiou]/.test(e) ? "an" : "a"} ${e} lifter.`, days, notes };
}

/** Mifflin-St Jeor BMR x activity, adjusted for the goal; macros from protein-first targets. */
export function calorieTargets(input: { weightKg: number; heightCm: number; age: number; gender: string; goal: Goal }) {
  const base = 10 * input.weightKg + 6.25 * input.heightCm - 5 * input.age + (input.gender === "female" ? -161 : 5);
  const tdee = base * 1.55;
  const adj = input.goal === "fat_loss" ? -450 : input.goal === "muscle_gain" ? 300 : 0;
  const calories = Math.round((tdee + adj) / 10) * 10;
  const proteinPerKg = input.goal === "muscle_gain" ? 1.8 : input.goal === "fat_loss" ? 1.6 : 1.3;
  const proteinG = Math.round(input.weightKg * proteinPerKg);
  const fatG = Math.round((calories * 0.25) / 9);
  const carbsG = Math.max(50, Math.round((calories - proteinG * 4 - fatG * 9) / 4));
  return { calories, proteinG, carbsG, fatG };
}

const MEALS: Record<string, { name: string; time: string; items: string[] }[]> = {
  veg: [
    { time: "07:00", name: "Early morning", items: ["Warm water with lemon", "5 soaked almonds + 2 walnuts"] },
    { time: "08:30", name: "Breakfast", items: ["Moong dal chilla (2) with mint chutney", "150 g low-fat curd"] },
    { time: "11:00", name: "Mid-morning", items: ["1 fruit (apple/guava/orange)", "Roasted chana (30 g)"] },
    { time: "13:30", name: "Lunch", items: ["2 multigrain rotis or 1 cup brown rice", "1 cup dal", "100 g paneer/tofu sabzi", "Salad"] },
    { time: "17:00", name: "Pre-workout", items: ["Banana", "Black coffee or green tea"] },
    { time: "19:30", name: "Post-workout", items: ["Whey/soy protein in water or 200 ml toned milk", "Sprouts chaat"] },
    { time: "21:00", name: "Dinner", items: ["1-2 rotis", "Mixed veg sabzi", "100 g paneer bhurji or soya chunks"] },
  ],
  egg: [
    { time: "07:00", name: "Early morning", items: ["Warm water", "5 soaked almonds"] },
    { time: "08:30", name: "Breakfast", items: ["3 egg-white + 1 whole egg omelette with veggies", "2 slices brown bread"] },
    { time: "11:00", name: "Mid-morning", items: ["1 fruit", "150 g curd"] },
    { time: "13:30", name: "Lunch", items: ["2 rotis or 1 cup rice", "1 cup dal", "Egg curry (2 eggs)", "Salad"] },
    { time: "17:00", name: "Pre-workout", items: ["Banana + black coffee"] },
    { time: "19:30", name: "Post-workout", items: ["Whey protein or 2 boiled eggs", "Sprouts"] },
    { time: "21:00", name: "Dinner", items: ["1-2 rotis", "Paneer/veg sabzi", "Salad"] },
  ],
  non_veg: [
    { time: "07:00", name: "Early morning", items: ["Warm water", "5 soaked almonds"] },
    { time: "08:30", name: "Breakfast", items: ["Oats (40 g) with milk", "2 boiled eggs"] },
    { time: "11:00", name: "Mid-morning", items: ["1 fruit", "Buttermilk"] },
    { time: "13:30", name: "Lunch", items: ["1 cup rice or 2 rotis", "150 g chicken/fish curry (less oil)", "1 cup dal", "Salad"] },
    { time: "17:00", name: "Pre-workout", items: ["Banana + black coffee"] },
    { time: "19:30", name: "Post-workout", items: ["Whey protein", "Fruit"] },
    { time: "21:00", name: "Dinner", items: ["150 g grilled chicken/fish", "Sauteed vegetables", "1 roti"] },
  ],
};

export function dietTemplate(input: { weightKg?: number | null; heightCm?: number | null; age?: number | null; gender: string; goal: Goal; dietPref: string; medicalNotes?: string }): Diet {
  const notes: string[] = [];
  const weightKg = input.weightKg ?? 70;
  const heightCm = input.heightCm ?? 168;
  const age = input.age ?? 28;
  if (!input.weightKg) notes.push("No weight on file — calories assume 70 kg. Add a measurement to personalise.");
  if (!input.heightCm) notes.push("No height on file — assumed 168 cm.");
  const t = calorieTargets({ weightKg, heightCm, age, gender: input.gender, goal: input.goal });
  const pref = input.dietPref === "egg" || input.dietPref === "non_veg" ? input.dietPref : "veg";
  const meals = MEALS[pref].map((m) => ({ ...m, items: [...m.items] }));
  if (input.dietPref === "vegan") for (const m of meals) m.items = m.items.map((i) => i.replace(/paneer/gi, "tofu").replace(/curd|milk|buttermilk/gi, "soy curd/milk").replace(/whey/gi, "pea"));
  if (input.dietPref === "jain") notes.push("Jain: replace onion/garlic/root vegetables with permitted alternatives.");
  notes.push("Drink 3-4 litres of water a day; limit sugar, fried food and packaged snacks.");
  if (input.medicalNotes?.trim()) notes.unshift("Medical notes on file — review with a doctor/dietitian before following this plan.");
  return { summary: `${t.calories} kcal/day ${input.goal.replace("_", " ")} plan (${pref.replace("_", "-")}).`, ...t, meals, notes };
}
