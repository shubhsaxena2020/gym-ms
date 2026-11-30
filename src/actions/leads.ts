"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { branches, leadActivities, leads, members } from "@/db/schema";
import { formObject, toActionError, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { clientIp, requirePerm } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { normalizePhone } from "@/lib/phone";
import { rateLimit } from "@/lib/rate-limit";
import { getSetting } from "@/lib/settings";
import { todayIST } from "@/lib/time";
import { nextMemberCode } from "@/server/members";

const uuid = z.string().uuid();
const SOURCES = ["walk_in", "referral", "instagram", "google", "phone", "website", "justdial", "other"] as const;
const date = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || null)
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a valid date");

const LeadSchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(80),
  phone: z.string().transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) ctx.addIssue({ code: "custom", message: "Enter a valid 10-digit mobile number" });
    return p ?? "";
  }),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email")]).default(""),
  gender: z.enum(["", "male", "female", "other"]).default(""),
  source: z.enum(SOURCES).default("walk_in"),
  interest: z.string().trim().max(80).default(""),
  goal: z.string().trim().max(200).default(""),
  nextFollowUp: date,
  trialDate: date,
  notes: z.string().trim().max(1000).default(""),
});

export async function createLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("leads.edit");
    const v = LeadSchema.parse(formObject(fd));
    const db = await getDb();
    const [dupMember] = await db.select({ id: members.id, name: members.name }).from(members).where(and(eq(members.phone, v.phone), isNull(members.deletedAt))).limit(1);
    const [row] = await db
      .insert(leads)
      .values({ ...v, status: v.trialDate ? "trial" : "new", nextFollowUp: v.nextFollowUp ?? todayIST(), assignedTo: user.id, branchId: user.branchId ?? (await activeBranch(user)) })
      .returning({ id: leads.id });
    await audit(db, { userId: user.id, userName: user.name, action: "lead.create", entity: "lead", entityId: row.id });
    revalidatePath("/leads");
    return { ok: true, message: dupMember ? `Lead added. Note: ${dupMember.name} is already a member with this number.` : "Lead added." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function updateLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("leads.edit");
    const o = formObject(fd);
    const id = uuid.parse(o.id);
    const status = z.enum(["new", "contacted", "trial", "negotiation", "won", "lost"]).parse(o.status);
    const lostReason = z.string().trim().max(200).parse(o.lostReason ?? "");
    if (status === "lost" && !lostReason) return { error: "Choose why the lead was lost.", fieldErrors: { lostReason: "Required when lost" } };
    const nextFollowUp = date.parse(o.nextFollowUp);
    const trialDate = date.parse(o.trialDate);
    const assignedTo = z.union([z.literal(""), uuid]).parse(o.assignedTo ?? "");
    const db = await getDb();
    const [before] = await db.select().from(leads).where(eq(leads.id, id)).limit(1);
    if (!before) throw new UserError("Lead not found.");
    if (status === "won" && !before.memberId) throw new UserError('Use "Convert to member" to mark a lead as won.');
    await db
      .update(leads)
      .set({ status, lostReason: status === "lost" ? lostReason : "", nextFollowUp: status === "won" || status === "lost" ? null : nextFollowUp, trialDate, assignedTo: assignedTo || null, updatedAt: new Date() })
      .where(eq(leads.id, id));
    if (before.status !== status) await db.insert(leadActivities).values({ leadId: id, type: "status", note: `${before.status} → ${status}${status === "lost" ? ` (${lostReason})` : ""}`, byUser: user.id });
    revalidatePath(`/leads/${id}`);
    revalidatePath("/leads");
    return { ok: true, message: "Lead updated." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function addLeadActivityAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("leads.edit");
    const o = formObject(fd);
    const id = uuid.parse(o.leadId);
    const type = z.enum(["call", "whatsapp", "visit", "note"]).parse(o.type);
    const note = z.string().trim().min(2, "Write a short note").max(500).parse(o.note);
    const nextFollowUp = date.parse(o.nextFollowUp);
    const db = await getDb();
    const [l] = await db.select().from(leads).where(eq(leads.id, id)).limit(1);
    if (!l) throw new UserError("Lead not found.");
    await db.insert(leadActivities).values({ leadId: id, type, note, byUser: user.id });
    await db
      .update(leads)
      .set({ status: l.status === "new" ? "contacted" : l.status, nextFollowUp: nextFollowUp ?? l.nextFollowUp, updatedAt: new Date() })
      .where(eq(leads.id, id));
    revalidatePath(`/leads/${id}`);
    return { ok: true, message: "Follow-up logged." };
  } catch (e) {
    return toActionError(e);
  }
}

