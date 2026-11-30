import type { Metadata } from "next";
import { and, asc, eq, gte } from "drizzle-orm";
import { getDb } from "@/db";
import { checkIns, memberMeasurements } from "@/db/schema";
import { requireMember } from "@/lib/auth";
import { addDays, fmtDate, todayIST } from "@/lib/time";
import { kgFromG } from "@/lib/utils-format";
import { BarChart, LineChart } from "@/components/charts";

export const metadata: Metadata = { title: "Progress" };

export default async function MemberProgress() {
  const u = await requireMember("/m/progress");
  const db = await getDb();
  const today = todayIST();
  const from = addDays(today, -55);
  const [ms, weeks] = await Promise.all([
    db.select().from(memberMeasurements).where(eq(memberMeasurements.memberId, u.memberId)).orderBy(asc(memberMeasurements.date)),
    db.select({ d: checkIns.date }).from(checkIns).where(and(eq(checkIns.memberId, u.memberId), gte(checkIns.date, from))),
  ]);
  const buckets = Array.from({ length: 8 }, (_, i) => ({ start: addDays(from, i * 7), n: 0 }));
  for (const w of weeks) {
    const i = Math.floor((new Date(w.d).getTime() - new Date(from).getTime()) / (7 * 86400000));
    if (buckets[i]) buckets[i].n++;
  }
  const weights = ms.filter((x) => x.weightG);
  const first = weights[0], last = weights[weights.length - 1];
  const diff = first && last && first !== last ? (last.weightG! - first.weightG!) / 1000 : null;
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Progress</h1>
      <section className="rounded-2xl border bg-white p-4">
        <h2 className="font-semibold">Visits per week</h2>
        <p className="mb-3 text-xs text-muted-foreground">Last 8 weeks</p>
        <BarChart ariaLabel="Visits per week" height={120} data={buckets.map((b) => ({ label: fmtDate(b.start).replace(/ \d{4}$/, ""), value: b.n }))} />
      </section>
      <section className="rounded-2xl border bg-white p-4" data-testid="member-progress">
        <h2 className="font-semibold">Weight</h2>
        {weights.length < 2 ? (
          <p className="mt-2 text-sm text-muted-foreground">Ask your trainer to record your measurements to see progress here.</p>
        ) : (
          <>
            <p className="mb-3 text-sm">
              {diff != null && (
                <b className={diff <= 0 ? "text-emerald-700" : "text-zinc-900"}>
                  {diff > 0 ? "+" : ""}
                  {diff.toFixed(1)} kg
                </b>
              )}{" "}
              since {fmtDate(first.date)}
            </p>
            <LineChart ariaLabel="Weight over time" series={[{ name: "Weight", color: "var(--brand)", points: weights.map((x) => ({ label: fmtDate(x.date), value: kgFromG(x.weightG)! })) }]} format={(v) => `${v.toFixed(1)} kg`} height={150} />
          </>
        )}
      </section>
      {ms.some((x) => x.bodyFatX10) && (
        <section className="rounded-2xl border bg-white p-4">
          <h2 className="mb-3 font-semibold">Body fat & waist</h2>
          <LineChart
            ariaLabel="Body fat and waist over time"
            height={150}
            series={[
              { name: "Body fat %", color: "var(--brand-2)", points: ms.filter((x) => x.bodyFatX10).map((x) => ({ label: fmtDate(x.date), value: x.bodyFatX10! / 10 })) },
              { name: "Waist cm", color: "#6366f1", points: ms.filter((x) => x.waistMm).map((x) => ({ label: fmtDate(x.date), value: x.waistMm! / 10 })) },
            ]}
          />
        </section>
      )}
    </div>
  );
}
