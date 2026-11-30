"use server";

import { eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { branches, members } from "@/db/schema";
import { toActionError, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { getUser, requirePerm } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { getSetting } from "@/lib/settings";
import { istTime } from "@/lib/time";
import { checkIn, checkOut, parseBiometricCsv, parseScan, verifyKioskToken, type CheckInResult } from "@/server/attendance";

function describe(r: CheckInResult): ActionState {
  if (r.status === "ok") return { ok: true, message: `${r.memberName} checked in at ${istTime(r.at)}.${r.daysLeft != null && r.daysLeft <= 7 ? ` Membership ends in ${r.daysLeft} day(s).` : ""}${r.warning ? ` ${r.warning}` : ""}`, data: r };
  if (r.status === "duplicate") return { ok: true, message: `${r.memberName} already checked in today at ${istTime(r.at)}.`, data: r };
  return { error: `${r.memberName ? r.memberName + ": " : ""}${r.reason} Check-in blocked.`, data: r };
}

async function branchFor(user: { branchId: string | null; role: string }, scoped: string | null) {
  if (user.branchId) return user.branchId;
  if (scoped) return scoped;
  const db = await getDb();
  const [b] = await db.select({ id: branches.id }).from(branches).where(eq(branches.active, true)).limit(1);
  return b?.id ?? null;
}

/** Front desk: check in by member id, code, phone or scanned personal QR. */
export async function deskCheckInAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("attendance.checkin");
    const db = await getDb();
    const override = String(fd.get("override") ?? "").trim().slice(0, 200);
    if (override && !can(user.role, "attendance.override")) throw new UserError("Only a manager can override a blocked check-in.");
    let memberId = String(fd.get("memberId") ?? "");
    const scan = parseScan(String(fd.get("scan") ?? ""));
    if (!/^[0-9a-f-]{36}$/.test(memberId)) {
      if (!scan) throw new UserError("Pick a member or scan their QR code.");
      const digits = scan.replace(/\D/g, "");
      const [m] = await db
        .select({ id: members.id })
        .from(members)
        .where(digits.length === 10 && !/[A-Za-z]/.test(scan) ? eq(members.phone, digits) : eq(members.code, scan.toUpperCase()))
        .limit(1);
      if (!m) throw new UserError(`No member found for "${scan.slice(0, 30)}".`);
      memberId = m.id;
    }
    const rules = await getSetting(db, "rules");
    const branchId = await branchFor(user, await activeBranch(user));
    const r = await checkIn(db, { memberId, branchId, method: String(fd.get("scan") ?? "").startsWith("GMS:") ? "personal_qr" : "desk", byUser: user.id, overrideReason: override, block: rules.blockCheckinWithoutMembership, grace: rules.gracePeriodDays });
    if (r.status === "ok" && override) await audit(db, { userId: user.id, userName: user.name, action: "attendance.override", entity: "member", entityId: memberId });
    revalidatePath("/attendance");
    const out = describe(r);
    return { ...out, data: { ...(out.data as object), memberId } };
  } catch (e) {
    return toActionError(e);
  }
}

/** Member portal: QR at the entrance encodes /m/checkin?b=<branch>&t=<rotating token>. */
export async function qrCheckInAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await getUser();
    if (!user || user.role !== "member" || !user.memberId) throw new UserError("Please sign in to the member portal first.");
    if (!rateLimit(`qr:${user.id}`, 10, 60_000).ok) throw new UserError("Too many attempts. Wait a minute.");
    const b = z.string().uuid().parse(fd.get("b"));
    const t = String(fd.get("t") ?? "");
    if (!verifyKioskToken(b, t)) throw new UserError("This QR code has expired. Scan the code on the entrance screen again.");
    const db = await getDb();
    const rules = await getSetting(db, "rules");
    const r = await checkIn(db, { memberId: user.memberId, branchId: b, method: "qr", byUser: null, block: rules.blockCheckinWithoutMembership, grace: rules.gracePeriodDays });
    revalidatePath("/m");
    return describe(r);
  } catch (e) {
    return toActionError(e);
  }
}

export async function checkOutAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePerm("attendance.checkin");
    const id = z.string().uuid().parse(fd.get("id"));
    const db = await getDb();
    const ok = await checkOut(db, id);
    revalidatePath("/attendance");
    return ok ? { ok: true, message: "Checked out." } : { error: "Already checked out." };
  } catch (e) {
    return toActionError(e);
  }
}

/** Import biometric device logs exported as CSV (MEMBERCODE,YYYY-MM-DD HH:MM). */
export async function importBiometricAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("attendance.import");
    const file = fd.get("file");
    const text = file instanceof File && file.size ? await file.text() : String(fd.get("text") ?? "");
    if (text.length > 500_000) throw new UserError("File too large (max 500 KB).");
    const rows = parseBiometricCsv(text);
    if (!rows.length) throw new UserError('No valid lines found. Expected "MEMBERCODE,YYYY-MM-DD HH:MM".');
    const db = await getDb();
    const codes = [...new Set(rows.map((r) => r.code))];
    const found = await db.select({ id: members.id, code: members.code }).from(members).where(inArray(members.code, codes));
    const byCode = new Map(found.map((m) => [m.code, m.id]));
    const branchId = await branchFor(user, await activeBranch(user));
    let added = 0, dup = 0, unknown = 0;
    for (const r of rows) {
      const id = byCode.get(r.code);
      if (!id) {
        unknown++;
        continue;
      }
      const res = await checkIn(db, { memberId: id, branchId, method: "biometric", byUser: user.id, at: r.at, block: false, grace: 0 });
      if (res.status === "ok") added++;
      else dup++;
    }
    await audit(db, { userId: user.id, userName: user.name, action: "attendance.import", details: { added, dup, unknown } });
    revalidatePath("/attendance");
    return { ok: true, message: `Imported ${added} check-in(s). ${dup} duplicate(s) skipped, ${unknown} unknown code(s).` };
  } catch (e) {
    return toActionError(e);
  }
}
