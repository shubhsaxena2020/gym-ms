import { Sparkles } from "lucide-react";
import type { fitnessPlans, members } from "@/db/schema";
import { dietToText, workoutToText } from "@/lib/fitness-text";
import { fmtDateTime } from "@/lib/time";
import { ActionForm, InlineAction, SelectField, SubmitButton } from "@/components/form";
import { EmptyState, Section, StatusBadge } from "@/components/kit";
import { DietView, WorkoutView } from "@/components/plan-view";
import { PlanEditor } from "@/components/plan-editor";
import { generatePlanAction, setPlanStatusAction } from "@/actions/fitness";
import type { Diet, Workout } from "@/server/fitness";

type Plan = typeof fitnessPlans.$inferSelect;
type Member = typeof members.$inferSelect;

export function FitnessPlans({ member, plans, canEdit, latestWeightG, canMedical }: { member: Member; plans: Plan[]; canEdit: boolean; latestWeightG: number | null; canMedical: boolean }) {
  return (
    <div className="space-y-6">
      {canEdit && (
        <Section title="Create a draft" description="Drafts are private until you make them active. AI drafts fall back to the built-in template library when AI is unavailable.">
          <ActionForm action={generatePlanAction} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <input type="hidden" name="memberId" value={member.id} />
            <SelectField label="Plan" name="kind" options={[{ value: "workout", label: "Workout plan" }, { value: "diet", label: "Diet plan" }]} />
            <SelectField label="Goal" name="goal" defaultValue={member.goal} options={[{ value: "fat_loss", label: "Fat loss" }, { value: "muscle_gain", label: "Muscle gain" }, { value: "general_fitness", label: "General fitness" }, { value: "strength", label: "Strength" }, { value: "endurance", label: "Endurance" }]} />
            <SelectField label="Days / week (workout)" name="days" defaultValue="4" options={["3", "4", "5", "6"].map((d) => ({ value: d, label: d }))} />
            <label className="flex h-8 items-center gap-2 text-sm">
              <input type="checkbox" name="useAi" value="1" defaultChecked /> <Sparkles className="size-4 text-violet-600" /> Use AI
            </label>
            <SubmitButton pendingText="Drafting…">Generate draft</SubmitButton>
          </ActionForm>
          <p className="mt-2 text-xs text-muted-foreground">
            Uses goal, experience ({member.experience}), diet preference ({member.dietPref.replace("_", "-")}){latestWeightG ? `, latest weight ${latestWeightG / 1000} kg` : ""}. Names, phone numbers and medical notes are never sent to AI.
            {canMedical && member.medicalNotes ? " Medical notes exist — review carefully." : ""}
          </p>
        </Section>
      )}
      {plans.length === 0 ? (
        <EmptyState title="No workout or diet plans yet" description={canEdit ? "Generate a draft above, then edit and activate it." : undefined} />
      ) : (
        plans.map((p) => (
          <Section
            key={p.id}
            title={
              <span className="flex flex-wrap items-center gap-2">
                {p.title} <StatusBadge status={p.status === "draft" ? "upcoming" : p.status === "archived" ? "cancelled" : "active"} label={p.status} />
                <span className="text-xs font-normal text-muted-foreground">
                  {p.kind} · {p.source === "ai" ? "AI draft" : p.source === "template" ? "template" : "manual"} · {fmtDateTime(p.createdAt)}
                </span>
              </span>
            }
            actions={
              canEdit && (
                <div className="flex gap-2">
                  {p.status !== "active" && <InlineAction action={setPlanStatusAction} fields={{ id: p.id, status: "active" }} label="Make active" variant="default" />}
                  {p.status !== "archived" && <InlineAction action={setPlanStatusAction} fields={{ id: p.id, status: "archived" }} label="Archive" variant="ghost" />}
                </div>
              )
            }
          >
            {p.kind === "workout" ? <WorkoutView w={p.content as Workout} /> : <DietView d={p.content as Diet} />}
            {canEdit && p.status !== "archived" && <PlanEditor id={p.id} title={p.title} text={p.kind === "workout" ? workoutToText(p.content as Workout) : dietToText(p.content as Diet)} />}
          </Section>
        ))
      )}
    </div>
  );
}
