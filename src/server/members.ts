import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { rowsOf, type DB } from "@/db";
import { checkIns, classBookings, classSessions, classTypes, fitnessPlans, invoices, memberDocuments, memberMeasurements, members, membershipFreezes, memberships, payments, ptSessions, users } from "@/db/schema";
import { addDays, todayIST } from "@/lib/time";
import { memberStatus } from "./memberships";

export const MEMBER_STATES = ["active", "expiring", "frozen", "expired", "upcoming", "none"] as const;
export type MemberState = (typeof MEMBER_STATES)[number];

export type MemberListRow = {
  id: string;
  code: string;
  name: string;
  phone: string;
  gender: string;
  photo: string | null;
  trainerName: string | null;
  planName: string | null;
  endDate: string | null;
  state: MemberState;
  lastVisit: string | null;
  due: number;
};

/**
 * Member list with status computed in SQL (so filters + pagination stay in the database).
 * Status: frozen > active/expiring (running) > upcoming > expired > none.
 */
export async function listMembers(
  db: DB,
  f: { q?: string; state?: string; trainerId?: string; branchId: string | null; page: number; pageSize?: number; sort?: string },
  today = todayIST(),
) {
  const pageSize = f.pageSize ?? 30;
  const soon = addDays(today, 7);
  const q = (f.q ?? "").trim().slice(0, 60);
  const like = `%${q.replace(/[%_\\]/g, "")}%`;
  // Phone search only for digit-only queries, so "FBC-0001" doesn't match phones containing 0001.
  const digits = /[a-z]/i.test(q) ? "" : q.replace(/\D/g, "");
  const search = q
    ? sql`and (m.name ilike ${like} or m.code ilike ${like} ${digits.length >= 3 ? sql`or m.phone like ${"%" + digits + "%"}` : sql``})`
    : sql``;
  const branch = f.branchId ? sql`and m.branch_id = ${f.branchId}` : sql``;
  const trainer = f.trainerId ? sql`and m.trainer_id = ${f.trainerId}` : sql``;
  const state = (MEMBER_STATES as readonly string[]).includes(f.state ?? "") ? f.state : null;
  const exactFirst = q ? sql`(m.code = ${q.toUpperCase()} or m.phone = ${digits}) desc,` : sql``;
  const order = f.sort === "expiry" ? sql`s.end_date asc nulls last` : f.sort === "recent" ? sql`m.created_at desc` : f.sort === "visit" ? sql`s.last_visit asc nulls first` : sql`m.name asc`;
  const base = sql`
    with s as (
      select m.id,
        (select max(x.end_date) from memberships x where x.member_id = m.id and x.category='membership' and x.status='active' and x.start_date <= ${today} and x.end_date >= ${today}) as run_end,
        (select max(x.end_date) from memberships x where x.member_id = m.id and x.category='membership' and x.status='active') as end_date,
        exists(select 1 from memberships x where x.member_id = m.id and x.category='membership' and x.status='active' and x.frozen_from <= ${today} and x.frozen_until >= ${today}) as frozen,
        exists(select 1 from memberships x where x.member_id = m.id and x.category='membership' and x.status='active' and x.start_date > ${today}) as future,
        exists(select 1 from memberships x where x.member_id = m.id and x.category='membership') as any_ms,
        (select x.plan_name from memberships x where x.member_id = m.id and x.category='membership' and x.status='active' order by x.end_date desc limit 1) as plan_name,
        (select max(c.date) from check_ins c where c.member_id = m.id)::text as last_visit,
        (select coalesce(sum(i.total - i.paid),0) from invoices i where i.member_id = m.id and i.status in ('unpaid','partial')) as due
      from members m
      where m.deleted_at is null ${branch} ${trainer} ${search}
    ), t as (
      select s.*, case
        when s.frozen then 'frozen'
        when s.run_end is not null and s.end_date <= ${soon} then 'expiring'
        when s.run_end is not null then 'active'
        when s.future then 'upcoming'
        when s.any_ms then 'expired'
        else 'none' end as state
      from s
    )`;
  const where = state ? sql`where t.state = ${state}` : sql``;
  const [rows, counts] = await Promise.all([
    db.execute(sql`${base}
      select m.id, m.code, m.name, m.phone, m.gender, m.photo, u.name as trainer_name, t.plan_name, t.end_date::text as end_date, t.state, t.last_visit, t.due
      from t join members m on m.id = t.id left join users u on u.id = m.trainer_id ${where}
      order by ${exactFirst} ${order}, m.id
      limit ${pageSize} offset ${Math.max(0, (f.page - 1) * pageSize)}`),
    db.execute(sql`${base} select t.state, count(*)::int as c from t group by t.state`),
  ]);
  const list = rowsOf<Record<string, unknown>>(rows).map(
    (r): MemberListRow => ({
      id: String(r.id),
      code: String(r.code),
      name: String(r.name),
      phone: String(r.phone),
      gender: String(r.gender),
      photo: (r.photo as string) ?? null,
      trainerName: (r.trainer_name as string) ?? null,
      planName: (r.plan_name as string) ?? null,
      endDate: (r.end_date as string) ?? null,
      state: r.state as MemberState,
      lastVisit: (r.last_visit as string) ?? null,
      due: Number(r.due ?? 0),
    }),
  );
  const byState = Object.fromEntries(rowsOf<{ state: string; c: number }>(counts).map((c) => [c.state, Number(c.c)])) as Record<string, number>;
  const total = state ? (byState[state] ?? 0) : Object.values(byState).reduce((a, b) => a + b, 0);
  return { rows: list, total, byState, pageSize };
}

