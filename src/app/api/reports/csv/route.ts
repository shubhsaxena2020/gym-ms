import { and, asc, between, eq, sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { expenses, members, payments, ptSessions, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { getUser } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { churnList, reportData } from "@/server/stats";
import { listMembers } from "@/server/members";

export const dynamic = "force-dynamic";

/** CSV cells: quoted, and formula-injection safe (leading = + - @ are prefixed with '). */
function cell(v: unknown) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
const rupees = (p: number) => (p / 100).toFixed(2);

export async function GET(req: NextRequest) {
  const u = await getUser();
  if (!u || !can(u.role, "reports.view")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const kind = sp.get("kind") ?? "";
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.get("from") ?? "") ? sp.get("from")! : "2000-01-01";
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.get("to") ?? "") ? sp.get("to")! : "2999-12-31";
  const db = await getDb();
  const branchId = await activeBranch(u);
  let rows: unknown[][] = [];
  if (kind === "payments") {
    const r = await db
      .select({ p: payments, name: members.name, code: members.code })
      .from(payments)
      .innerJoin(members, eq(members.id, payments.memberId))
      .where(and(between(payments.date, from, to), branchId ? eq(payments.branchId, branchId) : undefined))
      .orderBy(asc(payments.date));
    rows = [["Date", "Receipt", "Member code", "Member", "Kind", "Mode", "Reference", "Amount (INR)"], ...r.map((x) => [x.p.date, x.p.receiptNo, x.code, x.name, x.p.kind, x.p.mode, x.p.reference, (x.p.kind === "refund" ? "-" : "") + rupees(x.p.amount)])];
  } else if (kind === "gst") {
    const r = await reportData(db, branchId, from, to);
    rows = [["Month", "Invoices", "Taxable (INR)", "CGST (INR)", "SGST (INR)", "Total (INR)"], ...r.gst.map((g) => [g.month, g.count, rupees(g.taxable), rupees(g.cgst), rupees(g.sgst), rupees(g.total)])];
  } else if (kind === "expenses") {
    const r = await db.select().from(expenses).where(and(between(expenses.date, from, to), branchId ? eq(expenses.branchId, branchId) : undefined)).orderBy(asc(expenses.date));
    rows = [["Date", "Category", "Vendor", "Mode", "Note", "Amount (INR)"], ...r.map((e) => [e.date, e.category, e.vendor, e.mode, e.note, rupees(e.amount)])];
  } else if (kind === "commissions") {
    const r = await db
      .select({ trainer: users.name, date: sql<string>`(${ptSessions.completedAt} at time zone 'Asia/Kolkata')::date::text`, member: members.name, commission: ptSessions.commission })
      .from(ptSessions)
      .innerJoin(users, eq(users.id, ptSessions.trainerId))
      .innerJoin(members, eq(members.id, ptSessions.memberId))
      .where(and(eq(ptSessions.status, "completed"), sql`(${ptSessions.completedAt} at time zone 'Asia/Kolkata')::date between ${from} and ${to}`))
      .orderBy(asc(users.name), asc(ptSessions.completedAt));
    rows = [["Trainer", "Date", "Member", "Commission (INR)"], ...r.map((x) => [x.trainer, x.date, x.member, rupees(x.commission)])];
  } else if (kind === "members") {
    const all: Awaited<ReturnType<typeof listMembers>>["rows"] = [];
    for (let page = 1; page < 200; page++) {
      const r = await listMembers(db, { branchId, page, pageSize: 500 });
      all.push(...r.rows);
      if (r.rows.length < 500) break;
    }
    rows = [["Member code", "Name", "Mobile", "Status", "Plan", "Ends", "Last visit", "Trainer", "Due (INR)"], ...all.map((m) => [m.code, m.name, m.phone, m.state, m.planName ?? "", m.endDate ?? "", m.lastVisit ?? "", m.trainerName ?? "", rupees(m.due)])];
  } else if (kind === "churn") {
    const r = await churnList(db, branchId);
    rows = [["Member code", "Member", "Risk score", "Level", "Reasons", "Suggested action", "Last visit", "Membership end"], ...r.map((c) => [c.code, c.name, c.risk.score, c.risk.level, c.risk.reasons.join("; "), c.risk.action, c.lastVisit ?? "", c.endDate ?? ""])];
  } else return NextResponse.json({ error: "unknown report" }, { status: 400 });
  await audit(db, { userId: u.id, userName: u.name, action: "report.export", details: { kind, rows: rows.length - 1 } });
  const body = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
  return new NextResponse(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${kind}-${from}-to-${to}.csv"`, "Cache-Control": "no-store" } });
}
