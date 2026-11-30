import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { members } from "@/db/schema";
import { requireMember } from "@/lib/auth";
import { formatPhone } from "@/lib/phone";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { changePasswordAction, logoutAction } from "@/actions/session";

export const metadata: Metadata = { title: "Profile" };

export default async function MemberProfile() {
  const u = await requireMember("/m/profile");
  const db = await getDb();
  const [m] = await db.select().from(members).where(eq(members.id, u.memberId)).limit(1);
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Profile</h1>
      <section className="rounded-2xl border bg-white p-4 text-sm">
        <p className="font-semibold">{m.name}</p>
        <p className="text-muted-foreground">
          {m.code} · {formatPhone(m.phone)}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">To change your details, ask the front desk.</p>
      </section>
      <section className="rounded-2xl border bg-white p-4">
        <h2 className="mb-3 font-semibold">Change PIN / password</h2>
        <ActionForm action={changePasswordAction} resetOnSuccess className="grid gap-3">
          <Field label="Current PIN / password" name="current" type="password" required />
          <Field label="New password (8+ characters)" name="password" type="password" minLength={8} required />
          <Field label="Confirm" name="confirm" type="password" required />
          <SubmitButton>Save</SubmitButton>
        </ActionForm>
      </section>
      <section className="rounded-2xl border bg-white p-4 text-sm">
        <h2 className="font-semibold">Install on your phone</h2>
        <p className="mt-1 text-muted-foreground">Android (Chrome): menu ⋮ → “Add to Home screen”. iPhone (Safari): Share → “Add to Home Screen”. It then opens like an app, already signed in.</p>
      </section>
      <form action={logoutAction}>
        <button className="w-full rounded-2xl border bg-white p-3 text-sm font-medium text-red-700">Sign out</button>
      </form>
    </div>
  );
}
