import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search, Users } from "lucide-react";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { daysBetween, fmtDate, todayIST } from "@/lib/time";
import { Avatar, EmptyState, PageHeader, StatusBadge } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listMembers, MEMBER_STATES, trainersList } from "@/server/members";

export const metadata: Metadata = { title: "Members" };

const STATE_LABEL: Record<string, string> = { active: "Active", expiring: "Expiring ≤ 7 days", frozen: "Frozen", expired: "Expired", upcoming: "Starts later", none: "No plan" };

export default async function MembersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePage("members.view");
  const sp = await searchParams;
  const db = await getDb();
  const page = Math.max(1, Number(sp.page) || 1);
  const trainerFilter = user.role === "trainer" && sp.mine !== "0" ? user.id : sp.trainer;
  const [branchId, trainers] = await Promise.all([activeBranch(user), trainersList(db)]);
  const data = await listMembers(db, { q: sp.q, state: sp.status, trainerId: trainerFilter, branchId, page, sort: sp.sort });
  const today = todayIST();
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) p.set(k, v);
    return `?${p.toString()}`;
  };
  const totalAll = Object.values(data.byState).reduce((a, b) => a + b, 0);
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  return (
    <div>
      <PageHeader
        title="Members"
        description={`${totalAll} member(s)${user.role === "trainer" && sp.mine !== "0" ? " assigned to you" : ""}`}
        actions={
          can(user.role, "members.edit") && (
            <Button asChild>
              <Link href="/members/new">
                <Plus /> New member
              </Link>
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <form className="flex w-full max-w-md items-center gap-2" role="search">
          {sp.status && <input type="hidden" name="status" value={sp.status} />}
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
            <Input name="q" defaultValue={sp.q} placeholder="Search name, mobile or member code" className="h-8 pl-8" aria-label="Search members" />
          </div>
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <form className="flex w-full items-center gap-2 sm:w-auto">
            {sp.q && <input type="hidden" name="q" value={sp.q} />}
            {sp.status && <input type="hidden" name="status" value={sp.status} />}
            <select name="trainer" defaultValue={sp.trainer ?? ""} className="h-8 min-w-0 flex-1 rounded-lg border bg-white px-2 sm:flex-none" aria-label="Trainer">
              <option value="">All trainers</option>
              {trainers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select name="sort" defaultValue={sp.sort ?? ""} className="h-8 min-w-0 flex-1 rounded-lg border bg-white px-2 sm:flex-none" aria-label="Sort">
              <option value="">Name A-Z</option>
              <option value="expiry">Expiry date</option>
              <option value="visit">Least recent visit</option>
              <option value="recent">Newest first</option>
            </select>
            {user.role === "trainer" && <input type="hidden" name="mine" value="0" />}
            <Button type="submit" variant="outline" size="sm">
              Apply
            </Button>
          </form>
        </div>
      </div>
      <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Status filter">
        <Link href={qs({ status: undefined, page: undefined })} className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${!sp.status ? "border-zinc-900 bg-zinc-900 text-white" : "bg-white hover:bg-zinc-50"}`}>
          All · {totalAll}
        </Link>
        {MEMBER_STATES.map((s) => (
          <Link key={s} href={qs({ status: s, page: undefined })} className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${sp.status === s ? "border-zinc-900 bg-zinc-900 text-white" : "bg-white hover:bg-zinc-50"}`} data-testid={`filter-${s}`}>
            {STATE_LABEL[s]} · {data.byState[s] ?? 0}
          </Link>
        ))}
      </div>
      {data.rows.length === 0 ? (
        <EmptyState icon={Users} title="No members found" description={sp.q ? "Try a different name, number or code." : "Add your first member to get started."} />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-white">
          <table className="w-full text-sm" data-testid="members-table">
            <thead className="border-b bg-zinc-50/80 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Member</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">Plan</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Last visit</th>
                <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Trainer</th>
                <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">Due</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.rows.map((m) => (
                <tr key={m.id} className="hover:bg-zinc-50/60">
                  <td className="px-4 py-2.5">
                    <Link href={`/members/${m.id}`} className="flex items-center gap-3">
                      <Avatar name={m.name} photo={m.photo} size={34} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-zinc-900">{m.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {m.code} · {formatPhone(m.phone)}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td className="hidden px-4 py-2.5 md:table-cell">
                    <span className="block">{m.planName ?? "—"}</span>
                    {m.endDate && <span className="text-xs text-muted-foreground">ends {fmtDate(m.endDate)}</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge status={m.state} />
                  </td>
                  <td className="hidden px-4 py-2.5 lg:table-cell">
                    {m.lastVisit ? (
                      <span className={daysBetween(m.lastVisit, today) >= 7 ? "text-amber-700" : ""}>{daysBetween(m.lastVisit, today) === 0 ? "Today" : `${daysBetween(m.lastVisit, today)} d ago`}</span>
                    ) : (
                      <span className="text-muted-foreground">Never</span>
                    )}
                  </td>
                  <td className="hidden px-4 py-2.5 text-muted-foreground lg:table-cell">{m.trainerName ?? "—"}</td>
                  <td className="tabular hidden px-4 py-2.5 text-right sm:table-cell">{m.due > 0 ? <span className="font-medium text-red-700">{formatINR(m.due)}</span> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Pagination">
          <span className="text-muted-foreground">
            Page {page} of {pages}
          </span>
          <div className="flex gap-2">
            {page > 1 && (
              <Button asChild variant="outline" size="sm">
                <Link href={qs({ page: String(page - 1) })}>Previous</Link>
              </Button>
            )}
            {page < pages && (
              <Button asChild variant="outline" size="sm">
                <Link href={qs({ page: String(page + 1) })}>Next</Link>
              </Button>
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
