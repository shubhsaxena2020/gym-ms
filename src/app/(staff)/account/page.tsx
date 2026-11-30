import type { Metadata } from "next";
import { requirePage } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/permissions";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { KV, PageHeader, Section } from "@/components/kit";
import { changePasswordAction } from "@/actions/session";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage() {
  const user = await requirePage();
  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="My account" />
      <Section title="Profile">
        <KV items={[["Name", user.name], ["Role", ROLE_LABEL[user.role]], ["Email", user.email ?? ""], ["Mobile", user.phone ?? ""]]} />
      </Section>
      <Section title="Change password" description="Changing your password signs you out on other devices.">
        <ActionForm action={changePasswordAction} resetOnSuccess className="grid gap-3">
          <Field label="Current password" name="current" type="password" autoComplete="current-password" required />
          <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={8} required hint="At least 8 characters" />
          <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" required />
          <SubmitButton className="justify-self-start">Change password</SubmitButton>
        </ActionForm>
      </Section>
    </div>
  );
}
