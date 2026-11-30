import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { branches, members } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/kit";
import { MemberForm } from "@/components/member-form";
import { updateMemberAction } from "@/actions/members";
import { trainersList } from "@/server/members";

export const metadata: Metadata = { title: "Edit member" };

export default async function EditMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("members.edit");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [[m], b, t] = await Promise.all([db.select().from(members).where(eq(members.id, id)).limit(1), db.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.active, true)).orderBy(asc(branches.name)), trainersList(db)]);
  if (!m || m.deletedAt) notFound();
  const canMedical = can(user.role, "members.medical");
  const [ref] = m.referredBy ? await db.select({ id: members.id, name: members.name, code: members.code, phone: members.phone }).from(members).where(eq(members.id, m.referredBy)).limit(1) : [];
  return (
    <div className="max-w-5xl">
      <PageHeader title={`Edit ${m.name}`} back={{ href: `/members/${m.id}`, label: m.name }} />
      <MemberForm action={updateMemberAction} member={{ ...m, medicalNotes: canMedical ? m.medicalNotes : "" }} branches={user.branchId ? [] : b} trainers={t} canMedical={canMedical} submitLabel="Save changes" referrer={ref ?? null} />
    </div>
  );
}
