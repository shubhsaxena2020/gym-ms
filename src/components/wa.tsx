import { MessageCircle } from "lucide-react";

/** Opens WhatsApp via /api/wa (template filled + logged server-side). */
export function WaButton({ member, lead, template, label = "WhatsApp", text }: { member?: string; lead?: string; template: string; label?: string; text?: string }) {
  const q = new URLSearchParams({ template });
  if (member) q.set("member", member);
  if (lead) q.set("lead", lead);
  if (text) q.set("text", text);
  return (
    <a
      href={`/api/wa?${q.toString()}`}
      target="_blank"
      rel="noopener"
      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
      data-testid="wa-link"
    >
      <MessageCircle className="size-3.5" aria-hidden /> {label}
    </a>
  );
}
