import { sql, type SQL } from "drizzle-orm";
import { rowsOf, type DB } from "@/db";
import { addDays, daysBetween, todayIST } from "@/lib/time";
import { churnRisk, type Risk } from "./scoring";

/** Aggregates for dashboards, reports and the AI assistant. Branch null = all branches. */

const b = (col: string, branchId: string | null) => (branchId ? sql.raw(`and ${col} = '${branchId.replace(/[^0-9a-f-]/g, "")}'`) : sql``);

async function q<T>(db: DB, query: SQL): Promise<T[]> {
  return rowsOf<T>(await db.execute(query));
}
const n = (v: unknown) => Number(v ?? 0);

export async function dashboardStats(db: DB, branchId: string | null, today = todayIST()) {
  const monthStart = today.slice(0, 8) + "01";
  const from30 = addDays(today, -29);
  const soon = addDays(today, 7);
  const md = today.slice(5);
  const [k, revenue, visits, renewals, birthdays] = await Promise.all([
    q<Record<string, unknown>>(
      db,
      sql`select
        (select count(*) from check_ins where date = ${today} ${b("branch_id", branchId)}) as checkins_today,
        (select count(*) from check_ins where date = ${today} and out_at is null and at > now() - interval '3 hours' ${b("branch_id", branchId)}) as on_floor,
        (select coalesce(sum(case when kind='refund' then -amount else amount end),0) from payments where date = ${today} ${b("branch_id", branchId)}) as collected_today,
        (select coalesce(sum(case when kind='refund' then -amount else amount end),0) from payments where date >= ${monthStart} ${b("branch_id", branchId)}) as collected_month,
        (select coalesce(sum(total - paid),0) from invoices where status in ('unpaid','partial') ${b("branch_id", branchId)}) as dues,
        (select count(*) from invoices where status in ('unpaid','partial') ${b("branch_id", branchId)}) as dues_count,
        (select count(distinct ms.member_id) from memberships ms join members m on m.id = ms.member_id where m.deleted_at is null and ms.category='membership' and ms.status='active' and ms.start_date <= ${today} and ms.end_date >= ${today} ${b("m.branch_id", branchId)}) as active_members,
        (select count(*) from members where deleted_at is null and joined_on >= ${monthStart} ${b("branch_id", branchId)}) as new_members_month,
        (select count(*) from leads where created_at >= now() - interval '7 days' ${b("branch_id", branchId)}) as new_leads,
        (select count(*) from leads where status not in ('won','lost') and next_follow_up <= ${today} ${b("branch_id", branchId)}) as followups_due,
        (select coalesce(sum(capacity),0) from branches where active ${b("id", branchId)}) as capacity`,
    ),
    q<{ date: string; total: unknown }>(
      db,
      sql`select date::text as date, coalesce(sum(case when kind='refund' then -amount else amount end),0) as total from payments where date >= ${from30} ${b("branch_id", branchId)} group by date order by date`,
    ),
    q<{ date: string; total: unknown }>(db, sql`select date::text as date, count(*) as total from check_ins where date >= ${from30} ${b("branch_id", branchId)} group by date order by date`),
    renewalsDue(db, branchId, today, soon),
    q<{ id: string; name: string; phone: string }>(
      db,
      sql`select id, name, phone from members where deleted_at is null and dob is not null and to_char(dob, 'MM-DD') = ${md} ${b("branch_id", branchId)} order by name limit 20`,
    ),
  ]);
  const r = k[0] ?? {};
  const fill = (rows: { date: string; total: unknown }[]) => {
    const map = new Map(rows.map((x) => [x.date, n(x.total)]));
    return Array.from({ length: 30 }, (_, i) => {
      const d = addDays(from30, i);
      return { date: d, value: map.get(d) ?? 0 };
    });
  };
  return {
    checkinsToday: n(r.checkins_today),
    onFloor: n(r.on_floor),
    capacity: n(r.capacity),
    collectedToday: n(r.collected_today),
    collectedMonth: n(r.collected_month),
    dues: n(r.dues),
    duesCount: n(r.dues_count),
    activeMembers: n(r.active_members),
    newMembersMonth: n(r.new_members_month),
    newLeads: n(r.new_leads),
    followUpsDue: n(r.followups_due),
    revenue30: fill(revenue),
    visits30: fill(visits),
    renewals,
    birthdays,
  };
}

export type RenewalRow = { memberId: string; name: string; phone: string; code: string; planName: string; endDate: string; daysLeft: number };

/** Access memberships ending in [from, to] with no later membership booked. */
export async function renewalsDue(db: DB, branchId: string | null, from: string, to: string, today = todayIST()): Promise<RenewalRow[]> {
  const rows = await q<{ member_id: string; name: string; phone: string; code: string; plan_name: string; end_date: string }>(
    db,
    sql`select m.id as member_id, m.name, m.phone, m.code, ms.plan_name, ms.end_date::text as end_date
        from memberships ms join members m on m.id = ms.member_id
        where m.deleted_at is null and ms.category = 'membership' and ms.status = 'active'
          and ms.end_date between ${from} and ${to} ${b("m.branch_id", branchId)}
          and not exists (select 1 from memberships n where n.member_id = ms.member_id and n.category='membership' and n.status='active' and n.end_date > ms.end_date)
        order by ms.end_date, m.name limit 200`,
  );
  return rows.map((x) => ({ memberId: x.member_id, name: x.name, phone: x.phone, code: x.code, planName: x.plan_name, endDate: x.end_date, daysLeft: daysBetween(today, x.end_date) }));
}

