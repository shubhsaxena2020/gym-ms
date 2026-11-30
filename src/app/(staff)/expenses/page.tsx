import type { Metadata } from "next";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { expenses, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { addDays, fmtDate, todayIST } from "@/lib/time";
import { ActionForm, Field, InlineAction, SelectField, SubmitButton } from "@/components/form";
import { Money, PageHeader, Section, StatCard } from "@/components/kit";
import { addExpenseAction, deleteExpenseAction } from "@/actions/admin";
import { getSetting } from "@/lib/settings";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesPage() {
  const user = await requirePage("expenses.add");
  const db = await getDb();
  const today = todayIST();
  const branchId = await activeBranch(user);
  const canView = can(user.role, "expenses.view");
  const monthStart = today.slice(0, 8) + "01";
  const [cats, rows, [month]] = await Promise.all([
    getSetting(db, "expenseCategories"),
    db
      .select({ e: expenses, by: users.name })
      .from(expenses)
      .leftJoin(users, eq(users.id, expenses.createdBy))
      .where(and(gte(expenses.date, canView ? addDays(today, -90) : today), branchId ? eq(expenses.branchId, branchId) : undefined, canView ? undefined : eq(expenses.createdBy, user.id)))
      .orderBy(desc(expenses.date), desc(expenses.createdAt))
      .limit(300),
    db.select({ total: sql<number>`coalesce(sum(${expenses.amount}),0)` }).from(expenses).where(and(gte(expenses.date, monthStart), branchId ? eq(expenses.branchId, branchId) : undefined)),
  ]);
  return (
    <div className="max-w-5xl">
      <PageHeader title="Expenses" description={canView ? "Last 90 days" : "Record petty-cash and other expenses"} />
      {canView && (
        <div className="mb-6 grid grid-cols-2 gap-3">
          <StatCard label="This month" value={formatINR(Number(month.total))} />
          <StatCard label="Entries (90 days)" value={rows.length} />
        </div>
      )}
      <Section title="Add expense" className="mb-6">
        <ActionForm action={addExpenseAction} resetOnSuccess className="grid items-end gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Field label="Date" name="date" type="date" defaultValue={today} max={today} required />
          <SelectField label="Category" name="category" options={cats.map((c) => ({ value: c, label: c }))} />
          <Field label="Amount ₹" name="amount" inputMode="decimal" required />
          <SelectField label="Paid by" name="mode" options={["cash", "upi", "card", "bank", "cheque"].map((m) => ({ value: m, label: m.toUpperCase() }))} />
          <Field label="Vendor" name="vendor" />
          <Field label="Note" name="note" />
          <SubmitButton className="sm:col-span-3 lg:col-span-6 lg:justify-self-start">Save expense</SubmitButton>
        </ActionForm>
      </Section>
      <Section title="Recent expenses">
        <table className="w-full text-sm" data-testid="expenses-table">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1.5">Date</th>
              <th>Category</th>
              <th className="hidden sm:table-cell">Vendor / note</th>
              <th className="text-right">Amount</th>
              {canView && <th />}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map(({ e, by }) => (
              <tr key={e.id}>
                <td className="py-2">{fmtDate(e.date)}</td>
                <td>{e.category}</td>
                <td className="hidden text-muted-foreground sm:table-cell">
                  {[e.vendor, e.note].filter(Boolean).join(" · ")} {by ? <span className="text-xs">({by})</span> : null}
                </td>
                <td className="text-right">
                  <Money paise={e.amount} />
                </td>
                {canView && (
                  <td className="text-right">
                    <InlineAction action={deleteExpenseAction} fields={{ id: e.id }} label="Delete" variant="ghost" confirm="Delete this expense?" />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </div>
  );
}
