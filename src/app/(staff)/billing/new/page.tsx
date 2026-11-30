import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { members, memberships, plans } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getSetting } from "@/lib/settings";
import { todayIST } from "@/lib/time";
import { PageHeader } from "@/components/kit";
import { Pos } from "@/components/pos";
import { remainingCredit, renewalStart } from "@/server/memberships";
import { trainersList } from "@/server/members";

export const metadata: Metadata = { title: "New sale" };

export default async function NewSalePage({ searchParams }: { searchParams: Promise<{ member?: string; upgrade?: string }> }) {
  const user = await requirePage("billing.create");
  const sp = await searchParams;
  const db = await getDb();
  const memberId = sp.member && /^[0-9a-f-]{36}$/.test(sp.member) ? sp.member : null;
  const today = todayIST();
  const [planRows, trainers, billing, memberRow, starts, up] = await Promise.all([
    db.select().from(plans).where(eq(plans.active, true)).orderBy(asc(plans.sort), asc(plans.name)),
    trainersList(db),
    getSetting(db, "billing"),
    memberId ? db.select({ id: members.id, name: members.name, code: members.code, phone: members.phone }).from(members).where(eq(members.id, memberId)).limit(1) : Promise.resolve([]),
    memberId ? Promise.all([renewalStart(db, memberId, "membership", today), renewalStart(db, memberId, "pt", today), renewalStart(db, memberId, "addon", today)]) : Promise.resolve([today, today, today]),
    sp.upgrade && memberId && can(user.role, "memberships.transfer") && /^[0-9a-f-]{36}$/.test(sp.upgrade)
      ? db.select().from(memberships).where(and(eq(memberships.id, sp.upgrade), eq(memberships.memberId, memberId))).limit(1)
      : Promise.resolve([]),
  ]);
  const upgrade = up[0] && up[0].status === "active" ? { id: up[0].id, planName: up[0].planName, credit: remainingCredit(up[0], today), price: up[0].price } : null;
  return (
    <div>
      <PageHeader title={upgrade ? "Upgrade membership" : "New sale"} description="Memberships, renewals, PT packages, add-ons and products. GST is calculated automatically." back={{ href: memberId ? `/members/${memberId}` : "/billing", label: memberId ? "Member" : "Billing" }} />
      <Pos
        plans={planRows.map((p) => ({ id: p.id, name: p.name, category: p.category, price: p.price, registrationFee: p.registrationFee, taxRateBp: p.taxRateBp, months: p.months, days: p.days, bonusMonths: p.bonusMonths, bonusDays: p.bonusDays, sessions: p.sessions, description: p.description }))}
        trainers={trainers}
        member={memberRow[0] ?? null}
        defaultStarts={{ membership: starts[0], pt: starts[1], addon: starts[2], class_pack: today, today }}
        billing={{ inclusive: billing.pricesIncludeTax, gstRegistered: billing.gstRegistered, productTaxBp: billing.productTaxRateBp }}
        upgrade={upgrade}
        maxDiscountPct={can(user.role, "billing.discount_unlimited") ? null : billing.deskMaxDiscountPct}
      />
    </div>
  );
}