/** Everything the member profile needs, fetched in parallel. */
export async function memberBundle(db: DB, id: string) {
  const [[m], ms, inv, pays, visits, measures, docs, plans, pts, bookings, visitCount] = await Promise.all([
    db.select().from(members).where(eq(members.id, id)).limit(1),
    db.select().from(memberships).where(eq(memberships.memberId, id)).orderBy(desc(memberships.startDate)),
    db.select().from(invoices).where(eq(invoices.memberId, id)).orderBy(desc(invoices.createdAt)).limit(50),
    db.select().from(payments).where(eq(payments.memberId, id)).orderBy(desc(payments.createdAt)).limit(50),
    db.select().from(checkIns).where(eq(checkIns.memberId, id)).orderBy(desc(checkIns.at)).limit(60),
    db.select().from(memberMeasurements).where(eq(memberMeasurements.memberId, id)).orderBy(asc(memberMeasurements.date)),
    db.select({ id: memberDocuments.id, name: memberDocuments.name, kind: memberDocuments.kind, mime: memberDocuments.mime, size: memberDocuments.size, createdAt: memberDocuments.createdAt }).from(memberDocuments).where(eq(memberDocuments.memberId, id)).orderBy(desc(memberDocuments.createdAt)),
    db.select().from(fitnessPlans).where(eq(fitnessPlans.memberId, id)).orderBy(desc(fitnessPlans.createdAt)),
    db.select().from(ptSessions).where(eq(ptSessions.memberId, id)).orderBy(desc(ptSessions.scheduledAt)).limit(40),
    db
      .select({ id: classBookings.id, status: classBookings.status, date: classSessions.date, time: classSessions.startTime, name: classTypes.name })
      .from(classBookings)
      .innerJoin(classSessions, eq(classSessions.id, classBookings.sessionId))
      .innerJoin(classTypes, eq(classTypes.id, classSessions.classTypeId))
      .where(eq(classBookings.memberId, id))
      .orderBy(desc(classSessions.startsAt))
      .limit(20),
    db.select({ n: sql<number>`count(*)::int` }).from(checkIns).where(eq(checkIns.memberId, id)),
  ]);
  if (!m) return null;
  const [referrer, referrals] = await Promise.all([
    m.referredBy ? db.select({ id: members.id, name: members.name, code: members.code, phone: members.phone }).from(members).where(eq(members.id, m.referredBy)).limit(1) : Promise.resolve([]),
    db.select({ id: members.id, name: members.name, joinedOn: members.joinedOn }).from(members).where(and(eq(members.referredBy, id), sql`${members.deletedAt} is null`)),
  ]);
  const freezes = ms.length ? await db.select().from(membershipFreezes).where(inArray(membershipFreezes.membershipId, ms.map((x) => x.id))).orderBy(desc(membershipFreezes.createdAt)) : [];
  return { member: m, referrer: referrer[0] ?? null, referrals, memberships: ms, freezes, invoices: inv, payments: pays, visits, measures, docs, plans, ptSessions: pts, bookings, visitCount: Number(visitCount[0]?.n ?? 0), status: memberStatus(ms) };
}

export async function trainersList(db: DB) {
  return db.select({ id: users.id, name: users.name, commissionPct: users.commissionPct }).from(users).where(and(eq(users.role, "trainer"), eq(users.active, true))).orderBy(asc(users.name));
}

export async function nextMemberCode(db: DB, prefix: string) {
  const res = rowsOf<{ value: number }>(
    await db.execute(sql`insert into counters (key, value) values ('member_code', 1) on conflict (key) do update set value = counters.value + 1 returning value`),
  );
  return `${prefix}-${String(Number(res[0].value)).padStart(4, "0")}`;
}

export async function searchMembers(db: DB, q: string, limit = 8) {
  const s = q.trim().slice(0, 60);
  if (s.length < 2) return [];
  const like = `%${s.replace(/[%_\\]/g, "")}%`;
  const digits = /[a-z]/i.test(s) ? "" : s.replace(/\D/g, "");
  return db
    .select({ id: members.id, name: members.name, code: members.code, phone: members.phone, photo: members.photo })
    .from(members)
    .where(and(sql`${members.deletedAt} is null`, sql`(${members.name} ilike ${like} or ${members.code} ilike ${like} ${digits.length >= 3 ? sql`or ${members.phone} like ${"%" + digits + "%"}` : sql``})`))
    .orderBy(sql`(${members.code} = ${s.toUpperCase()} or ${members.phone} = ${digits}) desc`, asc(members.name))
    .limit(limit);
}
