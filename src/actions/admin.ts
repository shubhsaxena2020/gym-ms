"use server";

import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { branches, expenses, plans, PLAN_CATEGORIES, users } from "@/db/schema";
import { formObject, toActionError, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { invalidateSessionCache, requirePerm } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { parseRupees } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { DEFAULT_SETTINGS, getSetting, saveSetting, SETTINGS_SCHEMAS } from "@/lib/settings";
import { todayIST } from "@/lib/time";

const uuid = z.string().uuid();
const money = (label: string) =>
  z.string().transform((v, ctx) => {
    const p = parseRupees(v);
    if (p == null) ctx.addIssue({ code: "custom", message: `Enter a valid ${label}` });
    return p ?? 0;
  });

// ---------- expenses ----------
export async function addExpenseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("expenses.add");
    const o = formObject(fd);
    const db = await getDb();
    const cats = await getSetting(db, "expenseCategories");
    const v = z
      .object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => d <= todayIST(), "Date cannot be in the future"),
        category: z.string().refine((c) => cats.includes(c), "Pick a category"),
        amount: money("amount").refine((a) => a > 0, "Amount must be more than zero"),
        mode: z.enum(["cash", "upi", "card", "bank", "cheque"]),
        vendor: z.string().trim().max(80).default(""),
        note: z.string().trim().max(300).default(""),
      })
      .parse(o);
    await db.insert(expenses).values({ ...v, branchId: user.branchId ?? (await activeBranch(user)), createdBy: user.id });
    await audit(db, { userId: user.id, userName: user.name, action: "expense.create", entity: "expense", details: { amount: v.amount, category: v.category } });
    revalidatePath("/expenses");
    return { ok: true, message: "Expense recorded." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function deleteExpenseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("expenses.view");
    const id = uuid.parse(fd.get("id"));
    const db = await getDb();
    await db.delete(expenses).where(eq(expenses.id, id));
    await audit(db, { userId: user.id, userName: user.name, action: "expense.delete", entity: "expense", entityId: id });
    revalidatePath("/expenses");
    return { ok: true, message: "Expense deleted." };
  } catch (e) {
    return toActionError(e);
  }
}

// ---------- staff ----------
const STAFF_ROLES = ["owner", "manager", "front_desk", "trainer"] as const;

export async function saveStaffAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("staff.manage");
    const o = formObject(fd);
    const v = z
      .object({
        id: z.union([z.literal(""), uuid]).default(""),
        name: z.string().trim().min(2).max(80),
        email: z.string().trim().toLowerCase().email("Enter a valid email"),
        phone: z.string().transform((p, ctx) => {
          const n = normalizePhone(p);
          if (!n) ctx.addIssue({ code: "custom", message: "Enter a valid mobile" });
          return n ?? "";
        }),
        role: z.enum(STAFF_ROLES),
        branchId: z.union([z.literal(""), uuid]).default(""),
        commissionPct: z.coerce.number().int().min(0).max(100).default(0),
        specialties: z.string().trim().max(120).default(""),
      })
      .parse(o);
    if (user.role !== "owner" && v.role === "owner") throw new UserError("Only the owner can create or edit owner accounts.");
    const db = await getDb();
    const clash = await db
      .select({ id: users.id })
      .from(users)
      .where(and(sql`(lower(${users.email}) = ${v.email} or ${users.phone} = ${v.phone})`, v.id ? ne(users.id, v.id) : undefined))
      .limit(1);
    if (clash.length) throw new UserError("Another login already uses this email or mobile number.");
    const values = { name: v.name, email: v.email, phone: v.phone, role: v.role, branchId: v.branchId || null, commissionPct: v.commissionPct, specialties: v.specialties };
    let pin: string | null = null;
    if (v.id) {
      const [target] = await db.select().from(users).where(eq(users.id, v.id)).limit(1);
      if (!target || target.role === "member") throw new UserError("Staff member not found.");
      if (target.role === "owner" && user.role !== "owner") throw new UserError("Only the owner can edit owner accounts.");
      if (target.id === user.id && v.role !== target.role) throw new UserError("You cannot change your own role.");
      await db.update(users).set({ ...values, sessionVersion: target.role !== v.role ? target.sessionVersion + 1 : target.sessionVersion }).where(eq(users.id, v.id));
      invalidateSessionCache({ userId: v.id });
    } else {
      pin = `Gym@${randomInt(100000, 999999)}`;
      await db.insert(users).values({ ...values, passwordHash: await bcrypt.hash(pin, 10) });
    }
    await audit(db, { userId: user.id, userName: user.name, action: v.id ? "staff.update" : "staff.create", entity: "user", entityId: v.id, details: { role: v.role } });
    revalidatePath("/staff");
    return { ok: true, message: pin ? `Staff login created. Temporary password: ${pin} — share it privately; they should change it after signing in.` : "Staff updated." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function staffStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("staff.manage");
    const id = uuid.parse(fd.get("id"));
    const op = z.enum(["deactivate", "activate", "reset"]).parse(fd.get("op"));
    const db = await getDb();
    const [t] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!t || t.role === "member") throw new UserError("Staff member not found.");
    if (t.id === user.id) throw new UserError("You cannot change your own account here.");
    if (t.role === "owner" && user.role !== "owner") throw new UserError("Only the owner can change owner accounts.");
    let message = "";
    if (op === "reset") {
      const pw = `Gym@${randomInt(100000, 999999)}`;
      await db.update(users).set({ passwordHash: await bcrypt.hash(pw, 10), sessionVersion: t.sessionVersion + 1, failedLogins: 0, lockedUntil: null }).where(eq(users.id, id));
      message = `Password reset. Temporary password: ${pw}`;
    } else {
      await db.update(users).set({ active: op === "activate", sessionVersion: t.sessionVersion + 1 }).where(eq(users.id, id));
      message = op === "activate" ? "Account activated." : "Account deactivated and signed out everywhere.";
    }
    invalidateSessionCache({ userId: id });
    await audit(db, { userId: user.id, userName: user.name, action: `staff.${op}`, entity: "user", entityId: id });
    revalidatePath("/staff");
    return { ok: true, message };
  } catch (e) {
    return toActionError(e);
  }
}

