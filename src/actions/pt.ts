"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { toActionError, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { requirePerm } from "@/lib/auth";
import { cancelPtSession, completePtSession, schedulePtSession } from "@/server/pt";

const uuid = z.string().uuid();

export async function schedulePtAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("pt.sessions");
    const membershipId = uuid.parse(fd.get("membershipId"));
    const when = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick date and time").parse(fd.get("at"));
    const at = new Date(`${when}:00+05:30`);
    if (at.getTime() < Date.now() - 3600_000) throw new UserError("Pick a time in the future.");
    const db = await getDb();
    await schedulePtSession(db, { membershipId, at, actor: user });
    revalidatePath("/pt");
    return { ok: true, message: "Session scheduled." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function completePtAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("pt.sessions");
    const sessionId = fd.get("sessionId") ? uuid.parse(fd.get("sessionId")) : undefined;
    const membershipId = fd.get("membershipId") ? uuid.parse(fd.get("membershipId")) : undefined;
    const status = z.enum(["completed", "no_show"]).parse(fd.get("status") ?? "completed");
    const notes = z.string().trim().max(500).parse(fd.get("notes") ?? "");
    const db = await getDb();
    const s = await completePtSession(db, { sessionId, membershipId, notes, actor: user, status });
    await audit(db, { userId: user.id, userName: user.name, action: `pt.${status}`, entity: "pt_session", entityId: s.id, details: { commission: s.commission } });
    revalidatePath("/pt");
    return { ok: true, message: status === "completed" ? "Session completed." : "Marked as no-show." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function cancelPtAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("pt.sessions");
    const sessionId = uuid.parse(fd.get("sessionId"));
    const db = await getDb();
    await cancelPtSession(db, { sessionId, actor: user });
    revalidatePath("/pt");
    return { ok: true, message: "Session cancelled." };
  } catch (e) {
    return toActionError(e);
  }
}
