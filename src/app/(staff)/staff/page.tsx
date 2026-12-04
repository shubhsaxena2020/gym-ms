import type { Metadata } from "next";
import { asc, eq, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { branches, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/permissions";
import { formatPhone } from "@/lib/phone";
import { fmtDateTime } from "@/lib/time";
import { ActionForm, Field, InlineAction, SelectField, SubmitButton } from "@/components/form";
import { PageHeader, Section, StatusBadge } from "@/components/kit";
import { saveStaffAction, staffStatusAction } from "@/actions/admin";
import { PERMISSIONS } from "@/lib/permissions";

export const metadata: Metadata = { title: "Staff & roles" };

const ROLES = ["owner", "manager", "front_desk", "trainer"] as const;

export default async function StaffPage() {
  const me = await requirePage("staff.manage");
  const db = await getDb();
  const [list, br] = await Promise.all([db.select().from(users).where(ne(users.role, "member")).orderBy(asc(users.role), asc(users.name)), db.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.active, true))]);
  const bn = new Map(br.map((b) => [b.id, b.name]));
  const roleOptions = ROLES.filter((r) => me.role === "owner" || r !== "owner").map((r) => ({ value: r, label: ROLE_LABEL[r] }));
  const branchOptions = [{ value: "", label: "All branches" }, ...br.map((b) => ({ value: b.id, label: b.name }))];
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Staff & roles" description="Each person gets their own login. Deactivating someone signs them out everywhere." />
      <Section title={`Team (${list.length})`}>
        <ul className="divide-y" data-testid="staff-list">
          {list.map((u) => (
            <li key={u.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
              <details className="min-w-0 flex-1">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-medium">{u.name}</span> <StatusBadge status={u.active ? "active" : "cancelled"} label={ROLE_LABEL[u.role]} />
                    <span className="block text-xs text-muted-foreground">
                      {u.email} · {formatPhone(u.phone)} · {u.branchId ? bn.get(u.branchId) : "All branches"}
                      {u.role === "trainer" ? ` · PT commission ${u.commissionPct}%` : ""} · last login {u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "never"}
                    </span>
                  </span>
                </summary>
                {(u.role !== "owner" || me.role === "owner") && (
                  <ActionForm action={saveStaffAction} className="mt-3 grid items-end gap-3 rounded-lg bg-zinc-50 p-3 sm:grid-cols-3 lg:grid-cols-6">
                    <input type="hidden" name="id" value={u.id} />
                    <Field label="Name" name="name" defaultValue={u.name} required />
                    <Field label="Email" name="email" defaultValue={u.email ?? ""} required />
                    <Field label="Mobile" name="phone" defaultValue={u.phone ?? ""} required />
                    <SelectField label="Role" name="role" defaultValue={u.role} options={roleOptions} />
                    <SelectField label="Branch" name="branchId" defaultValue={u.branchId ?? ""} options={branchOptions} />
                    <Field label="PT commission %" name="commissionPct" type="number" min={0} max={100} defaultValue={u.commissionPct} />
                    <Field label="Specialties" name="specialties" defaultValue={u.specialties} className="sm:col-span-2" />
                    <SubmitButton variant="outline">Save</SubmitButton>
                  </ActionForm>
                )}
              </details>
              {u.id !== me.id && (u.role !== "owner" || me.role === "owner") && (
                <span className="flex gap-1.5">
                  <InlineAction action={staffStatusAction} fields={{ id: u.id, op: "reset" }} label="Reset password" confirm="Generate a new temporary password?" />
                  <InlineAction action={staffStatusAction} fields={{ id: u.id, op: u.active ? "deactivate" : "activate" }} label={u.active ? "Deactivate" : "Activate"} variant={u.active ? "ghost" : "outline"} confirm={u.active ? "Deactivate and sign out this person?" : undefined} />
                </span>
              )}
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Add staff member">
        <ActionForm action={saveStaffAction} resetOnSuccess toastOnSuccess={false} className="grid items-end gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Field label="Name" name="name" required />
          <Field label="Email (login)" name="email" type="email" required />
          <Field label="Mobile" name="phone" required />
          <SelectField label="Role" name="role" defaultValue="front_desk" options={roleOptions} />
          <SelectField label="Branch" name="branchId" options={branchOptions} />
          <Field label="PT commission %" name="commissionPct" type="number" min={0} max={100} defaultValue={50} hint="Trainers only" />
          <SubmitButton className="sm:col-span-3 lg:col-span-6 lg:justify-self-start">Create login</SubmitButton>
        </ActionForm>
      </Section>
      <Section title="What each role can do">
        <div className="overflow-x-auto" role="region" aria-label="Role permissions" tabIndex={0}>
          <table className="w-full text-xs">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1">Permission</th>
                {ROLES.map((r) => (
                  <th key={r} className="px-2 text-center">
                    {ROLE_LABEL[r]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {Object.entries(PERMISSIONS)
                .filter(([k]) => k !== "portal")
                .map(([k, roles]) => (
                  <tr key={k}>
                    <td className="py-1 font-mono">{k}</td>
                    {ROLES.map((r) => (
                      <td key={r} className="text-center">
                        {(roles as readonly string[]).includes(r) ? "✓" : "·"}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
