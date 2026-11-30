"use client";

import * as React from "react";
import { useActionState } from "react";
import { Copy, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { NativeSelect, SubmitButton } from "@/components/form";
import { MemberPicker, type Picked } from "@/components/member-picker";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { draftMessageAction } from "@/actions/ai";
import type { ActionState } from "@/lib/action";

export function MessageDrafter({ aiOk, aiReason, gym }: { aiOk: boolean; aiReason: string; gym: string }) {
  const [state, action] = useActionState(draftMessageAction, {} as ActionState);
  const [edit, setEdit] = React.useState<{ for: ActionState; text: string } | null>(null);
  const draft = (state.data as { text?: string } | undefined)?.text ?? "";
  const text = edit && edit.for === state ? edit.text : draft;
  const setText = (t: string) => setEdit({ for: state, text: t });
  const [member, setMember] = React.useState<Picked | null>(null);
  React.useEffect(() => {
    if (state.message) (state.ok ? toast.info : toast.error)(state.message);
    if (state.error) toast.error(state.error);
  }, [state]);
  const personal = member ? text.replace(/\{name\}/g, member.name.split(" ")[0]) : text;
  return (
    <section className="rounded-xl border bg-white p-4">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">
        <Sparkles className="size-4 text-violet-600" /> Draft a message
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">{aiOk ? "AI writes a draft; you edit and send it." : aiReason || "Template drafts only."} No member data is sent to AI.</p>
      <form action={action} className="mt-3 grid gap-2">
        <NativeSelect name="purpose" aria-label="Purpose">
          <option value="renewal">Renewal reminder</option>
          <option value="winback">Win back expired member</option>
          <option value="dues">Payment reminder</option>
          <option value="inactive">Haven&apos;t seen you</option>
          <option value="offer">Offer announcement</option>
          <option value="festival">Festival greeting</option>
        </NativeSelect>
        <NativeSelect name="tone" aria-label="Tone">
          <option value="friendly">Friendly</option>
          <option value="energetic">Energetic</option>
          <option value="formal">Formal</option>
        </NativeSelect>
        <Input name="context" placeholder={`Context, e.g. "Diwali offer: 15% off yearly at ${gym}"`} />
        <SubmitButton variant="outline" pendingText="Drafting…">
          Draft
        </SubmitButton>
      </form>
      {text && (
        <div className="mt-3 grid gap-2">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} aria-label="Draft message" data-testid="draft-text" />
          <MemberPicker onPick={setMember} placeholder="Send to member…" />
          <div className="flex gap-2">
            <button type="button" className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium" onClick={() => navigator.clipboard.writeText(personal).then(() => toast.success("Copied"))}>
              <Copy className="size-3.5" /> Copy
            </button>
            {member && (
              <a href={`/api/wa?member=${member.id}&template=renewal&text=${encodeURIComponent(personal)}`} target="_blank" rel="noopener" className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800">
                Open in WhatsApp
              </a>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
