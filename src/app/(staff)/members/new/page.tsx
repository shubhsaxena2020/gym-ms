import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { branches } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/kit";
import { MemberForm } from "@/components/member-form";
import { createMemberAction } from "@/actions/members";
import { trainersList } from "@/server/members";

export const metadata: Metadata = { title: "New member" };

export default async function NewMemberPage() {
  const user = await requirePage("members.edit");
  const db = await getDb();
  const [b, t] = await Promise.all([db.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.active, true)).orderBy(asc(branches.name)), trainersList(db)]);
  return (
    <div className="max-w-5xl">
      <PageHeader title="New member" description="Register the member, then sell a plan on the next screen." back={{ href: "/members", label: "Members" }} />
      <MemberForm action={createMemberAction} branches={user.branchId ? [] : b} trainers={t} canMedical={can(user.role, "members.medical")} submitLabel="Save & continue to billing" />
    </div>
  );
}