export type ChurnRow = { memberId: string; name: string; code: string; phone: string; trainerId: string | null; risk: Risk; lastVisit: string | null; endDate: string | null };

/** Churn risk for every member with a membership that is running or ended in the last 30 days. */
export async function churnList(db: DB, branchId: string | null, today = todayIST()): Promise<ChurnRow[]> {
  const from42 = addDays(today, -42);
  const from14 = addDays(today, -13);
  const lapsed = addDays(today, -30);
  const [base, visits, dues, pt] = await Promise.all([
    q<{ id: string; name: string; code: string; phone: string; trainer_id: string | null; joined_on: string; cur_end: string | null; future: unknown; prev: unknown; frozen: boolean; last_visit: string | null }>(
      db,
      sql`select m.id, m.name, m.code, m.phone, m.trainer_id, m.joined_on::text as joined_on,
            (select max(end_date)::text from memberships x where x.member_id = m.id and x.category='membership' and x.status='active' and x.start_date <= ${today}) as cur_end,
            (select count(*) from memberships x where x.member_id = m.id and x.category='membership' and x.status='active' and x.start_date > ${today}) as future,
            (select count(*) from memberships x where x.member_id = m.id and x.category='membership' and x.status in ('active','upgraded')) as prev,
            exists(select 1 from memberships x where x.member_id = m.id and x.status='active' and x.frozen_from <= ${today} and x.frozen_until >= ${today}) as frozen,
            (select max(date)::text from check_ins c where c.member_id = m.id) as last_visit
          from members m
          where m.deleted_at is null ${b("m.branch_id", branchId)}
            and exists (select 1 from memberships x where x.member_id = m.id and x.category='membership' and x.status='active' and x.end_date >= ${lapsed} and x.start_date <= ${today})`,
    ),
    q<{ member_id: string; recent: unknown; prev: unknown }>(
      db,
      sql`select member_id, count(*) filter (where date >= ${from14}) as recent, count(*) filter (where date < ${from14}) as prev
          from check_ins where date >= ${from42} group by member_id`,
    ),
    q<{ member_id: string; due: unknown }>(db, sql`select member_id, sum(total - paid) as due from invoices where status in ('unpaid','partial') group by member_id`),
    q<{ member_id: string; left: unknown; last: string | null }>(
      db,
      sql`select ms.member_id, sum(ms.sessions_total - ms.sessions_used) as left,
            (select max(completed_at)::date::text from pt_sessions p where p.member_id = ms.member_id and p.status='completed') as last
          from memberships ms where ms.category='pt' and ms.status='active' and ms.end_date >= ${today} group by ms.member_id`,
    ),
  ]);
  const vm = new Map(visits.map((v) => [v.member_id, v]));
  const dm = new Map(dues.map((d) => [d.member_id, n(d.due)]));
  const pm = new Map(pt.map((p) => [p.member_id, p]));
  return base
    .map((m) => {
      const v = vm.get(m.id);
      const p = pm.get(m.id);
      const risk = churnRisk({
        daysSinceLastVisit: m.last_visit ? daysBetween(m.last_visit, today) : null,
        visitsLast14: n(v?.recent),
        visitsPrev28: n(v?.prev),
        daysToExpiry: m.cur_end ? daysBetween(today, m.cur_end) : null,
        hasRenewal: n(m.future) > 0,
        frozen: Boolean(m.frozen),
        duesPaise: dm.get(m.id) ?? 0,
        tenureDays: daysBetween(m.joined_on, today),
        previousMemberships: Math.max(0, n(m.prev) - 1),
        ptSessionsLeft: n(p?.left),
        ptIdleDays: p ? (p.last ? daysBetween(p.last, today) : 30) : null,
      });
      return { memberId: m.id, name: m.name, code: m.code, phone: m.phone, trainerId: m.trainer_id, risk, lastVisit: m.last_visit, endDate: m.cur_end };
    })
    .sort((a, b2) => b2.risk.score - a.risk.score);
}

/** Check-ins by IST weekday (0=Sun) x hour over the last N weeks. */
export async function attendanceHeatmap(db: DB, branchId: string | null, weeks = 8, today = todayIST()) {
  const from = addDays(today, -weeks * 7 + 1);
  const rows = await q<{ dow: unknown; hour: unknown; c: unknown }>(
    db,
    sql`select extract(dow from date)::int as dow, extract(hour from (at at time zone 'Asia/Kolkata'))::int as hour, count(*) as c
        from check_ins where date >= ${from} ${b("branch_id", branchId)} group by 1, 2`,
  );
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const r of rows) grid[n(r.dow)][n(r.hour)] = n(r.c) / weeks;
  return grid;
}

