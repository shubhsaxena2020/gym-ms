"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm, NativeSelect, SubmitButton } from "@/components/form";
import { MemberPicker, type Picked } from "@/components/member-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { checkoutAction } from "@/actions/billing";
import { computeInvoice, type LineInput } from "@/lib/invoice";
import { formatINR, parseRupees } from "@/lib/money";
import { periodEnd } from "@/lib/time";

export type PosPlan = { id: string; name: string; category: string; price: number; registrationFee: number; taxRateBp: number; months: number; days: number; bonusMonths: number; bonusDays: number; sessions: number; description: string };

type Line =
  | { key: number; type: "plan"; planId: string; startDate: string; trainerId: string; discount: string }
  | { key: number; type: "custom"; description: string; price: string; qty: string; taxPct: string; discount: string };

const CAT_LABEL: Record<string, string> = { membership: "Memberships", pt: "Personal training", addon: "Add-ons", class_pack: "Class packs" };

export function Pos({
  plans,
  trainers,
  member,
  defaultStarts,
  billing,
  upgrade,
  maxDiscountPct,
}: {
  plans: PosPlan[];
  trainers: { id: string; name: string }[];
  member: Picked | null;
  defaultStarts: Record<string, string>;
  billing: { inclusive: boolean; gstRegistered: boolean; productTaxBp: number };
  upgrade: { id: string; planName: string; credit: number; price: number } | null;
  maxDiscountPct: number | null;
}) {
  const keyRef = React.useRef(1);
  const first = upgrade ? plans.find((p) => p.category === "membership" && p.price > upgrade.price) : null;
  const [lines, setLines] = React.useState<Line[]>(first ? [{ key: 0, type: "plan", planId: first.id, startDate: "", trainerId: "", discount: "" }] : []);
  const [registration, setRegistration] = React.useState(true);
  const [payAmount, setPayAmount] = React.useState<string | null>(null);
  const [mode, setMode] = React.useState("upi");
  const [picked, setPicked] = React.useState<Picked | null>(member);
  const add = (planId: string) => {
    const p = plans.find((x) => x.id === planId);
    if (!p) return;
    setLines((l) => [...l, { key: keyRef.current++, type: "plan", planId, startDate: "", trainerId: "", discount: "" }]);
  };
  const addCustom = () => setLines((l) => [...l, { key: keyRef.current++, type: "custom", description: "", price: "", qty: "1", taxPct: String(billing.productTaxBp / 100), discount: "" }]);
  const update = (key: number, patch: Partial<Line>) => setLines((l) => l.map((x) => (x.key === key ? ({ ...x, ...patch } as Line) : x)));
  const remove = (key: number) => setLines((l) => l.filter((x) => x.key !== key));

  const hasReg = lines.some((l) => l.type === "plan" && (plans.find((p) => p.id === l.planId)?.registrationFee ?? 0) > 0);
  const computed = React.useMemo(() => {
    const ls: LineInput[] = [];
    let regAdded = false;
    for (const l of lines) {
      if (l.type === "plan") {
        const p = plans.find((x) => x.id === l.planId);
        if (!p) continue;
        let discount = parseRupees(l.discount) ?? 0;
        if (upgrade && l.key === 0) discount += Math.min(upgrade.credit, p.price - discount);
        ls.push({ kind: "membership", description: p.name, qty: 1, unitPrice: p.price, discount: Math.min(discount, p.price), taxRateBp: p.taxRateBp });
        if (registration && p.registrationFee > 0 && p.category === "membership" && !regAdded && !upgrade) {
          ls.push({ kind: "registration", description: "Registration fee", qty: 1, unitPrice: p.registrationFee, discount: 0, taxRateBp: p.taxRateBp });
          regAdded = true;
        }
      } else {
        const price = parseRupees(l.price) ?? 0;
        const qty = Math.max(1, parseInt(l.qty, 10) || 1);
        ls.push({ kind: "product", description: l.description || "Item", qty, unitPrice: price, discount: Math.min(parseRupees(l.discount) ?? 0, price * qty), taxRateBp: Math.round((parseFloat(l.taxPct) || 0) * 100) });
      }
    }
    try {
      return computeInvoice(ls, { inclusive: billing.inclusive, gstRegistered: billing.gstRegistered });
    } catch {
      return null;
    }
  }, [lines, plans, registration, billing, upgrade]);
  const total = computed?.total ?? 0;
  const discretionary = lines.reduce((s, l) => s + (parseRupees(l.discount) ?? 0), 0);
  const overLimit = maxDiscountPct != null && computed && computed.subtotal > 0 && discretionary * 100 > computed.subtotal * maxDiscountPct;
  const pay = payAmount ?? (total / 100).toFixed(total % 100 ? 2 : 0);
  const items = lines.map((l) =>
    l.type === "plan"
      ? { planId: l.planId, startDate: l.startDate, trainerId: l.trainerId, discount: parseRupees(l.discount) ?? 0, upgradeFromId: upgrade && l.key === 0 ? upgrade.id : "" }
      : { discount: parseRupees(l.discount) ?? 0, custom: { description: l.description.trim() || "Item", unitPrice: parseRupees(l.price) ?? 0, qty: Math.max(1, parseInt(l.qty, 10) || 1), taxRateBp: Math.round((parseFloat(l.taxPct) || 0) * 100), kind: "product" as const } },
  );
  const grouped = Object.entries(CAT_LABEL).map(([cat, label]) => ({ label, plans: plans.filter((p) => p.category === cat && (!upgrade || (cat === "membership" && p.price > upgrade.price))) })).filter((g) => g.plans.length);

  return (
    <ActionForm action={checkoutAction} className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
      <input type="hidden" name="items" value={JSON.stringify(items)} />
      <input type="hidden" name="registration" value={registration && hasReg && !upgrade ? "1" : "0"} />
      <div className="space-y-6">
        <section className="rounded-xl border bg-white p-4">
          <Label className="mb-2 block">Member</Label>
          <MemberPicker initial={member} onPick={setPicked} autoFocus={!member} />
          {upgrade && (
            <p className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50 p-2 text-sm text-indigo-900">
              Upgrading from <b>{upgrade.planName}</b>: unused value {formatINR(upgrade.credit)} is credited on the new plan, which starts today.
            </p>
          )}
        </section>

        <section className="rounded-xl border bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Items</h2>
            <div className="flex flex-wrap gap-2">
              <NativeSelect
                aria-label="Add a plan"
                value=""
                onChange={(e) => {
                  add(e.target.value);
                  e.currentTarget.value = "";
                }}
                className="w-56"
                data-testid="add-plan"
              >
                <option value="">+ Add plan / package…</option>
                {grouped.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {formatINR(p.price)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </NativeSelect>
              {!upgrade && (
                <Button type="button" variant="outline" onClick={addCustom}>
                  <Plus /> Other item
                </Button>
              )}
            </div>
          </div>
          {lines.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Add a membership, PT package, add-on or other item.</p>}
          <ul className="space-y-3">
            {lines.map((l) => {
              if (l.type === "custom")
                return (
                  <li key={l.key} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_100px_70px_80px_100px_auto] sm:items-end">
                    <div className="grid gap-1">
                      <Label className="text-xs">Description</Label>
                      <Input value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} placeholder="e.g. Whey protein 1 kg, transfer fee" />
                    </div>
                    <div className="grid gap-1">
                      <Label className="text-xs">Price ₹</Label>
                      <Input value={l.price} onChange={(e) => update(l.key, { price: e.target.value })} inputMode="decimal" />
                    </div>
                    <div className="grid gap-1">
                      <Label className="text-xs">Qty</Label>
                      <Input value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} inputMode="numeric" />
                    </div>
                    <div className="grid gap-1">
                      <Label className="text-xs">GST %</Label>
                      <Input value={l.taxPct} onChange={(e) => update(l.key, { taxPct: e.target.value })} inputMode="decimal" />
                    </div>
                    <div className="grid gap-1">
                      <Label className="text-xs">Discount ₹</Label>
                      <Input value={l.discount} onChange={(e) => update(l.key, { discount: e.target.value })} inputMode="decimal" />
                    </div>
                    <Button type="button" variant="ghost" size="icon" onClick={() => remove(l.key)} aria-label="Remove item">
                      <Trash2 />
                    </Button>
                  </li>
                );
              const p = plans.find((x) => x.id === l.planId)!;
              const start = upgrade && l.key === 0 ? defaultStarts.today : l.startDate || defaultStarts[p.category] || defaultStarts.today;
              const end = p.category === "membership" || p.category === "pt" || p.category === "addon" ? periodEnd(start, p) : null;
              return (
                <li key={l.key} className="rounded-lg border p-3" data-testid="cart-line">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{p.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatINR(p.price)}
                        {p.sessions ? ` · ${p.sessions} sessions` : ""}
                        {end ? ` · ${start} → ${end}` : ""}
                      </p>
                    </div>
                    <Button type="button" variant="ghost" size="icon" onClick={() => remove(l.key)} aria-label="Remove item">
                      <Trash2 />
                    </Button>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    {!(upgrade && l.key === 0) && (
                      <div className="grid gap-1">
                        <Label className="text-xs">Start date</Label>
                        <Input type="date" value={start} onChange={(e) => update(l.key, { startDate: e.target.value })} />
                      </div>
                    )}
                    {p.category === "pt" && (
                      <div className="grid gap-1">
                        <Label className="text-xs">Trainer</Label>
                        <NativeSelect value={l.trainerId} onChange={(e) => update(l.key, { trainerId: e.target.value })} required aria-label="Trainer">
                          <option value="">Choose…</option>
                          {trainers.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                    )}
                    <div className="grid gap-1">
                      <Label className="text-xs">Discount ₹</Label>
                      <Input value={l.discount} onChange={(e) => update(l.key, { discount: e.target.value })} inputMode="decimal" placeholder="0" data-testid="line-discount" />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          {hasReg && !upgrade && (
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={registration} onChange={(e) => setRegistration(e.target.checked)} /> Charge one-time registration fee
            </label>
          )}
          {discretionary > 0 && (
            <div className="mt-3 grid gap-1">
              <Label htmlFor="discountReason" className="text-xs">
                Discount reason (required)
              </Label>
              <Input id="discountReason" name="discountReason" placeholder="e.g. Referral offer, student ID" required />
              {overLimit && <p className="text-xs text-red-600">Above your {maxDiscountPct}% discount limit — a manager must approve.</p>}
            </div>
          )}
          <div className="mt-3 grid gap-1">
            <Label htmlFor="notes" className="text-xs">
              Invoice note (optional)
            </Label>
            <Input id="notes" name="notes" />
          </div>
        </section>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <section className="rounded-xl border bg-white p-4" aria-label="Totals">
          <h2 className="mb-3 text-sm font-semibold">Summary</h2>
          <dl className="tabular space-y-1.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd>{formatINR(computed?.subtotal ?? 0)}</dd>
            </div>
            {(computed?.discount ?? 0) > 0 && (
              <div className="flex justify-between text-emerald-700">
                <dt>Discount{upgrade ? " & upgrade credit" : ""}</dt>
                <dd>−{formatINR(computed!.discount)}</dd>
              </div>
            )}
            {billing.gstRegistered && (
              <>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Taxable value</dt>
                  <dd>{formatINR(computed?.taxable ?? 0)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">CGST</dt>
                  <dd>{formatINR(computed?.cgst ?? 0)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">SGST</dt>
                  <dd>{formatINR(computed?.sgst ?? 0)}</dd>
                </div>
              </>
            )}
            <div className="flex justify-between border-t pt-2 text-base font-semibold">
              <dt>Total</dt>
              <dd data-testid="pos-total">{formatINR(total)}</dd>
            </div>
          </dl>
          {billing.gstRegistered && <p className="mt-1.5 text-xs text-muted-foreground">{billing.inclusive ? "Prices include GST." : "GST added on top of prices."}</p>}
        </section>
        <section className="rounded-xl border bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold">Payment now</h2>
          <div className="grid gap-3">
            <div className="grid gap-1">
              <Label htmlFor="payAmount" className="text-xs">
                Amount received ₹ (0 = collect later)
              </Label>
              <Input id="payAmount" name="payAmount" value={pay} onChange={(e) => setPayAmount(e.target.value)} inputMode="decimal" data-testid="pay-amount" />
            </div>
            <input type="hidden" name="payMode" value={mode} />
            <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Payment mode">
              {["upi", "cash", "card", "bank"].map((m) => (
                <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={`rounded-lg border py-1.5 text-xs font-semibold uppercase ${mode === m ? "border-zinc-900 bg-zinc-900 text-white" : "bg-white hover:bg-zinc-50"}`}>
                  {m}
                </button>
              ))}
            </div>
            {(mode === "upi" || mode === "card" || mode === "bank") && (
              <div className="grid gap-1">
                <Label htmlFor="payRef" className="text-xs">
                  {mode === "upi" ? "UPI transaction ID (optional)" : "Reference (optional)"}
                </Label>
                <Input id="payRef" name="payRef" placeholder={mode === "upi" ? "e.g. 432112345678" : ""} />
              </div>
            )}
          </div>
        </section>
        <SubmitButton className="h-10 w-full" disabled={!picked || lines.length === 0 || !computed || Boolean(overLimit)} pendingText="Creating invoice…" data-testid="checkout">
          Create invoice {Number(pay) > 0 ? "& record payment" : ""}
        </SubmitButton>
      </aside>
    </ActionForm>
  );
}
