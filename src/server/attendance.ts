import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gte, isNull, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { checkIns, members, memberships } from "@/db/schema";
import { authSecret } from "@/lib/auth";
import { istDate, istTime, todayIST } from "@/lib/time";
import { memberStatus } from "./memberships";

/** Rotating kiosk QR: a token per branch per 60-second window, valid for the current + 2 previous windows. */
const WINDOW_MS = 60_000;

function sign(branchId: string, window: number) {
  return createHmac("sha256", authSecret()).update(`kiosk:${branchId}:${window}`).digest("base64url").slice(0, 22);
}

export function kioskToken(branchId: string, now = Date.now()) {
  const w = Math.floor(now / WINDOW_MS);
  return { token: sign(branchId, w), expiresInMs: (w + 1) * WINDOW_MS - now };
}

/**
 * Long-lived key for the entrance display link (/display?b=…&k=…) so the screen keeps working
 * without a staff login. It only unlocks the rotating QR for that branch — no member data.
 * Rotating AUTH_SECRET revokes every display link.
 */
export function displayKey(branchId: string) {
  return createHmac("sha256", authSecret()).update(`display:${branchId}`).digest("base64url").slice(0, 32);
}
export function verifyDisplayKey(branchId: string, key: string) {
  const a = Buffer.from(displayKey(branchId));
  const b = Buffer.from(key || "");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyKioskToken(branchId: string, token: string, now = Date.now()): boolean {
  if (!token || token.length !== 22) return false;
  const w = Math.floor(now / WINDOW_MS);
  for (const k of [w, w - 1, w - 2]) {
    const a = Buffer.from(sign(branchId, k));
    const b = Buffer.from(token);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }
  return false;
}

/** Personal QR shown in the member portal (scanned by the desk's USB/phone scanner). */
export function personalQrPayload(code: string) {
  return `GMS:${code}`;
}
export function parseScan(input: string): string {
  const s = input.trim();
  return s.startsWith("GMS:") ? s.slice(4) : s;
}

export type CheckInResult =
  | { status: "ok"; at: Date; memberName: string; daysLeft: number | null; warning?: string }
  | { status: "duplicate"; at: Date; memberName: string }
  | { status: "blocked"; reason: string; memberName: string };

/**
 * One check-in per member per IST day, enforced by a unique index (race-safe).
 * Blocked without a running, unfrozen membership unless an override reason is given.
 */
export async function checkIn(
  db: DB,
  input: { memberId: string; branchId: string | null; method: "qr" | "desk" | "biometric" | "personal_qr"; byUser: string | null; overrideReason?: string; at?: Date; block: boolean; grace: number },
): Promise<CheckInResult> {
  const at = input.at ?? new Date();
  const date = istDate(at);
  const [[m], ms] = await Promise.all([
    db.select({ id: members.id, name: members.name, deletedAt: members.deletedAt }).from(members).where(eq(members.id, input.memberId)).limit(1),
    db.select().from(memberships).where(eq(memberships.memberId, input.memberId)),
  ]);
  if (!m || m.deletedAt) return { status: "blocked", reason: "Member not found.", memberName: "" };
  const st = memberStatus(ms, date);
  let warning: string | undefined;
  const ok = st.state === "active" || st.state === "expiring";
  const inGrace = st.state === "expired" && st.daysLeft != null && -st.daysLeft <= input.grace;
  if (!ok) {
    const reason = st.state === "frozen" ? "Membership is frozen." : st.state === "upcoming" ? `Membership starts on ${st.current?.startDate}.` : st.state === "expired" ? `Membership expired on ${st.endDate}.` : "No membership.";
    if (inGrace) warning = `${reason} (within grace period)`;
    else if (input.overrideReason?.trim()) warning = `Override: ${input.overrideReason.trim()}`;
    else if (input.block) return { status: "blocked", reason, memberName: m.name };
    else warning = reason;
  }
  const inserted = await db
    .insert(checkIns)
    .values({ memberId: m.id, branchId: input.branchId, date, at, method: input.method, byUser: input.byUser, overrideReason: (input.overrideReason ?? "").slice(0, 200) })
    .onConflictDoNothing({ target: [checkIns.memberId, checkIns.date] })
    .returning({ at: checkIns.at });
  if (!inserted.length) {
    const [prev] = await db.select({ at: checkIns.at }).from(checkIns).where(and(eq(checkIns.memberId, m.id), eq(checkIns.date, date))).limit(1);
    return { status: "duplicate", at: prev?.at ?? at, memberName: m.name };
  }
  return { status: "ok", at: inserted[0].at, memberName: m.name, daysLeft: st.daysLeft, warning };
}

export async function checkOut(db: DB, checkInId: string) {
  const r = await db.update(checkIns).set({ outAt: new Date() }).where(and(eq(checkIns.id, checkInId), isNull(checkIns.outAt))).returning({ id: checkIns.id });
  return r.length > 0;
}

/** People on the floor: checked in within the last 3 hours today and not checked out. */
export async function occupancy(db: DB, branchId: string | null) {
  const since = new Date(Date.now() - 3 * 3600_000);
  const where = and(eq(checkIns.date, todayIST()), isNull(checkIns.outAt), gte(checkIns.at, since), branchId ? eq(checkIns.branchId, branchId) : undefined);
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(checkIns).where(where);
  return Number(r?.n ?? 0);
}

/** Biometric/CSV import lines: "MEMBERCODE,YYYY-MM-DD HH:MM" (IST). */
export function parseBiometricCsv(text: string): { code: string; at: Date }[] {
  const out: { code: string; at: Date }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^code/i.test(line)) continue;
    const [code, ts] = line.split(/[,;\t]/).map((s) => s.trim());
    const mt = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(ts ?? "");
    if (!code || !mt) continue;
    const at = new Date(`${mt[1]}T${mt[2]}:${mt[3]}:00+05:30`);
    if (!Number.isNaN(at.getTime())) out.push({ code: code.toUpperCase(), at });
  }
  return out;
}

export const fmtCheckinTime = (d: Date) => istTime(d);
