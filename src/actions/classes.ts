"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { classSessions, classSlots, classTypes } from "@/db/schema";
import { formObject, toActionError, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { getUser, requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getSetting } from "@/lib/settings";
import { bookClass, cancelBooking, invalidateGenerated, markAttendance } from "@/server/classes";

const uuid = z.string().uuid();

/** Staff booking (desk) or member self-booking (portal: memberId comes from the session, never the form). */
export async function bookAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await getUser();
    if (!user) throw new UserError("Please sign in again.");
    const sessionId = uuid.parse(fd.get("sessionId"));
    let memberId: string;
    if (user.role === "member") memberId = user.memberId!;
    else {
      if (!can(user.role, "classes.book")) throw new UserError("You cannot book classes.");
      memberId = z.string({ message: "Choose a member" }).uuid("Choose a member").parse(fd.get("memberId"));
    }
    const db = await getDb();
    const rules = await getSetting(db, "rules");
    const r = await bookClass(db, { sessionId, memberId, requireMembership: true, windowDays: user.role === "member" ? rules.classBookingWindowDays : 30 });
    revalidatePath(`/classes/${sessionId}`);
    revalidatePath("/m/classes");
    return { ok: true, message: r.status === "booked" ? "Booked! See you in class." : `Class is full — added to the waitlist (#${r.position}). You'll get the seat automatically if someone cancels.` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function cancelBookingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await getUser();
    if (!user) throw new UserError("Please sign in again.");
    const sessionId = uuid.parse(fd.get("sessionId"));
    const isMember = user.role === "member";
    if (!isMember && !can(user.role, "classes.book")) throw new UserError("You cannot change bookings.");
    const memberId = isMember ? user.memberId! : uuid.parse(fd.get("memberId"));
    const db = await getDb();
    const rules = await getSetting(db, "rules");
    const r = await cancelBooking(db, { sessionId, memberId, cutoffHours: isMember ? rules.classCancelCutoffHours : null });
    revalidatePath(`/classes/${sessionId}`);
    revalidatePath("/m/classes");
    return { ok: true, message: `Booking cancelled.${r.promoted ? " The first person on the waitlist got the seat." : ""}` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function attendanceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("classes.attendance");
    const sessionId = uuid.parse(fd.get("sessionId"));
    const memberId = uuid.parse(fd.get("memberId"));
    const db = await getDb();
    const [s] = await db.select().from(classSessions).where(eq(classSessions.id, sessionId)).limit(1);
    if (!s) throw new UserError("Class not found.");
    if (user.role === "trainer" && s.trainerId !== user.id) throw new UserError("Only the class trainer can mark attendance.");
    await markAttendance(db, { sessionId, memberId, attended: fd.get("attended") === "1" });
    revalidatePath(`/classes/${sessionId}`);
    return { ok: true };
  } catch (e) {
    return toActionError(e);
  }
}

export async function cancelSessionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("classes.manage");
    const sessionId = uuid.parse(fd.get("sessionId"));
    const db = await getDb();
    await db.update(classSessions).set({ status: "cancelled" }).where(eq(classSessions.id, sessionId));
    await audit(db, { userId: user.id, userName: user.name, action: "class.cancel", entity: "class_session", entityId: sessionId });
    revalidatePath(`/classes/${sessionId}`);
    return { ok: true, message: "Class cancelled. Let booked members know on WhatsApp." };
  } catch (e) {
    return toActionError(e);
  }
}

const TypeSchema = z.object({
  name: z.string().trim().min(2).max(40),
  description: z.string().trim().max(200).default(""),
  durationMin: z.coerce.number().int().min(15).max(180),
  capacity: z.coerce.number().int().min(1).max(200),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#6366f1"),
});

export async function saveClassTypeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("classes.manage");
    const o = formObject(fd);
    const v = TypeSchema.parse(o);
    const db = await getDb();
    if (o.id) await db.update(classTypes).set(v).where(eq(classTypes.id, uuid.parse(o.id)));
    else await db.insert(classTypes).values(v);
    await audit(db, { userId: user.id, userName: user.name, action: "class.type_save", entity: "class_type" });
    revalidatePath("/classes/manage");
    return { ok: true, message: "Class type saved." };
  } catch (e) {
    return toActionError(e);
  }
}

const SlotSchema = z.object({
  classTypeId: uuid,
  weekday: z.coerce.number().int().min(0).max(6),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24h)"),
  trainerId: z.union([z.literal(""), uuid]).default(""),
  capacity: z.coerce.number().int().min(1).max(200),
  branchId: z.union([z.literal(""), uuid]).default(""),
});

export async function addSlotAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("classes.manage");
    const v = SlotSchema.parse(formObject(fd));
    const db = await getDb();
    await db.insert(classSlots).values({ ...v, trainerId: v.trainerId || null, branchId: v.branchId || user.branchId || null });
    await invalidateGenerated(db);
    await audit(db, { userId: user.id, userName: user.name, action: "class.slot_add", entity: "class_slot" });
    revalidatePath("/classes");
    revalidatePath("/classes/manage");
    return { ok: true, message: "Added to the weekly timetable." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function removeSlotAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("classes.manage");
    const id = uuid.parse(fd.get("id"));
    const db = await getDb();
    await db.update(classSlots).set({ active: false }).where(eq(classSlots.id, id));
    await audit(db, { userId: user.id, userName: user.name, action: "class.slot_remove", entity: "class_slot", entityId: id });
    revalidatePath("/classes/manage");
    return { ok: true, message: "Removed from the timetable (already generated classes stay; cancel them individually if needed)." };
  } catch (e) {
    return toActionError(e);
  }
}
