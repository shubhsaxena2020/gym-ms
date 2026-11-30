import type { Metadata } from "next";
import Link from "next/link";
import { asc } from "drizzle-orm";
import { getDb } from "@/db";
import { branches, plans } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { ActionForm, Field, SelectField, SubmitButton, TextField } from "@/components/form";
import { PageHeader, Section, StatusBadge } from "@/components/kit";
import { saveBranchAction, savePlanAction, saveSettingsAction } from "@/actions/admin";
import { TEMPLATE_LABEL, TEMPLATE_KEYS } from "@/server/whatsapp";

export const metadata: Metadata = { title: "Settings" };

const TABS = [
  ["gym", "Gym & branding"],
  ["plans", "Plans & packages"],
  ["billing", "Billing & GST"],
  ["rules", "Rules"],
  ["branches", "Branches"],
  ["whatsapp", "WhatsApp templates"],
  ["ai", "AI"],
  ["expenses", "Expense categories"],
] as const;

function Check({ name, label, checked, hint }: { name: string; label: string; checked: boolean; hint?: string }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-0.5" />
      <span>
        {label}
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requirePage("settings.plans");
  const sp = await searchParams;
  const owner = can(user.role, "settings.manage");
  const tabs = TABS.filter(([k]) => owner || k === "plans");
  const tab = tabs.some(([k]) => k === sp.tab) ? sp.tab! : tabs[0][0];
  const db = await getDb();
  const [cfg, planRows, branchRows] = await Promise.all([getSettings(db, ["gym", "billing", "rules", "whatsapp", "ai", "expenseCategories"]), db.select().from(plans).orderBy(asc(plans.sort), asc(plans.name)), db.select().from(branches).orderBy(asc(branches.name))]);
  const key = (k: string) => <input type="hidden" name="_key" value={k} />;
  return (
    <div className="max-w-5xl">
      <PageHeader title="Settings" description="Everything gym-specific is configurable here, so the same system works for any gym." />
      <nav className="mb-6 flex gap-1 overflow-x-auto border-b" aria-label="Settings sections">
        {tabs.map(([k, label]) => (
          <Link key={k} href={`?tab=${k}`} aria-current={tab === k ? "page" : undefined} className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium ${tab === k ? "border-[var(--brand)] text-zinc-900" : "border-transparent text-muted-foreground hover:text-zinc-900"}`}>
            {label}
          </Link>
        ))}
      </nav>

      {tab === "gym" && (
        <Section title="Gym & branding">
          <ActionForm action={saveSettingsAction} className="grid gap-4 sm:grid-cols-2">
            {key("gym")}
            <Field label="Gym name" name="name" defaultValue={cfg.gym.name} required />
            <Field label="Short name (menus, messages)" name="shortName" defaultValue={cfg.gym.shortName} required />
            <Field label="Tagline" name="tagline" defaultValue={cfg.gym.tagline} className="sm:col-span-2" />
            <Field label="Primary colour" name="primaryColor" type="color" defaultValue={cfg.gym.primaryColor} />
            <Field label="Accent colour" name="accentColor" type="color" defaultValue={cfg.gym.accentColor} />
            <Field label="Phone" name="phone" defaultValue={cfg.gym.phone} />
            <Field label="Email" name="email" defaultValue={cfg.gym.email} />
            <Field label="Website" name="website" defaultValue={cfg.gym.website} />
            <Field label="Member code prefix" name="codePrefix" defaultValue={cfg.gym.codePrefix} hint="e.g. FBC → FBC-0042" />
            <TextField label="Address" name="address" defaultValue={cfg.gym.address} rows={2} className="sm:col-span-2" />
            <SubmitButton className="sm:col-span-2 sm:justify-self-start">Save</SubmitButton>
          </ActionForm>
        </Section>
      )}

      {tab === "plans" && (
        <div className="space-y-4">
          {planRows.map((p) => (
            <Section key={p.id} title={<span className="flex items-center gap-2">{p.name} {!p.active && <StatusBadge status="cancelled" label="inactive" />}</span>} description={`${formatINR(p.price)} · ${p.category}`}>
              <PlanForm p={p} />
            </Section>
          ))}
          <Section title="Add a plan or package">
            <PlanForm />
          </Section>
        </div>
      )}

      {tab === "billing" && (
        <Section title="Billing & GST" description="Gym services are SAC 999723. GST 2.0 (from 22 Sep 2025) reportedly moved gym services to 5% without ITC; older guides say 18%. Confirm with your CA, then set each plan's rate.">
          <ActionForm action={saveSettingsAction} className="grid gap-4 sm:grid-cols-2">
            {key("billing")}
            <Check name="gstRegistered" label="GST registered (issue tax invoices)" checked={cfg.billing.gstRegistered} hint="Off = bill of supply, no GST lines" />
            <Check name="pricesIncludeTax" label="Plan prices include GST" checked={cfg.billing.pricesIncludeTax} hint="Typical for gyms: the member pays the listed price" />
            <Field label="GSTIN" name="gstin" defaultValue={cfg.billing.gstin} />
            <Field label="Legal name on invoices" name="legalName" defaultValue={cfg.billing.legalName} />
            <Field label="State code (place of supply)" name="stateCode" defaultValue={cfg.billing.stateCode} hint="UP = 09" />
            <Field label="UPI ID shown on invoices" name="upiId" defaultValue={cfg.billing.upiId} />
            <Field label="Invoice prefix" name="invoicePrefix" defaultValue={cfg.billing.invoicePrefix} hint="FBC → FBC/2026-27/0001" />
            <Field label="Receipt prefix" name="receiptPrefix" defaultValue={cfg.billing.receiptPrefix} />
            <Field label="Front-desk max discount %" name="deskMaxDiscountPct" type="number" defaultValue={cfg.billing.deskMaxDiscountPct} />
            <Field label="Default GST % for products" name="productTaxRateBp" type="number" step="0.01" defaultValue={cfg.billing.productTaxRateBp / 100} />
            <TextField label="Invoice footer" name="invoiceFooter" defaultValue={cfg.billing.invoiceFooter} rows={2} className="sm:col-span-2" />
            <SubmitButton className="sm:col-span-2 sm:justify-self-start">Save</SubmitButton>
          </ActionForm>
        </Section>
      )}

      {tab === "rules" && (
        <Section title="Membership & class rules">
          <ActionForm action={saveSettingsAction} className="grid gap-4 sm:grid-cols-2">
            {key("rules")}
            <Field label="Minimum freeze length (days)" name="minFreezeDays" type="number" defaultValue={cfg.rules.minFreezeDays} hint="Freeze allowance per plan is set on each plan" />
            <Field label="Freeze fee ₹ (charge from Billing)" name="freezeFee" defaultValue={cfg.rules.freezeFee / 100} />
            <Check name="allowTransfers" label="Allow membership transfers" checked={cfg.rules.allowTransfers} hint="Only plans marked transferable" />
            <Field label="Transfer fee ₹" name="transferFee" defaultValue={cfg.rules.transferFee / 100} />
            <Check name="blockCheckinWithoutMembership" label="Block check-in without an active membership" checked={cfg.rules.blockCheckinWithoutMembership} hint="Managers can override with a reason" />
            <Field label="Grace period after expiry (days)" name="gracePeriodDays" type="number" defaultValue={cfg.rules.gracePeriodDays} />
            <Field label="Renewal reminder window (days)" name="renewalReminderDays" type="number" defaultValue={cfg.rules.renewalReminderDays} />
            <Field label="Inactive alert after (days without visit)" name="inactiveAlertDays" type="number" defaultValue={cfg.rules.inactiveAlertDays} />
            <Field label="Members can book classes up to (days ahead)" name="classBookingWindowDays" type="number" defaultValue={cfg.rules.classBookingWindowDays} />
            <Field label="Members can cancel up to (hours before)" name="classCancelCutoffHours" type="number" defaultValue={cfg.rules.classCancelCutoffHours} />
            <SubmitButton className="sm:col-span-2 sm:justify-self-start">Save</SubmitButton>
          </ActionForm>
        </Section>
      )}

      {tab === "branches" && (
        <div className="space-y-4">
          {[...branchRows, null].map((b, i) => (
            <Section key={b?.id ?? `new-${i}`} title={b ? b.name : "Add a branch"}>
              <ActionForm action={saveBranchAction} resetOnSuccess={!b} className="grid items-end gap-3 sm:grid-cols-3">
                <input type="hidden" name="id" value={b?.id ?? ""} />
                <Field label="Name" name="name" defaultValue={b?.name} required />
                <Field label="Code" name="code" defaultValue={b?.code} />
                <Field label="Phone" name="phone" defaultValue={b?.phone} />
                <Field label="Address" name="address" defaultValue={b?.address} className="sm:col-span-2" />
                <Field label="GSTIN (if different)" name="gstin" defaultValue={b?.gstin} />
                <Field label="Floor capacity" name="capacity" type="number" defaultValue={b?.capacity ?? 80} />
                <Field label="Opening hours" name="openHours" defaultValue={b?.openHours} className="sm:col-span-2" />
                {b && <input type="hidden" name="active" value={b.active ? "on" : "off"} />}
                <SubmitButton variant="outline">{b ? "Save" : "Add branch"}</SubmitButton>
              </ActionForm>
            </Section>
          ))}
        </div>
      )}

      {tab === "whatsapp" && (
        <Section title="WhatsApp templates" description="Placeholders: {name} {gym} {plan} {end} {days} {due} {invoice} {code}. Messages open in WhatsApp (free click-to-chat); staff press send.">
          <ActionForm action={saveSettingsAction} className="grid gap-4">
            {key("whatsapp")}
            {TEMPLATE_KEYS.map((k) => (
              <TextField key={k} label={TEMPLATE_LABEL[k]} name={k} defaultValue={cfg.whatsapp[k]} rows={2} />
            ))}
            <SubmitButton className="justify-self-start">Save</SubmitButton>
          </ActionForm>
        </Section>
      )}

      {tab === "ai" && (
        <Section title="AI features" description="All AI output is a draft a person reviews. Without AI credits, every feature falls back to built-in rules and templates.">
          <ActionForm action={saveSettingsAction} className="grid gap-3">
            {key("ai")}
            <Check name="enabled" label="Enable AI (master switch)" checked={cfg.ai.enabled} />
            <Check name="planDrafts" label="Workout & diet plan drafts" checked={cfg.ai.planDrafts} />
            <Check name="messageDrafts" label="WhatsApp message drafts" checked={cfg.ai.messageDrafts} />
            <Check name="analytics" label='"Ask your gym data" answers' checked={cfg.ai.analytics} />
            <p className="text-xs text-muted-foreground">Churn-risk and lead scores are explainable rules and always on.</p>
            <SubmitButton className="justify-self-start">Save</SubmitButton>
          </ActionForm>
        </Section>
      )}

      {tab === "expenses" && (
        <Section title="Expense categories" description="One per line">
          <ActionForm action={saveSettingsAction} className="grid gap-3">
            {key("expenseCategories")}
            <TextField label="Categories" name="list" defaultValue={cfg.expenseCategories.join("\n")} rows={12} />
            <SubmitButton className="justify-self-start">Save</SubmitButton>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}

function PlanForm({ p }: { p?: typeof plans.$inferSelect }) {
  return (
    <ActionForm action={savePlanAction} resetOnSuccess={!p} className="grid items-end gap-3 sm:grid-cols-4 lg:grid-cols-6">
      <input type="hidden" name="id" value={p?.id ?? ""} />
      <Field label="Name" name="name" defaultValue={p?.name} required className="sm:col-span-2" />
      <SelectField label="Type" name="category" defaultValue={p?.category ?? "membership"} options={[{ value: "membership", label: "Membership" }, { value: "pt", label: "PT package" }, { value: "addon", label: "Add-on" }, { value: "class_pack", label: "Class pack" }]} />
      <Field label="Price ₹" name="price" defaultValue={p ? p.price / 100 : ""} required />
      <Field label="Registration fee ₹" name="registrationFee" defaultValue={p ? p.registrationFee / 100 : 0} />
      <Field label="GST %" name="taxRate" type="number" step="0.01" defaultValue={p ? p.taxRateBp / 100 : 5} />
      <Field label="Months" name="months" type="number" min={0} defaultValue={p?.months ?? 1} />
      <Field label="Days" name="days" type="number" min={0} defaultValue={p?.days ?? 0} />
      <Field label="Bonus months" name="bonusMonths" type="number" min={0} defaultValue={p?.bonusMonths ?? 0} />
      <Field label="Bonus days" name="bonusDays" type="number" min={0} defaultValue={p?.bonusDays ?? 0} />
      <Field label="PT sessions" name="sessions" type="number" min={0} defaultValue={p?.sessions ?? 0} />
      <Field label="SAC" name="sac" defaultValue={p?.sac ?? "999723"} />
      <Field label="Freeze days allowed" name="freezeDays" type="number" min={0} defaultValue={p?.freezeDays ?? 0} />
      <Field label="Freezes allowed" name="freezeCount" type="number" min={0} defaultValue={p?.freezeCount ?? 0} />
      <Field label="Sort order" name="sort" type="number" defaultValue={p?.sort ?? 50} />
      <Field label="Description" name="description" defaultValue={p?.description} className="sm:col-span-3" />
      <label className="flex h-8 items-center gap-2 text-sm">
        <input type="checkbox" name="transferable" defaultChecked={p?.transferable} /> Transferable
      </label>
      <label className="flex h-8 items-center gap-2 text-sm">
        <input type="hidden" name="active" value="off" />
        <input type="checkbox" name="active" defaultChecked={p?.active ?? true} /> Active (sellable)
      </label>
      <SubmitButton variant={p ? "outline" : "default"}>{p ? "Save" : "Add plan"}</SubmitButton>
    </ActionForm>
  );
}
