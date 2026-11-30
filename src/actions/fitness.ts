"use server";

import { and, desc, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { fitnessPlans, memberMeasurements, members } from "@/db/schema";
import { toActionError, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { requirePerm } from "@/lib/auth";
import { textToDiet, textToWorkout } from "@/lib/fitness-text";
import { getSetting } from "@/lib/settings";
import { ageFromDob } from "@/lib/time";
import { aiDiet, aiWorkout, AiUnavailable, runAi } from "@/server/ai";
import { calorieTargets, DietSchema, dietTemplate, GOALS, WorkoutSchema, workoutTemplate, type Goal } from "@/server/fitness";

const uuid = z.string().uuid();

/** Creates a DRAFT plan: AI when requested and available, otherwise the rule-based template. */
export async function generatePlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("plans.fitness");
    const memberId = uuid.parse(fd.get("memberId"));
    const kind = z.enum(["workout", "diet"]).parse(fd.get("kind"));
    const goal = z.enum(GOALS).parse(fd.get("goal")) as Goal;
    const daysPerWeek = z.coerce.number().int().min(3).max(6).catch(4).parse(fd.get("days"));
    const useAi = fd.get("useAi") === "1";
    const db = await getDb();
    const [[m], [w], ai] = await Promise.all([
      db.select().from(members).where(eq(members.id, memberId)).limit(1),
      db.select({ g: memberMeasurements.weightG }).from(memberMeasurements).where(and(eq(memberMeasurements.memberId, memberId))).orderBy(desc(memberMeasurements.date)).limit(1),
      getSetting(db, "ai"),
    ]);
    if (!m) throw new UserError("Member not found.");
    const age = m.dob ? ageFromDob(m.dob) : null;
    const weightKg = w?.g ? w.g / 1000 : null;
    let content: unknown;
    let source: "ai" | "template" = "template";
    let note = "";
    if (kind === "workout") {
      content = workoutTemplate({ goal, experience: m.experience, daysPerWeek, medicalNotes: m.medicalNotes });
      if (useAi && ai.enabled && ai.planDrafts) {
        try {
          const r = await runAi(db, { feature: "workout_draft", userId: user.id, inputRef: `member:${memberId}` }, () => aiWorkout({ goal, experience: m.experience, daysPerWeek, gender: m.gender, age, hasMedicalNotes: Boolean(m.medicalNotes) }));
          content = WorkoutSchema.parse(r.value);
          source = "ai";
        } catch (e) {
          if (!(e instanceof AiUnavailable)) throw e;
          note = ` ${e.message}`;
        }
      }
    } else {
      const tpl = dietTemplate({ weightKg, heightCm: m.heightCm, age, gender: m.gender, goal, dietPref: m.dietPref, medicalNotes: m.medicalNotes });
      content = tpl;
      if (useAi && ai.enabled && ai.planDrafts) {
        try {
          const t = calorieTargets({ weightKg: weightKg ?? 70, heightCm: m.heightCm ?? 168, age: age ?? 28, gender: m.gender, goal });
          const r = await runAi(db, { feature: "diet_draft", userId: user.id, inputRef: `member:${memberId}` }, () => aiDiet({ goal, dietPref: m.dietPref, ...t, hasMedicalNotes: Boolean(m.medicalNotes) }));
          content = DietSchema.parse(r.value);
          source = "ai";
        } catch (e) {
          if (!(e instanceof AiUnavailable)) throw e;
          note = ` ${e.message}`;
        }
      }
    }
    const title = `${goal.replace("_", " ").replace(/^\w/, (c) => c.toUpperCase())} ${kind === "workout" ? `plan (${daysPerWeek} days)` : "diet"}`;
    await db.insert(fitnessPlans).values({ memberId, kind, title, content, source, status: "draft", createdBy: user.id });
    await audit(db, { userId: user.id, userName: user.name, action: "plan.draft", entity: "member", entityId: memberId, details: { kind, source } });
    revalidatePath(`/members/${memberId}`);
    return { ok: true, message: `${source === "ai" ? "AI" : "Template"} draft created — review and edit it, then make it active.${note}` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function savePlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("plans.fitness");
    const id = uuid.parse(fd.get("id"));
    const title = z.string().trim().min(2).max(80).parse(fd.get("title"));
    const text = z.string().max(20000).parse(fd.get("text"));
    const db = await getDb();
    const [p] = await db.select().from(fitnessPlans).where(eq(fitnessPlans.id, id)).limit(1);
    if (!p) throw new UserError("Plan not found.");
    const parsed = p.kind === "workout" ? WorkoutSchema.safeParse(textToWorkout(text)) : DietSchema.safeParse(textToDiet(text));
    if (!parsed.success) throw new UserError(`Could not read the plan: ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}. Keep the "## Day" / "## 08:30 Meal" headings.`);
    await db.update(fitnessPlans).set({ title, content: parsed.data }).where(eq(fitnessPlans.id, id));
    await audit(db, { userId: user.id, userName: user.name, action: "plan.edit", entity: "member", entityId: p.memberId });
    revalidatePath(`/members/${p.memberId}`);
    return { ok: true, message: "Plan saved." };
  } catch (e) {
    return toActionError(e);
  }
}

/** Activating a plan archives the member's other active plan of the same kind. */
export async function setPlanStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("plans.fitness");
    const id = uuid.parse(fd.get("id"));
    const status = z.enum(["active", "archived"]).parse(fd.get("status"));
    const db = await getDb();
    const [p] = await db.select().from(fitnessPlans).where(eq(fitnessPlans.id, id)).limit(1);
    if (!p) throw new UserError("Plan not found.");
    if (status === "active") await db.update(fitnessPlans).set({ status: "archived" }).where(and(eq(fitnessPlans.memberId, p.memberId), eq(fitnessPlans.kind, p.kind), eq(fitnessPlans.status, "active"), ne(fitnessPlans.id, id)));
    await db.update(fitnessPlans).set({ status }).where(eq(fitnessPlans.id, id));
    await audit(db, { userId: user.id, userName: user.name, action: `plan.${status}`, entity: "member", entityId: p.memberId });
    revalidatePath(`/members/${p.memberId}`);
    return { ok: true, message: status === "active" ? "Plan is now visible in the member's app." : "Plan archived." };
  } catch (e) {
    return toActionError(e);
  }
}
