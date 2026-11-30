"use client";

import * as React from "react";
import { Camera } from "lucide-react";
import { ActionForm, Field, SelectField, SubmitButton, TextField } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { MemberPicker, type Picked } from "@/components/member-picker";
import { Label } from "@/components/ui/label";

type Member = {
  id?: string;
  name?: string;
  phone?: string;
  email?: string;
  gender?: string;
  dob?: string | null;
  address?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  goal?: string;
  experience?: string;
  dietPref?: string;
  heightCm?: number | null;
  source?: string;
  branchId?: string | null;
  trainerId?: string | null;
  medicalNotes?: string;
  notes?: string;
  photo?: string | null;
};

export type Referrer = Picked | null;

/** Resize a picked/captured photo to 320 px JPEG in the browser (keeps uploads tiny). */
async function resize(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const s = Math.min(img.width, img.height);
    const c = document.createElement("canvas");
    c.width = c.height = 320;
    c.getContext("2d")!.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 320, 320);
    return c.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function MemberForm({
  action,
  member = {},
  branches,
  trainers,
  canMedical,
  submitLabel,
  referrer = null,
}: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>;
  member?: Member;
  branches: { id: string; name: string }[];
  trainers: { id: string; name: string }[];
  canMedical: boolean;
  submitLabel: string;
  referrer?: Referrer;
}) {
  const [photo, setPhoto] = React.useState<string>(member.photo ?? "");
  const [changed, setChanged] = React.useState(false);
  const [err, setErr] = React.useState("");
  return (
    <ActionForm action={action} className="space-y-6">
      {member.id && <input type="hidden" name="id" value={member.id} />}
      <input type="hidden" name="photo" value={changed ? photo : ""} />
      <div className="grid gap-6 rounded-xl border bg-white p-5 lg:grid-cols-[180px_1fr]">
        <div className="flex flex-col items-center gap-2">
          <div className="flex size-32 items-center justify-center overflow-hidden rounded-full border bg-zinc-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {photo ? <img src={photo} alt="Member photo" className="size-full object-cover" /> : <Camera className="size-8 text-zinc-300" />}
          </div>
          <label className="cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-zinc-50">
            {photo ? "Change photo" : "Add photo"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="user"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.size > 12 * 1024 * 1024) return setErr("Photo is larger than 12 MB.");
                try {
                  setPhoto(await resize(f));
                  setChanged(true);
                  setErr("");
                } catch {
                  setErr("Could not read that image.");
                }
              }}
            />
          </label>
          {err && <p className="text-xs text-red-600">{err}</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" name="name" defaultValue={member.name} required autoComplete="off" />
          <Field label="Mobile number" name="phone" defaultValue={member.phone} required inputMode="tel" placeholder="10-digit mobile" />
          <label className="flex items-center gap-2 text-xs text-muted-foreground sm:col-span-2">
            <input type="checkbox" name="allowDuplicate" value="1" /> Same phone as another member is OK (family)
          </label>
          <Field label="Email" name="email" type="email" defaultValue={member.email} />
          <SelectField label="Gender" name="gender" defaultValue={member.gender ?? ""} options={[{ value: "", label: "—" }, { value: "male", label: "Male" }, { value: "female", label: "Female" }, { value: "other", label: "Other" }]} />
          <Field label="Date of birth" name="dob" type="date" defaultValue={member.dob ?? ""} hint="For birthday wishes" />
          <Field label="Height (cm)" name="heightCm" inputMode="numeric" defaultValue={member.heightCm ?? ""} />
          <Field label="Address" name="address" defaultValue={member.address} className="sm:col-span-2" />
        </div>
      </div>
      <div className="grid gap-4 rounded-xl border bg-white p-5 sm:grid-cols-2 lg:grid-cols-3">
        <SelectField label="Goal" name="goal" defaultValue={member.goal ?? "general_fitness"} options={[{ value: "fat_loss", label: "Fat loss" }, { value: "muscle_gain", label: "Muscle gain" }, { value: "general_fitness", label: "General fitness" }, { value: "strength", label: "Strength" }, { value: "endurance", label: "Endurance" }]} />
        <SelectField label="Experience" name="experience" defaultValue={member.experience ?? "beginner"} options={[{ value: "beginner", label: "Beginner" }, { value: "intermediate", label: "Intermediate" }, { value: "advanced", label: "Advanced" }]} />
        <SelectField label="Diet preference" name="dietPref" defaultValue={member.dietPref ?? "veg"} options={[{ value: "veg", label: "Vegetarian" }, { value: "egg", label: "Eggetarian" }, { value: "non_veg", label: "Non-vegetarian" }, { value: "vegan", label: "Vegan" }, { value: "jain", label: "Jain" }]} />
        <SelectField label="How did they hear about us?" name="source" defaultValue={member.source ?? "walk_in"} options={[{ value: "walk_in", label: "Walk-in" }, { value: "referral", label: "Referral" }, { value: "instagram", label: "Instagram" }, { value: "google", label: "Google" }, { value: "phone", label: "Phone call" }, { value: "website", label: "Website" }, { value: "justdial", label: "Justdial" }, { value: "other", label: "Other" }]} />
        {branches.length > 1 && <SelectField label="Home branch" name="branchId" defaultValue={member.branchId ?? ""} options={[{ value: "", label: "Default" }, ...branches.map((b) => ({ value: b.id, label: b.name }))]} />}
        <SelectField label="Assigned trainer" name="trainerId" defaultValue={member.trainerId ?? ""} options={[{ value: "", label: "None" }, ...trainers.map((t) => ({ value: t.id, label: t.name }))]} />
        <div className="grid gap-1.5 sm:col-span-2 lg:col-span-1">
          <Label>Referred by (existing member)</Label>
          <MemberPicker name="referredBy" initial={referrer} excludeId={member.id} placeholder="Search the referring member" />
        </div>
        <Field label="Emergency contact name" name="emergencyName" defaultValue={member.emergencyName} />
        <Field label="Emergency contact mobile" name="emergencyPhone" defaultValue={member.emergencyPhone} inputMode="tel" />
      </div>
      <div className="grid gap-4 rounded-xl border bg-white p-5 sm:grid-cols-2">
        {canMedical || !member.id ? (
          <TextField label="Medical notes (injuries, conditions)" name="medicalNotes" defaultValue={canMedical ? member.medicalNotes : ""} rows={3} hint="Visible to trainers, managers and the owner only." />
        ) : (
          <p className="text-sm text-muted-foreground">Medical notes are visible to trainers and managers only.</p>
        )}
        <TextField label="Notes" name="notes" defaultValue={member.notes} rows={3} />
      </div>
      <div className="flex justify-end">
        <SubmitButton size="lg">{submitLabel}</SubmitButton>
      </div>
    </ActionForm>
  );
}