// ---------- settings ----------
export async function saveSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("settings.manage");
    const key = z.enum(["gym", "billing", "rules", "whatsapp", "ai", "expenseCategories"]).parse(fd.get("_key"));
    const o = formObject(fd);
    const db = await getDb();
    const current = await getSetting(db, key);
    let value: unknown;
    if (key === "expenseCategories") value = String(o.list ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    else {
      const def = DEFAULT_SETTINGS[key] as Record<string, unknown>;
      const next: Record<string, unknown> = { ...(current as Record<string, unknown>) };
      for (const [k, d] of Object.entries(def)) {
        if (typeof d === "boolean") next[k] = o[k] === "on" || o[k] === "1";
        else if (!(k in o)) continue;
        else if (typeof d === "number") {
          const isMoney = ["freezeFee", "transferFee"].includes(k);
          const n = isMoney ? parseRupees(o[k]) : k.endsWith("Bp") ? Math.round(Number(o[k]) * 100) : Number(o[k]);
          if (n == null || !Number.isFinite(n)) return { error: `Enter a valid number for ${k}.`, fieldErrors: { [k]: "Invalid number" } };
          next[k] = n;
        } else next[k] = String(o[k]).trim();
      }
      value = next;
    }
    const parsed = SETTINGS_SCHEMAS[key].safeParse(value);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const i of parsed.error.issues) fieldErrors[String(i.path[0] ?? "_")] = i.message;
      return { error: "Please fix the highlighted fields.", fieldErrors };
    }
    await saveSetting(db, key, parsed.data as never);
    await audit(db, { userId: user.id, userName: user.name, action: "settings.update", entity: "settings", entityId: key });
    revalidatePath("/", "layout");
    return { ok: true, message: "Settings saved." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function savePlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("settings.plans");
    const o = formObject(fd);
    const v = z
      .object({
        id: z.union([z.literal(""), uuid]).default(""),
        name: z.string().trim().min(2).max(60),
        category: z.enum(PLAN_CATEGORIES),
        months: z.coerce.number().int().min(0).max(60),
        days: z.coerce.number().int().min(0).max(730),
        bonusMonths: z.coerce.number().int().min(0).max(24),
        bonusDays: z.coerce.number().int().min(0).max(365),
        price: money("price"),
        registrationFee: money("registration fee"),
        taxRate: z.coerce.number().min(0).max(28),
        sac: z.string().trim().max(8).default("999723"),
        sessions: z.coerce.number().int().min(0).max(500),
        freezeDays: z.coerce.number().int().min(0).max(365),
        freezeCount: z.coerce.number().int().min(0).max(12),
        description: z.string().trim().max(200).default(""),
        sort: z.coerce.number().int().min(0).max(999).default(0),
      })
      .refine((p) => p.months + p.days > 0, { path: ["months"], message: "Set a duration (months and/or days)" })
      .refine((p) => p.category !== "pt" || p.sessions > 0, { path: ["sessions"], message: "PT packages need a session count" })
      .parse(o);
    const values = { name: v.name, category: v.category, months: v.months, days: v.days, bonusMonths: v.bonusMonths, bonusDays: v.bonusDays, price: v.price, registrationFee: v.registrationFee, taxRateBp: Math.round(v.taxRate * 100), sac: v.sac, sessions: v.sessions, freezeDays: v.freezeDays, freezeCount: v.freezeCount, transferable: o.transferable === "on", active: o.active !== undefined ? o.active === "on" : true, description: v.description, sort: v.sort };
    const db = await getDb();
    if (v.id) await db.update(plans).set(values).where(eq(plans.id, v.id));
    else await db.insert(plans).values(values);
    await audit(db, { userId: user.id, userName: user.name, action: v.id ? "plan.update" : "plan.create", entity: "plan", entityId: v.id, details: { price: v.price } });
    revalidatePath("/settings");
    return { ok: true, message: "Plan saved. Existing memberships keep the terms they were sold with." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function saveBranchAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("settings.manage");
    const o = formObject(fd);
    const v = z
      .object({
        id: z.union([z.literal(""), uuid]).default(""),
        name: z.string().trim().min(2).max(60),
        code: z.string().trim().toUpperCase().max(6).default(""),
        address: z.string().trim().max(200).default(""),
        phone: z.string().trim().max(15).default(""),
        gstin: z.string().trim().toUpperCase().refine((g) => !g || /^[0-9]{2}[A-Z0-9]{13}$/.test(g), "GSTIN is 15 characters").default(""),
        capacity: z.coerce.number().int().min(1).max(2000),
        openHours: z.string().trim().max(120).default(""),
      })
      .parse(o);
    const db = await getDb();
    const values = { ...v, active: o.active !== undefined ? o.active === "on" : true };
    delete (values as { id?: string }).id;
    if (v.id) await db.update(branches).set(values).where(eq(branches.id, v.id));
    else await db.insert(branches).values(values);
    await audit(db, { userId: user.id, userName: user.name, action: "branch.save", entity: "branch", entityId: v.id });
    revalidatePath("/settings");
    return { ok: true, message: "Branch saved." };
  } catch (e) {
    return toActionError(e);
  }
}
