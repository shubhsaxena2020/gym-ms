"use server";

import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";
import { and, eq, isNull, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { memberDocuments, memberMeasurements, members, memberships, users } from "@/db/schema";
import { formObject, toActionError, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { clientIp, invalidateSessionCache, requirePerm } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { normalizePhone } from "@/lib/phone";
import { getSetting } from "@/lib/settings";
import { todayIST } from "@/lib/time";
import { freezeMembership, transferMembership, unfreezeMembership, cancelMemberships } from "@/server/memberships";
import { nextMemberCode } from "@/server/members";

const uuid = z.string().uuid();
const optDate = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v == null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a valid date");
const phoneField = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) ctx.addIssue({ code: "custom", message: "Enter a valid 10-digit Indian mobile number" });
    return p ?? "";
  });

const MemberSchema = z.object({
  name: z.string().trim().min(2, "Enter the full name").max(80),
  phone: phoneField,
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email").max(120)]).default(""),
  gender: z.enum(["", "male", "female", "other"]).default(""),
  dob: optDate.refine((v) => !v || (v >= "1920-01-01" && v <= todayIST()), "Date of birth looks wrong"),
  address: z.string().trim().max(300).default(""),
  emergencyName: z.string().trim().max(80).default(""),
  emergencyPhone: z
    .string()
    .trim()
    .default("")
    .transform((v, ctx) => {
      if (!v) return "";
      const p = normalizePhone(v);
      if (!p) ctx.addIssue({ code: "custom", message: "Enter a valid mobile number" });
      return p ?? "";
    }),
  goal: z.enum(["fat_loss", "muscle_gain", "general_fitness", "strength", "endurance"]).default("general_fitness"),
  experience: z.enum(["beginner", "intermediate", "advanced"]).default("beginner"),
  dietPref: z.enum(["veg", "egg", "non_veg", "vegan", "jain"]).default("veg"),
  heightCm: z
    .string()
    .trim()
    .default("")
    .transform((v) => (v ? Number(v) : null))
    .refine((v) => v == null || (Number.isInteger(v) && v >= 90 && v <= 230), "Height in cm (90-230)"),
  source: z.enum(["walk_in", "referral", "instagram", "google", "phone", "website", "justdial", "other"]).default("walk_in"),
  referredBy: z.union([z.literal(""), uuid]).default(""),
  branchId: z.union([z.literal(""), uuid]).default(""),
  trainerId: z.union([z.literal(""), uuid]).default(""),
  medicalNotes: z.string().trim().max(1000).default(""),
  notes: z.string().trim().max(1000).default(""),
  photo: z
    .string()
    .default("")
    .refine((v) => !v || /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v), "Photo must be a JPEG/PNG/WebP image")
    .refine((v) => v.length <= 400_000, "Photo is too large (max ~300 KB after resize)"),
  allowDuplicate: z.string().optional(),
});

