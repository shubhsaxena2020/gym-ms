import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { AlertTriangle, CalendarPlus, Pencil, ReceiptIndianRupee, Stethoscope } from "lucide-react";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { ageFromDob, daysBetween, fmtDate, fmtDateTime, inclusiveDays, istTime, todayIST } from "@/lib/time";
import { kgFromG, titleCase } from "@/lib/utils-format";
import { LineChart } from "@/components/charts";
import { InlineAction } from "@/components/form";
import { Avatar, DemoTag, EmptyState, isDemoPhone, KV, Money, PageHeader, Section, StatusBadge } from "@/components/kit";
import { CancelMembershipDialog, DocumentUpload, FreezeDialog, MeasurementDialog, PortalAccess, QuickCheckIn, TransferDialog } from "@/components/member-widgets";
import { FitnessPlans } from "@/components/fitness-plans";
import { WaButton } from "@/components/wa";
import { Button } from "@/components/ui/button";
import { deleteDocumentAction, deleteMemberAction, assignTrainerAction } from "@/actions/members";
import { unfreezeAction } from "@/actions/members";
import { effectiveState } from "@/server/memberships";
import { memberBundle, trainersList } from "@/server/members";
import { NativeSelect, SubmitButton, ActionForm } from "@/components/form";

export const metadata: Metadata = { title: "Member" };

const TABS = [
  ["overview", "Overview"],
  ["plans", "Memberships"],
  ["billing", "Billing"],
  ["attendance", "Attendance"],
  ["progress", "Progress"],
  ["fitness", "Workout & diet"],
  ["documents", "Documents"],
] as const;

