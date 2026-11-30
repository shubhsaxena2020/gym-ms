import Link from "next/link";
import QRCode from "qrcode";
import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { CalendarDays, Camera, Dumbbell, Snowflake } from "lucide-react";
import { getDb } from "@/db";
import { checkIns, classBookings, classSessions, classTypes, invoices, members, memberships } from "@/db/schema";
import { requireMember } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { addDays, fmtDate, istTime, todayIST } from "@/lib/time";
import { StatusBadge } from "@/components/kit";
import { memberStatus } from "@/server/memberships";
import { personalQrPayload } from "@/server/attendance";
import { PersonalQr } from "./personal-qr";
import { getSettings } from "@/lib/settings";
import { UpiPay } from "@/components/upi-pay";

export default async function MemberHome() {
  const u = await requireMember("/m");
  const db = await getDb();
  const today = todayIST();
  const [[m], ms, [todayCi], visits, nextClass, dues] = await Promise.all([
    db.select().from(members).where(eq(members.id, u.memberId)).limit(1),
    db.select().from(memberships).where(eq(memberships.memberId, u.memberId)),
    db.select().from(checkIns).where(and(eq(checkIns.memberId, u.memberId), eq(checkIns.date, today))).limit(1),
    db.select({ n: sql<number>`count(*)::int` }).from(checkIns).where(and(eq(checkIns.memberId, u.memberId), gte(checkIns.date, addDays(today, -29)))),
    db
      .select({ date: classSessions.date, time: classSessions.startTime, name: classTypes.name, status: classBookings.status })
      .from(classBookings)
      .innerJoin(classSessions, eq(classSessions.id, classBookings.sessionId))
      .innerJoin(classTypes, eq(classTypes.id, classSessions.classTypeId))
      .where(and(eq(classBookings.memberId, u.memberId), inArray(classBookings.status, ["booked", "waitlist"]), gte(classSessions.startsAt, new Date())))
      .orderBy(asc(classSessions.startsAt))
      .limit(1),
    db.select({ due: sql<number>`coalesce(sum(${invoices.total} - ${invoices.paid}),0)` }).from(invoices).where(and(eq(invoices.memberId, u.memberId), inArray(invoices.status, ["unpaid", "partial"]))),
  ]);
  const cfg = await getSettings(db, ["billing", "gym"]);
  const st = memberStatus(ms, today);
  const pt = ms.filter((x) => x.category === "pt" && x.status === "active" && x.endDate >= today);
  const qr = await QRCode.toString(personalQrPayload(m.code), { type: "svg", margin: 1 });
  const total = st.current ? Math.max(1, (new Date(st.endDate!).getTime() - new Date(st.current.startDate).getTime()) / 86400000 + 1) : 1;
  const pctLeft = st.daysLeft != null && st.daysLeft > 0 ? Math.min(100, (st.daysLeft / total) * 100) : 0;
  const due = Number(dues[0]?.due ?? 0);
  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-muted-foreground">Welcome back</p>
        <h1 className="text-2xl font-semibold tracking-tight" data-testid="member-home-name">
          {m.name.split(" ")[0]} 👋
        </h1>
      </div>
      <section className="overflow-hidden rounded-2xl bg-zinc-950 p-5 text-white" data-testid="membership-card">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs tracking-widest text-zinc-400 uppercase">Membership</p>
            <p className="mt-1 text-lg font-semibold">{st.current?.planName ?? "No active plan"}</p>
            <p className="text-sm text-zinc-400">{m.code}</p>
          </div>
          <StatusBadge status={st.state} className="border-white/20 bg-white/10 text-white" />
        </div>
        {st.current && (
          <div className="mt-5">
            <div className="flex items-end justify-between">
              <p className="text-4xl font-semibold tabular-nums">{st.state === "expired" ? 0 : st.daysLeft ?? "—"}</p>
              <p className="text-right text-xs text-zinc-400">{st.state === "expired" ? `ended ${fmtDate(st.endDate)}` : st.state === "upcoming" ? `starts ${fmtDate(st.current.startDate)}` : `days left · ends ${fmtDate(st.endDate)}`}</p>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-white/10">
              <div className="h-1.5 rounded-full bg-[var(--brand)]" style={{ width: `${pctLeft}%` }} />
            </div>
          </div>
        )}
        {st.state === "frozen" && (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-cyan-200">
            <Snowflake className="size-4" /> Frozen until {fmtDate(st.current?.frozenUntil)}
          </p>
        )}
        {(st.state === "expiring" || st.state === "expired") && <p className="mt-3 text-sm text-amber-300">Renew at the front desk to keep training without a break.</p>}
      </section>

      <section className="rounded-2xl border bg-white p-4">
        {todayCi ? (
          <p className="text-sm font-medium text-emerald-700" data-testid="checked-in-today">
            ✓ Checked in today at {istTime(todayCi.at)}
          </p>
        ) : (
          <div className="flex items-start gap-3">
            <Camera className="mt-0.5 size-5 shrink-0 text-[var(--brand)]" />
            <div>
              <p className="text-sm font-semibold">Check in</p>
              <p className="text-sm text-muted-foreground">Open your phone camera and scan the QR code on the entrance screen. Or show your personal code below at the desk.</p>
            </div>
          </div>
        )}
        <PersonalQr svg={qr} code={m.code} />
      </section>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border bg-white p-4">
          <p className="text-xs text-muted-foreground">Visits (30 days)</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{Number(visits[0]?.n ?? 0)}</p>
        </div>
        <div className="rounded-2xl border bg-white p-4">
          <p className="text-xs text-muted-foreground">PT sessions left</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{pt.length ? pt.reduce((s, x) => s + x.sessionsTotal - x.sessionsUsed, 0) : "—"}</p>
        </div>
      </div>

      <Link href="/m/classes" className="flex items-center gap-3 rounded-2xl border bg-white p-4">
        <CalendarDays className="size-5 text-[var(--brand)]" />
        <span className="flex-1">
          <span className="block text-sm font-semibold">{nextClass[0] ? `${nextClass[0].name} · ${fmtDate(nextClass[0].date)} ${nextClass[0].time}` : "Book a class"}</span>
          <span className="block text-xs text-muted-foreground">{nextClass[0] ? (nextClass[0].status === "waitlist" ? "On the waitlist" : "You're booked") : "Zumba, Yoga, CrossFit and more"}</span>
        </span>
        <span aria-hidden>›</span>
      </Link>
      <Link href="/m/plan" className="flex items-center gap-3 rounded-2xl border bg-white p-4">
        <Dumbbell className="size-5 text-[var(--brand)]" />
        <span className="flex-1 text-sm font-semibold">My workout & diet plan</span>
        <span aria-hidden>›</span>
      </Link>
      {due > 0 && (
        <Link href="/m/payments" className="block rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Balance due: <b>{formatINR(due)}</b> — pay at the desk{cfg.billing.upiId ? " or by UPI below" : ""}.
        </Link>
      )}
      {due > 0 && cfg.billing.upiId && <UpiPay vpa={cfg.billing.upiId} payee={cfg.billing.legalName || cfg.gym.name} amountPaise={due} note={`${m.code} dues`} />}
      <p className="pt-2 text-center text-xs">
        <Link href="/m/profile" className="text-muted-foreground underline">
          Profile & password
        </Link>
      </p>
    </div>
  );
}
