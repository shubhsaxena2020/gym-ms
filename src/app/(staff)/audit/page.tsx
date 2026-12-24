import type { Metadata } from "next";
import { desc, ilike } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLog } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { fmtDateTime } from "@/lib/time";
import { PageHeader } from "@/components/kit";
import { Input } from "@/components/ui/input";

export const metadata: Metadata = { title: "Audit log" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requirePage("audit.view");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 40).replace(/[%_]/g, "");
  const db = await getDb();
  const rows = await db.select().from(auditLog).where(q ? ilike(auditLog.action, `%${q}%`) : undefined).orderBy(desc(auditLog.at)).limit(300);
  return (
    <div>
      <PageHeader title="Audit log" description="Logins, money, membership, settings and staff changes, document views, exports and AI calls. Append-only; no personal details stored in entries." />
      <form className="mb-4 max-w-sm">
        <Input name="q" defaultValue={q} placeholder="Filter by action, e.g. invoice, login, refund" aria-label="Filter" />
      </form>
      <div className="overflow-x-auto rounded-xl border bg-white" role="region" aria-label="Audit log table" tabIndex={0}>
        <table className="w-full text-sm" data-testid="audit-table">
          <thead className="border-b bg-zinc-50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2">When</th>
              <th className="px-4 py-2">Who</th>
              <th className="px-4 py-2">Action</th>
              <th className="hidden px-4 py-2 md:table-cell">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-2 whitespace-nowrap text-muted-foreground">{fmtDateTime(r.at)}</td>
                <td className="px-4 py-2">{r.userName || "system"}</td>
                <td className="px-4 py-2 font-mono text-xs">{r.action}</td>
                <td className="hidden max-w-md truncate px-4 py-2 font-mono text-xs text-muted-foreground md:table-cell">
                  {r.entity ? `${r.entity}:${r.entityId.slice(0, 8)} ` : ""}
                  {Object.keys(r.details as object).length ? JSON.stringify(r.details) : ""}
                  {r.ip ? ` · ${r.ip}` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
