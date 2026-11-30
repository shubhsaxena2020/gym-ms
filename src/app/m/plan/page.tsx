import type { Metadata } from "next";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { fitnessPlans } from "@/db/schema";
import { requireMember } from "@/lib/auth";
import { DietView, WorkoutView } from "@/components/plan-view";
import type { Diet, Workout } from "@/server/fitness";

export const metadata: Metadata = { title: "My plan" };

export default async function MemberPlan() {
  const u = await requireMember("/m/plan");
  const db = await getDb();
  const plans = await db.select().from(fitnessPlans).where(and(eq(fitnessPlans.memberId, u.memberId), eq(fitnessPlans.status, "active"))).orderBy(desc(fitnessPlans.createdAt));
  const w = plans.find((p) => p.kind === "workout");
  const d = plans.find((p) => p.kind === "diet");
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">My plan</h1>
      <section className="rounded-2xl border bg-white p-4" data-testid="member-workout">
        <h2 className="mb-3 font-semibold">{w?.title ?? "Workout"}</h2>
        {w ? <WorkoutView w={w.content as Workout} /> : <p className="text-sm text-muted-foreground">Your trainer hasn&apos;t shared a workout plan yet. Ask at the desk!</p>}
      </section>
      <section className="rounded-2xl border bg-white p-4" data-testid="member-diet">
        <h2 className="mb-3 font-semibold">{d?.title ?? "Diet"}</h2>
        {d ? <DietView d={d.content as Diet} /> : <p className="text-sm text-muted-foreground">No diet plan yet.</p>}
      </section>
      <p className="text-center text-xs text-muted-foreground">Plans are prepared by your trainer. Talk to them before changing anything, especially if you have a medical condition.</p>
    </div>
  );
}