export default async function MemberPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; created?: string }> }) {
  const user = await requirePage("members.view");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [b, cfg, trainers, portal] = await Promise.all([memberBundle(db, id), getSettings(db, ["rules", "gym"]), trainersList(db), db.select({ id: users.id, active: users.active }).from(users).where(and(eq(users.memberId, id), eq(users.role, "member"))).limit(1)]);
  if (!b || b.member.deletedAt) notFound();
  const m = b.member;
  const today = todayIST();
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "overview";
  const st = b.status;
  const canMoney = can(user.role, "billing.view");
  const canMedical = can(user.role, "members.medical");
  const due = b.invoices.filter((i) => i.status === "unpaid" || i.status === "partial").reduce((s, i) => s + i.total - i.paid, 0);
  const trainerName = trainers.find((t) => t.id === m.trainerId)?.name;
  const access = b.memberships.filter((x) => x.category === "membership");
  const pts = b.memberships.filter((x) => x.category === "pt");
  const addons = b.memberships.filter((x) => x.category !== "membership" && x.category !== "pt");
  const lastVisit = b.visits[0]?.date;
  const visits30 = b.visits.filter((v) => daysBetween(v.date, today) < 30).length;
  const tabs = TABS.filter(([k]) => (k === "billing" ? canMoney : true));

  return (
    <div>
      <PageHeader title="" back={{ href: "/members", label: "Members" }} />
      <div className="-mt-6 mb-6 flex flex-col gap-4 rounded-xl border bg-white p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <Avatar name={m.name} photo={m.photo} size={64} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight" data-testid="member-name">
                {m.name}
              </h1>
              <StatusBadge status={st.state} />
              {isDemoPhone(m.phone) && <DemoTag />}
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {m.code} · {formatPhone(m.phone)}
              {m.dob ? ` · ${ageFromDob(m.dob)} yrs` : ""}
              {m.gender ? ` · ${titleCase(m.gender)}` : ""}
            </p>
            <p className="mt-1 text-sm">
              {st.current ? (
                <>
                  <b className="font-medium">{st.current.planName}</b> ·{" "}
                  {st.state === "expired" ? `expired ${fmtDate(st.endDate)}` : st.state === "upcoming" ? `starts ${fmtDate(st.current.startDate)}` : `ends ${fmtDate(st.endDate)} (${st.daysLeft} day(s) left)`}
                </>
              ) : (
                <span className="text-muted-foreground">No membership yet</span>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {can(user.role, "attendance.checkin") && <QuickCheckIn memberId={m.id} canOverride={can(user.role, "attendance.override")} />}
          {can(user.role, "memberships.sell") && (
            <Button asChild size="sm" variant={st.state === "none" || st.state === "expired" || st.state === "expiring" ? "default" : "outline"}>
              <Link href={`/billing/new?member=${m.id}`} data-testid="sell-plan">
                <CalendarPlus /> {st.state === "none" ? "Sell plan" : "Renew / sell"}
              </Link>
            </Button>
          )}
          {can(user.role, "messages.send") && <WaButton member={m.id} template={st.state === "expired" ? "expired" : due > 0 ? "paymentDue" : st.state === "none" ? "welcome" : "renewal"} />}
          {can(user.role, "members.edit") && (
            <Button asChild size="sm" variant="ghost">
              <Link href={`/members/${m.id}/edit`}>
                <Pencil /> Edit
              </Link>
            </Button>
          )}
        </div>
      </div>

      {sp.created && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Member created. Next: <Link href={`/billing/new?member=${m.id}`} className="font-semibold underline">sell a plan</Link>.
        </div>
      )}
      {canMedical && m.medicalNotes && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900" role="note">
          <Stethoscope className="mt-0.5 size-4 shrink-0" />
          <span>
            <b>Medical:</b> {m.medicalNotes}
          </span>
        </div>
      )}
      {due > 0 && canMoney && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="size-4" /> Balance due <b>{formatINR(due)}</b>.
          <Link href="/billing?status=due" className="underline">
            Collect payment
          </Link>
        </div>
      )}

      <nav className="mb-5 flex gap-1 overflow-x-auto border-b" aria-label="Member sections">
        {tabs.map(([k, label]) => (
          <Link key={k} href={`?tab=${k}`} scroll={false} aria-current={tab === k ? "page" : undefined} className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium ${tab === k ? "border-[var(--brand)] text-zinc-900" : "border-transparent text-muted-foreground hover:text-zinc-900"}`}>
            {label}
          </Link>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Section title="Profile" className="lg:col-span-2">
            <KV
              items={[
                ["Email", m.email],
                ["Date of birth", m.dob ? fmtDate(m.dob) : ""],
                ["Address", m.address],
                ["Emergency contact", m.emergencyName ? `${m.emergencyName} · ${formatPhone(m.emergencyPhone)}` : ""],
                ["Goal", titleCase(m.goal)],
                ["Experience", titleCase(m.experience)],
                ["Diet", titleCase(m.dietPref)],
                ["Height", m.heightCm ? `${m.heightCm} cm` : ""],
                ["Source", titleCase(m.source)],
                ["Referred by", b.referrer ? <Link key="r" href={`/members/${b.referrer.id}`} className="underline">{b.referrer.name}</Link> : ""],
                ["Referrals brought", b.referrals.length ? b.referrals.map((r) => r.name).join(", ") : ""],
                ["Joined", fmtDate(m.joinedOn)],
                ["Notes", m.notes],
              ]}
            />
          </Section>
          <div className="space-y-6">
            <Section title="Activity">
              <KV className="sm:grid-cols-1" items={[["Last visit", lastVisit ? (lastVisit === today ? "Today" : `${fmtDate(lastVisit)} (${daysBetween(lastVisit, today)} d ago)`) : "Never"], ["Visits (30 days)", String(visits30)], ["Total visits", String(b.visitCount)]]} />
            </Section>
            <Section title="Trainer">
              {can(user.role, "members.edit") ? (
                <ActionForm action={assignTrainerAction} className="flex gap-2">
                  <input type="hidden" name="memberId" value={m.id} />
                  <NativeSelect name="trainerId" defaultValue={m.trainerId ?? ""} aria-label="Assigned trainer">
                    <option value="">None</option>
                    {trainers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </NativeSelect>
                  <SubmitButton size="sm" variant="outline">
                    Save
                  </SubmitButton>
                </ActionForm>
              ) : (
                <p className="text-sm">{trainerName ?? "Not assigned"}</p>
              )}
            </Section>
            {can(user.role, "members.edit") && (
              <Section title="Member portal" description="QR check-in, class booking, plans and receipts on their phone">
                <PortalAccess memberId={m.id} hasLogin={Boolean(portal[0])} />
              </Section>
            )}
            {can(user.role, "members.delete") && (
              <Section title="Danger zone">
                <InlineAction action={deleteMemberAction} fields={{ id: m.id }} label="Delete member" variant="destructive" confirm="Delete this member? Their history is kept for reports but they disappear from lists." />
              </Section>
            )}
          </div>
        </div>
      )}

      {tab === "plans" && (
        <div className="space-y-6">
          {[
            ["Gym memberships", access],
            ["Personal training", pts],
            ["Add-ons", addons],
          ].map(([title, list]) => (
            <Section key={title as string} title={title as string}>
              {(list as typeof access).length === 0 ? (
                <p className="text-sm text-muted-foreground">None.</p>
              ) : (
                <ul className="divide-y" data-testid="membership-list">
                  {(list as typeof access).map((x) => {
                    const es = effectiveState(x, today);
                    const freezeLeft = x.freezeDaysAllowed - x.freezeDaysUsed;
                    const runningOrFuture = x.status === "active" && es !== "expired";
                    return (
                      <li key={x.id} className="flex flex-col gap-3 py-3 lg:flex-row lg:items-center lg:justify-between">
                        <div>
                          <p className="font-medium">
                            {x.planName} <StatusBadge status={es} />
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {fmtDate(x.startDate)} → {fmtDate(x.endDate)} · {inclusiveDays(x.startDate, x.endDate)} days · <Money paise={x.price} />
                            {x.category === "membership" && x.freezeDaysAllowed > 0 && ` · freeze ${x.freezeDaysUsed}/${x.freezeDaysAllowed} days used`}
                            {x.category === "pt" && ` · sessions ${x.sessionsUsed}/${x.sessionsTotal} · trainer ${trainers.find((t) => t.id === x.trainerId)?.name ?? "—"}`}
                          </p>
                          {es === "frozen" && <p className="text-xs text-cyan-800">Frozen {fmtDate(x.frozenFrom)} – {fmtDate(x.frozenUntil)}</p>}
                          {x.note && <p className="text-xs text-muted-foreground">{x.note}</p>}
                        </div>
                        {runningOrFuture && x.category === "membership" && (
                          <div className="flex flex-wrap gap-2">
                            {can(user.role, "memberships.freeze") &&
                              (x.frozenUntil && x.frozenUntil >= today ? (
                                <InlineAction action={unfreezeAction} fields={{ membershipId: x.id }} label="Unfreeze" />
                              ) : (
                                x.freezeCountAllowed > x.freezeCountUsed && <FreezeDialog membershipId={x.id} daysLeft={freezeLeft} minDays={cfg.rules.minFreezeDays} today={today} />
                              ))}
                            {can(user.role, "memberships.transfer") && x.transferable && cfg.rules.allowTransfers && es !== "frozen" && <TransferDialog membershipId={x.id} fromMemberId={m.id} fee={cfg.rules.transferFee} />}
                            {can(user.role, "memberships.transfer") && es === "active" && (
                              <Button asChild variant="outline" size="sm">
                                <Link href={`/billing/new?member=${m.id}&upgrade=${x.id}`}>Upgrade</Link>
                              </Button>
                            )}
                            {can(user.role, "memberships.cancel") && <CancelMembershipDialog membershipId={x.id} />}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
          ))}
          {b.freezes.length > 0 && (
            <Section title="Freeze history">
              <ul className="divide-y text-sm">
                {b.freezes.map((f) => (
                  <li key={f.id} className="py-2">
                    {fmtDate(f.startDate)} for {f.plannedDays} day(s){f.endedEarlyOn ? ` · ended early on ${fmtDate(f.endedEarlyOn)}` : ""} — <span className="text-muted-foreground">{f.reason}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      )}

      {tab === "billing" && canMoney && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="Invoices" actions={can(user.role, "billing.create") && <Button asChild size="sm" variant="outline"><Link href={`/billing/new?member=${m.id}`}><ReceiptIndianRupee /> New invoice</Link></Button>}>
            {b.invoices.length === 0 ? (
              <p className="text-sm text-muted-foreground">No invoices.</p>
            ) : (
              <ul className="divide-y text-sm">
                {b.invoices.map((i) => (
                  <li key={i.id} className="flex items-center justify-between py-2">
                    <Link href={`/billing/${i.id}`} className="hover:underline">
                      <span className="font-medium">{i.number}</span> <span className="text-xs text-muted-foreground">{fmtDate(i.date)}</span>
                    </Link>
                    <span className="flex items-center gap-2">
                      <Money paise={i.total} /> <StatusBadge status={i.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Payments & refunds">
            {b.payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payments.</p>
            ) : (
              <ul className="divide-y text-sm">
                {b.payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between py-2">
                    <span>
                      <span className="font-medium">{p.receiptNo}</span> <span className="text-xs text-muted-foreground">{fmtDate(p.date)} · {p.mode.toUpperCase()}{p.reference ? ` · ${p.reference}` : ""}</span>
                    </span>
                    <span className={p.kind === "refund" ? "text-red-700" : ""}>
                      {p.kind === "refund" ? "−" : ""}
                      <Money paise={p.amount} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      )}

      {tab === "attendance" && (
        <Section title={`Recent check-ins (${b.visitCount} total)`}>
          {b.visits.length === 0 ? (
            <EmptyState title="No visits yet" />
          ) : (
            <ul className="grid gap-x-6 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {b.visits.map((v) => (
                <li key={v.id} className="flex justify-between border-b py-1.5">
                  <span>{fmtDate(v.date)}</span>
                  <span className="tabular text-muted-foreground">
                    {istTime(v.at)}
                    {v.outAt ? `–${istTime(v.outAt)}` : ""} · {v.method.replace("_", " ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {b.bookings.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-2 text-sm font-semibold">Class bookings</h3>
              <ul className="divide-y text-sm">
                {b.bookings.map((x) => (
                  <li key={x.id} className="flex justify-between py-1.5">
                    <span>
                      {x.name} · {fmtDate(x.date)} {x.time}
                    </span>
                    <StatusBadge status={x.status} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>
      )}

      {tab === "progress" && (
        <div className="space-y-6">
          <Section title="Body measurements" actions={(can(user.role, "plans.fitness") || can(user.role, "members.edit")) && <MeasurementDialog memberId={m.id} today={today} />}>
            {b.measures.length === 0 ? (
              <EmptyState title="No measurements yet" description="Track weight, body fat and girths to show members their progress." />
            ) : (
              <div className="grid gap-6 lg:grid-cols-2">
                <LineChart ariaLabel="Weight over time" series={[{ name: "Weight (kg)", color: "var(--brand)", points: b.measures.filter((x) => x.weightG).map((x) => ({ label: fmtDate(x.date), value: kgFromG(x.weightG)! })) }]} format={(v) => `${v.toFixed(1)} kg`} />
                <LineChart ariaLabel="Body fat and waist over time" series={[{ name: "Body fat %", color: "var(--brand-2)", points: b.measures.filter((x) => x.bodyFatX10).map((x) => ({ label: fmtDate(x.date), value: x.bodyFatX10! / 10 })) }]} format={(v) => `${v.toFixed(1)}%`} />
                <table className="w-full text-sm lg:col-span-2">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1">Date</th>
                      <th>Weight</th>
                      <th>Fat %</th>
                      <th className="hidden sm:table-cell">Chest</th>
                      <th>Waist</th>
                      <th className="hidden sm:table-cell">Arm</th>
                    </tr>
                  </thead>
                  <tbody className="tabular divide-y">
                    {[...b.measures].reverse().map((x) => (
                      <tr key={x.id}>
                        <td className="py-1.5">{fmtDate(x.date)}</td>
                        <td>{x.weightG ? `${kgFromG(x.weightG)} kg` : "—"}</td>
                        <td>{x.bodyFatX10 ? `${x.bodyFatX10 / 10}%` : "—"}</td>
                        <td className="hidden sm:table-cell">{x.chestMm ? `${x.chestMm / 10} cm` : "—"}</td>
                        <td>{x.waistMm ? `${x.waistMm / 10} cm` : "—"}</td>
                        <td className="hidden sm:table-cell">{x.armMm ? `${x.armMm / 10} cm` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </div>
      )}

      {tab === "fitness" && <FitnessPlans member={m} plans={b.plans} canEdit={can(user.role, "plans.fitness")} latestWeightG={[...b.measures].reverse().find((x) => x.weightG)?.weightG ?? null} canMedical={canMedical} />}

      {tab === "documents" && (
        <Section title="Documents" description="ID proof, medical certificate, signed waiver">
          {can(user.role, "members.edit") && <DocumentUpload memberId={m.id} />}
          <ul className="mt-4 divide-y text-sm">
            {b.docs.length === 0 && <li className="py-2 text-muted-foreground">No documents uploaded.</li>}
            {b.docs.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                <a href={`/api/documents/${d.id}`} target="_blank" rel="noopener" className="font-medium hover:underline">
                  {d.name}
                </a>
                <span className="flex items-center gap-3 text-xs text-muted-foreground">
                  {titleCase(d.kind)} · {Math.round(d.size / 1024)} KB · {fmtDateTime(d.createdAt)}
                  {can(user.role, "members.edit") && <InlineAction action={deleteDocumentAction} fields={{ id: d.id }} label="Delete" variant="ghost" confirm="Delete this document?" />}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