export async function createMemberAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  try {
    const user = await requirePerm("members.edit");
    const input = MemberSchema.parse(formObject(fd));
    const db = await getDb();
    if (!input.allowDuplicate) {
      const [dup] = await db.select({ id: members.id, name: members.name, code: members.code }).from(members).where(and(eq(members.phone, input.phone), isNull(members.deletedAt))).limit(1);
      if (dup) return { error: `${dup.name} (${dup.code}) already uses this mobile number. Tick "same phone is OK" to add a family member anyway.`, fieldErrors: { phone: "Already used by another member" } };
    }
    const gym = await getSetting(db, "gym");
    const branchId = input.branchId || user.branchId || (await activeBranch(user));
    const code = await nextMemberCode(db, gym.codePrefix);
    const [row] = await db
      .insert(members)
      .values({
        code,
        name: input.name,
        phone: input.phone,
        email: input.email,
        gender: input.gender,
        dob: input.dob,
        address: input.address,
        emergencyName: input.emergencyName,
        emergencyPhone: input.emergencyPhone,
        goal: input.goal,
        experience: input.experience,
        dietPref: input.dietPref,
        heightCm: input.heightCm,
        source: input.referredBy ? "referral" : input.source,
        referredBy: input.referredBy || null,
        branchId: branchId || null,
        trainerId: input.trainerId || null,
        medicalNotes: input.medicalNotes,
        notes: input.notes,
        photo: input.photo || null,
        joinedOn: todayIST(),
      })
      .returning({ id: members.id });
    id = row.id;
    await audit(db, { userId: user.id, userName: user.name, action: "member.create", entity: "member", entityId: id, ip: await clientIp() });
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/members/${id}?created=1`);
}

export async function updateMemberAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("members.edit");
    const id = uuid.parse(fd.get("id"));
    const input = MemberSchema.parse(formObject(fd));
    const db = await getDb();
    const [dup] = await db.select({ id: members.id, name: members.name }).from(members).where(and(eq(members.phone, input.phone), ne(members.id, id), isNull(members.deletedAt))).limit(1);
    if (dup && !input.allowDuplicate) return { error: `${dup.name} already uses this mobile number. Tick "same phone is OK" if this is a family member.`, fieldErrors: { phone: "Already used" } };
    const values: Partial<typeof members.$inferInsert> = {
      name: input.name,
      phone: input.phone,
      email: input.email,
      gender: input.gender,
      dob: input.dob,
      address: input.address,
      emergencyName: input.emergencyName,
      emergencyPhone: input.emergencyPhone,
      goal: input.goal,
      experience: input.experience,
      dietPref: input.dietPref,
      heightCm: input.heightCm,
      source: input.referredBy ? "referral" : input.source,
      referredBy: input.referredBy && input.referredBy !== id ? input.referredBy : null,
      trainerId: input.trainerId || null,
      notes: input.notes,
    };
    if (input.branchId) values.branchId = input.branchId;
    if (input.photo) values.photo = input.photo;
    if (fd.get("removePhoto") === "1") values.photo = null;
    // Front desk cannot see medical notes, so it must not be able to overwrite them either.
    if (can(user.role, "members.medical")) values.medicalNotes = input.medicalNotes;
    await db.update(members).set(values).where(eq(members.id, id));
    // Keep the portal login phone in sync.
    await db.update(users).set({ phone: input.phone, name: input.name }).where(and(eq(users.memberId, id), eq(users.role, "member"))).catch(() => {
      throw new UserError("Another login already uses this mobile number.");
    });
    await audit(db, { userId: user.id, userName: user.name, action: "member.update", entity: "member", entityId: id, details: { fields: Object.keys(values) } });
    revalidatePath(`/members/${id}`);
    return { ok: true, message: "Member updated." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function deleteMemberAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("members.delete");
    const id = uuid.parse(fd.get("id"));
    const db = await getDb();
    await db.update(members).set({ deletedAt: new Date() }).where(eq(members.id, id));
    await db.update(users).set({ active: false }).where(eq(users.memberId, id));
    invalidateSessionCache();
    await audit(db, { userId: user.id, userName: user.name, action: "member.delete", entity: "member", entityId: id });
  } catch (e) {
    return toActionError(e);
  }
  redirect("/members?deleted=1");
}

const num = (max: number) =>
  z
    .string()
    .trim()
    .default("")
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v == null || (Number.isFinite(v) && v > 0 && v <= max), `Enter a number up to ${max}`);

const MeasureSchema = z.object({
  memberId: uuid,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  weight: num(300),
  bodyFat: num(70),
  chest: num(250),
  waist: num(250),
  hips: num(250),
  arm: num(100),
  thigh: num(150),
  notes: z.string().trim().max(300).default(""),
});

export async function addMeasurementAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("plans.fitness").catch(() => requirePerm("members.edit"));
    const v = MeasureSchema.parse(formObject(fd));
    if (v.date > todayIST()) throw new UserError("Measurement date cannot be in the future.");
    if ([v.weight, v.bodyFat, v.chest, v.waist, v.hips, v.arm, v.thigh].every((x) => x == null)) throw new UserError("Enter at least one measurement.");
    const db = await getDb();
    const mm = (x: number | null) => (x == null ? null : Math.round(x * 10));
    await db.insert(memberMeasurements).values({ memberId: v.memberId, date: v.date, weightG: v.weight == null ? null : Math.round(v.weight * 1000), bodyFatX10: mm(v.bodyFat), chestMm: mm(v.chest), waistMm: mm(v.waist), hipsMm: mm(v.hips), armMm: mm(v.arm), thighMm: mm(v.thigh), notes: v.notes, createdBy: user.id });
    revalidatePath(`/members/${v.memberId}`);
    return { ok: true, message: "Measurement saved." };
  } catch (e) {
    return toActionError(e);
  }
}

const DOC_TYPES: Record<string, number[][]> = {
  "image/jpeg": [[0xff, 0xd8, 0xff]],
  "image/png": [[0x89, 0x50, 0x4e, 0x47]],
  "image/webp": [[0x52, 0x49, 0x46, 0x46]],
  "application/pdf": [[0x25, 0x50, 0x44, 0x46]],
};

export async function uploadDocumentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("members.edit");
    const memberId = uuid.parse(fd.get("memberId"));
    const kind = z.enum(["id_proof", "medical", "consent", "other"]).parse(fd.get("kind") ?? "other");
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new UserError("Choose a file to upload.");
    if (file.size > 2 * 1024 * 1024) throw new UserError("File is larger than 2 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sigs = DOC_TYPES[file.type];
    if (!sigs || !sigs.some((sig) => sig.every((b, i) => bytes[i] === b))) throw new UserError("Only JPEG, PNG, WebP or PDF files are allowed.");
    const db = await getDb();
    await db.insert(memberDocuments).values({ memberId, name: file.name.replace(/[^\w.\- ]/g, "_").slice(0, 100), kind, mime: file.type, size: file.size, data: Buffer.from(bytes).toString("base64"), uploadedBy: user.id });
    await audit(db, { userId: user.id, userName: user.name, action: "member.document_upload", entity: "member", entityId: memberId, details: { kind, size: file.size } });
    revalidatePath(`/members/${memberId}`);
    return { ok: true, message: "Document uploaded." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function deleteDocumentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("members.edit");
    const id = uuid.parse(fd.get("id"));
    const db = await getDb();
    const [d] = await db.delete(memberDocuments).where(eq(memberDocuments.id, id)).returning({ memberId: memberDocuments.memberId });
    if (d) {
      await audit(db, { userId: user.id, userName: user.name, action: "member.document_delete", entity: "member", entityId: d.memberId });
      revalidatePath(`/members/${d.memberId}`);
    }
    return { ok: true, message: "Document deleted." };
  } catch (e) {
    return toActionError(e);
  }
}

/** Creates (or resets) the member's portal login and returns a one-time PIN to share. */
export async function portalAccessAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("members.edit");
    const memberId = uuid.parse(fd.get("memberId"));
    const db = await getDb();
    const [m] = await db.select().from(members).where(eq(members.id, memberId)).limit(1);
    if (!m || m.deletedAt) throw new UserError("Member not found.");
    const pin = String(randomInt(100000, 999999));
    const hash = await bcrypt.hash(pin, 10);
    const [existing] = await db.select().from(users).where(eq(users.memberId, memberId)).limit(1);
    if (existing) {
      await db.update(users).set({ passwordHash: hash, active: true, phone: m.phone, sessionVersion: existing.sessionVersion + 1, failedLogins: 0, lockedUntil: null }).where(eq(users.id, existing.id));
      invalidateSessionCache({ userId: existing.id });
    } else {
      const [clash] = await db.select({ id: users.id }).from(users).where(eq(users.phone, m.phone)).limit(1);
      if (clash) throw new UserError("Another login already uses this mobile number (family members share a phone). Give this member a different number first.");
      await db.insert(users).values({ name: m.name, phone: m.phone, passwordHash: hash, role: "member", memberId, branchId: m.branchId });
    }
    await audit(db, { userId: user.id, userName: user.name, action: existing ? "member.portal_reset" : "member.portal_create", entity: "member", entityId: memberId });
    revalidatePath(`/members/${memberId}`);
    return { ok: true, message: `Portal login ready. Mobile ${m.phone}, temporary PIN ${pin} — share it now; it will not be shown again.`, data: { pin } };
  } catch (e) {
    return toActionError(e);
  }
}

// ---------- membership lifecycle ----------

export async function freezeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("memberships.freeze");
    const o = formObject(fd);
    const membershipId = uuid.parse(o.membershipId);
    const start = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a start date").parse(o.start);
    const days = z.coerce.number().int("Whole days only").min(1).max(365).parse(o.days);
    const reason = z.string().trim().min(3, "Enter a reason").max(200).parse(o.reason);
    const db = await getDb();
    const rules = await getSetting(db, "rules");
    const m = await freezeMembership(db, { membershipId, start, days, reason, userId: user.id, minDays: rules.minFreezeDays });
    await audit(db, { userId: user.id, userName: user.name, action: "membership.freeze", entity: "membership", entityId: membershipId, details: { days, start } });
    revalidatePath(`/members/${m.memberId}`);
    return { ok: true, message: `Frozen for ${days} day(s). New end date ${m.endDate}.` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function unfreezeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("memberships.freeze");
    const membershipId = uuid.parse(fd.get("membershipId"));
    const db = await getDb();
    const r = await unfreezeMembership(db, { membershipId });
    await audit(db, { userId: user.id, userName: user.name, action: "membership.unfreeze", entity: "membership", entityId: membershipId, details: { returnedDays: r.returnedDays } });
    revalidatePath(`/members/${r.membership.memberId}`);
    return { ok: true, message: `Unfrozen. ${r.returnedDays} unused day(s) returned; ends ${r.membership.endDate}.` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function transferAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("memberships.transfer");
    const membershipId = uuid.parse(fd.get("membershipId"));
    const toMemberId = z.string().uuid("Choose the member to transfer to").parse(fd.get("toMemberId"));
    const db = await getDb();
    const rules = await getSetting(db, "rules");
    if (!rules.allowTransfers) throw new UserError("Transfers are switched off in Settings → Rules.");
    const created = await transferMembership(db, { membershipId, toMemberId, userId: user.id });
    await audit(db, { userId: user.id, userName: user.name, action: "membership.transfer", entity: "membership", entityId: membershipId, details: { to: created.id } });
    revalidatePath("/members");
    return { ok: true, message: `Transferred. The new member's access runs ${created.startDate} to ${created.endDate}.${rules.transferFee ? ` Charge the transfer fee of ₹${rules.transferFee / 100} from Billing.` : ""}` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function cancelMembershipAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("memberships.cancel");
    const membershipId = uuid.parse(fd.get("membershipId"));
    const reason = z.string().trim().min(3, "Enter a reason").max(200).parse(fd.get("reason"));
    const db = await getDb();
    const [m] = await db.select().from(memberships).where(eq(memberships.id, membershipId)).limit(1);
    if (!m || m.status !== "active") throw new UserError("Only an active membership can be cancelled.");
    await cancelMemberships(db, [membershipId], `Cancelled: ${reason}`);
    await audit(db, { userId: user.id, userName: user.name, action: "membership.cancel", entity: "membership", entityId: membershipId });
    revalidatePath(`/members/${m.memberId}`);
    return { ok: true, message: "Membership cancelled. Refund any money from the invoice if needed." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function assignTrainerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("members.edit");
    const memberId = uuid.parse(fd.get("memberId"));
    const trainerId = z.union([z.literal(""), uuid]).parse(fd.get("trainerId") ?? "");
    const db = await getDb();
    await db.update(members).set({ trainerId: trainerId || null }).where(eq(members.id, memberId));
    await audit(db, { userId: user.id, userName: user.name, action: "member.assign_trainer", entity: "member", entityId: memberId });
    revalidatePath(`/members/${memberId}`);
    return { ok: true, message: "Trainer updated." };
  } catch (e) {
    return toActionError(e);
  }
}