export async function reportData(db: DB, branchId: string | null, from: string, to: string) {
  const [byMonth, byMode, byKind, gst, expenses, funnel, sources, commissions, plansSold] = await Promise.all([
    q<{ month: string; collected: unknown; refunds: unknown }>(
      db,
      sql`select to_char(date, 'YYYY-MM') as month, sum(case when kind='payment' then amount else 0 end) as collected, sum(case when kind='refund' then amount else 0 end) as refunds
          from payments where date between ${from} and ${to} ${b("branch_id", branchId)} group by 1 order by 1`,
    ),
    q<{ mode: string; total: unknown }>(db, sql`select mode, sum(case when kind='refund' then -amount else amount end) as total from payments where date between ${from} and ${to} ${b("branch_id", branchId)} group by 1 order by 2 desc`),
    q<{ kind: string; total: unknown; count: unknown }>(
      db,
      sql`select it.kind, sum(it.total) as total, count(*) as count from invoice_items it join invoices i on i.id = it.invoice_id
          where i.status <> 'cancelled' and i.date between ${from} and ${to} ${b("i.branch_id", branchId)} group by 1 order by 2 desc`,
    ),
    q<{ month: string; taxable: unknown; cgst: unknown; sgst: unknown; total: unknown; count: unknown }>(
      db,
      sql`select to_char(date, 'YYYY-MM') as month, sum(taxable) as taxable, sum(cgst) as cgst, sum(sgst) as sgst, sum(total) as total, count(*) as count
          from invoices where status <> 'cancelled' and date between ${from} and ${to} ${b("branch_id", branchId)} group by 1 order by 1`,
    ),
    q<{ category: string; total: unknown }>(db, sql`select category, sum(amount) as total from expenses where date between ${from} and ${to} ${b("branch_id", branchId)} group by 1 order by 2 desc`),
    q<{ status: string; c: unknown }>(db, sql`select status, count(*) as c from leads where created_at::date between ${from} and ${to} ${b("branch_id", branchId)} group by 1`),
    q<{ source: string; c: unknown; won: unknown }>(
      db,
      sql`select source, count(*) as c, count(*) filter (where status='won') as won from leads where created_at::date between ${from} and ${to} ${b("branch_id", branchId)} group by 1 order by 2 desc`,
    ),
    q<{ trainer_id: string; name: string; sessions: unknown; commission: unknown }>(
      db,
      sql`select p.trainer_id, u.name, count(*) as sessions, sum(p.commission) as commission from pt_sessions p join users u on u.id = p.trainer_id
          where p.status='completed' and (p.completed_at at time zone 'Asia/Kolkata')::date between ${from} and ${to} group by 1, 2 order by 4 desc`,
    ),
    q<{ plan_name: string; c: unknown; revenue: unknown }>(
      db,
      sql`select plan_name, count(*) as c, sum(price) as revenue from memberships where created_at::date between ${from} and ${to} and price > 0 ${b("branch_id", branchId)} group by 1 order by 3 desc`,
    ),
  ]);
  const referrers = await q<{ id: string; name: string; c: unknown }>(
    db,
    sql`select r.id, r.name, count(*) as c from members m join members r on r.id = m.referred_by
        where m.deleted_at is null and m.joined_on between ${from} and ${to} ${b("m.branch_id", branchId)} group by r.id, r.name order by 3 desc limit 10`,
  );
  const expenseTotal = expenses.reduce((s, e) => s + n(e.total), 0);
  const collected = byMonth.reduce((s, m) => s + n(m.collected) - n(m.refunds), 0);
  return {
    byMonth: byMonth.map((m) => ({ month: m.month, collected: n(m.collected), refunds: n(m.refunds) })),
    byMode: byMode.map((m) => ({ mode: m.mode, total: n(m.total) })),
    byKind: byKind.map((k) => ({ kind: k.kind, total: n(k.total), count: n(k.count) })),
    gst: gst.map((g) => ({ month: g.month, taxable: n(g.taxable), cgst: n(g.cgst), sgst: n(g.sgst), total: n(g.total), count: n(g.count) })),
    expenses: expenses.map((e) => ({ category: e.category, total: n(e.total) })),
    expenseTotal,
    collected,
    profit: collected - expenseTotal,
    funnel: Object.fromEntries(funnel.map((f) => [f.status, n(f.c)])) as Record<string, number>,
    sources: sources.map((s) => ({ source: s.source, count: n(s.c), won: n(s.won) })),
    commissions: commissions.map((c) => ({ trainerId: c.trainer_id, name: c.name, sessions: n(c.sessions), commission: n(c.commission) })),
    referrers: referrers.map((x) => ({ id: x.id, name: x.name, count: n(x.c) })),
    plansSold: plansSold.map((p) => ({ plan: p.plan_name, count: n(p.c), revenue: n(p.revenue) })),
  };
}
