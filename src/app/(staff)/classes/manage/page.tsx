import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { branches, classSlots, classTypes } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { WEEKDAYS } from "@/lib/time";
import { ActionForm, Field, InlineAction, SelectField, SubmitButton } from "@/components/form";
import { PageHeader, Section } from "@/components/kit";
import { addSlotAction, removeSlotAction, saveClassTypeAction } from "@/actions/classes";
import { trainersList } from "@/server/members";

export const metadata: Metadata = { title: "Timetable" };

export default async function ManageClassesPage() {
  await requirePage("classes.manage");
  const db = await getDb();
  const [types, slots, trainers, br] = await Promise.all([
    db.select().from(classTypes).orderBy(asc(classTypes.name)),
    db.select().from(classSlots).where(eq(classSlots.active, true)).orderBy(asc(classSlots.weekday), asc(classSlots.startTime)),
    trainersList(db),
    db.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.active, true)),
  ]);
  const tn = new Map(trainers.map((t) => [t.id, t.name]));
  const ty = new Map(types.map((t) => [t.id, t]));
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Timetable & class types" description="Weekly recurring classes. Sessions are generated two weeks ahead automatically." back={{ href: "/classes", label: "Classes" }} />
      <Section title="Weekly timetable">
        <ul className="divide-y text-sm">
          {slots.map((s) => (
            <li key={s.id} className="flex items-center justify-between py-2">
              <span>
                <span className="inline-block w-10 font-medium">{WEEKDAYS[s.weekday]}</span> <span className="tabular">{s.startTime}</span> · <span style={{ color: ty.get(s.classTypeId)?.color }}>●</span> {ty.get(s.classTypeId)?.name} · {s.trainerId ? tn.get(s.trainerId) : "No trainer"} · cap {s.capacity}
              </span>
              <InlineAction action={removeSlotAction} fields={{ id: s.id }} label="Remove" variant="ghost" confirm="Remove this weekly slot?" />
            </li>
          ))}
        </ul>
        <ActionForm action={addSlotAction} className="mt-4 grid items-end gap-3 border-t pt-4 sm:grid-cols-3 lg:grid-cols-6">
          <SelectField label="Class" name="classTypeId" options={types.map((t) => ({ value: t.id, label: t.name }))} />
          <SelectField label="Day" name="weekday" options={WEEKDAYS.map((d, i) => ({ value: String(i), label: d }))} />
          <Field label="Time" name="startTime" type="time" required />
          <SelectField label="Trainer" name="trainerId" options={[{ value: "", label: "—" }, ...trainers.map((t) => ({ value: t.id, label: t.name }))]} />
          <Field label="Capacity" name="capacity" type="number" min={1} defaultValue={20} />
          {br.length > 1 ? <SelectField label="Branch" name="branchId" options={br.map((b) => ({ value: b.id, label: b.name }))} /> : <input type="hidden" name="branchId" value={br[0]?.id ?? ""} />}
          <SubmitButton className="sm:col-span-3 lg:col-span-6 lg:justify-self-start">Add to timetable</SubmitButton>
        </ActionForm>
      </Section>
      <Section title="Class types">
        <div className="space-y-4">
          {types.map((t) => (
            <ActionForm key={t.id} action={saveClassTypeAction} className="grid items-end gap-3 sm:grid-cols-6">
              <input type="hidden" name="id" value={t.id} />
              <Field label="Name" name="name" defaultValue={t.name} className="sm:col-span-2" />
              <Field label="Minutes" name="durationMin" type="number" defaultValue={t.durationMin} />
              <Field label="Capacity" name="capacity" type="number" defaultValue={t.capacity} />
              <Field label="Colour" name="color" type="color" defaultValue={t.color} />
              <SubmitButton variant="outline">Save</SubmitButton>
            </ActionForm>
          ))}
          <ActionForm action={saveClassTypeAction} resetOnSuccess className="grid items-end gap-3 border-t pt-4 sm:grid-cols-6">
            <Field label="New class type" name="name" placeholder="e.g. Spinning" className="sm:col-span-2" required />
            <Field label="Minutes" name="durationMin" type="number" defaultValue={45} />
            <Field label="Capacity" name="capacity" type="number" defaultValue={15} />
            <Field label="Colour" name="color" type="color" defaultValue="#6366f1" />
            <SubmitButton>Add</SubmitButton>
          </ActionForm>
        </div>
      </Section>
    </div>
  );
}