/** Creates the member from the lead (or links an existing member with the same phone), marks it won. */
export async function convertLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let memberId = "";
  try {
    const user = await requirePerm("members.edit");
    const id = uuid.parse(fd.get("id"));
    const db = await getDb();
    const [l] = await db.select().from(leads).where(eq(leads.id, id)).limit(1);
    if (!l) throw new UserError("Lead not found.");
    if (l.memberId) {
      memberId = l.memberId;
    } else {
      const [existing] = await db.select({ id: members.id }).from(members).where(and(eq(members.phone, l.phone), isNull(members.deletedAt))).limit(1);
      if (existing) memberId = existing.id;
      else {
        const gym = await getSetting(db, "gym");
        const code = await nextMemberCode(db, gym.codePrefix);
        const goal = /lose|fat|weight/i.test(l.goal) ? "fat_loss" : /muscle|gain|bulk/i.test(l.goal) ? "muscle_gain" : "general_fitness";
        const [m] = await db
          .insert(members)
          .values({ code, name: l.name, phone: l.phone, email: l.email, gender: l.gender, source: SOURCES.includes(l.source as (typeof SOURCES)[number]) ? l.source : "other", goal, branchId: l.branchId, notes: l.goal ? `Goal at enquiry: ${l.goal}` : "", joinedOn: todayIST() })
          .returning({ id: members.id });
        memberId = m.id;
      }
      await db.update(leads).set({ status: "won", memberId, nextFollowUp: null, updatedAt: new Date() }).where(eq(leads.id, id));
      await db.insert(leadActivities).values({ leadId: id, type: "status", note: `${l.status} → won (converted to member)`, byUser: user.id });
    }
    await audit(db, { userId: user.id, userName: user.name, action: "lead.convert", entity: "lead", entityId: id, details: { memberId } });
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/billing/new?member=${memberId}`);
}

const PublicSchema = z.object({
  name: z.string().trim().min(2, "Please enter your name").max(80),
  phone: LeadSchema.shape.phone,
  goal: z.string().trim().max(200).default(""),
  interest: z.string().trim().max(80).default(""),
  preferredTime: z.enum(["", "morning", "afternoon", "evening"]).default(""),
  website: z.string().max(0, "Spam detected").default(""), // honeypot
  t: z.coerce.number().default(0), // time trap
});

/** Public enquiry form (embeddable on the gym website). Rate-limited, honeypot + time trap. */
export async function publicEnquiryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ip = await clientIp();
    if (!rateLimit(`enquiry:${ip}`, 5, 60 * 60_000).ok) throw new UserError("Too many enquiries from this network. Please call the gym instead.");
    const v = PublicSchema.parse(formObject(fd));
    if (v.t && Date.now() - v.t < 2500) return { ok: true, message: "Thanks! We'll call you soon." }; // bots: silently drop
    const db = await getDb();
    const [b] = await db.select({ id: branches.id }).from(branches).where(eq(branches.active, true)).limit(1);
    const [recent] = await db.select({ id: leads.id }).from(leads).where(and(eq(leads.phone, v.phone), eq(leads.status, "new"))).limit(1);
    if (!recent) {
      await db.insert(leads).values({ name: v.name, phone: v.phone, goal: v.goal, interest: v.interest, source: "website", notes: v.preferredTime ? `Prefers ${v.preferredTime} calls/visits` : "", nextFollowUp: todayIST(), branchId: b?.id ?? null });
    }
    return { ok: true, message: "Thanks! Our team will call you within one working day." };
  } catch (e) {
    return toActionError(e);
  }
}
