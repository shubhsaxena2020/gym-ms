import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatINR } from "@/lib/money";

export function PageHeader({ title, description, actions, back }: { title: string; description?: React.ReactNode; actions?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-1 inline-block text-sm text-muted-foreground hover:text-foreground">
            ← {back.label}
          </Link>
        )}
        <h1 className="truncate text-2xl font-semibold tracking-tight text-zinc-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Section({ title, description, actions, children, className, bodyClassName }: { title?: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn("rounded-xl border bg-white shadow-xs", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div>
            {title && <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>}
            {description && <p className="text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function StatCard({ label, value, sub, icon: Icon, href, tone = "default", testId }: { label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: LucideIcon; href?: string; tone?: "default" | "warn" | "good" | "bad"; testId?: string }) {
  const body = (
    <div className={cn("group h-full rounded-xl border bg-white p-4 shadow-xs transition", href && "hover:border-zinc-300 hover:shadow-sm")} data-testid={testId}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
        {Icon && (
          <span className={cn("flex size-8 items-center justify-center rounded-lg", tone === "warn" ? "bg-amber-50 text-amber-700" : tone === "good" ? "bg-emerald-50 text-emerald-700" : tone === "bad" ? "bg-red-50 text-red-700" : "bg-zinc-100 text-zinc-700")}>
            <Icon className="size-4" aria-hidden />
          </span>
        )}
      </div>
      <p className="tabular mt-2 text-2xl font-semibold tracking-tight text-zinc-900">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
  return href ? (
    <Link href={href} className="block focus-visible:outline-none">
      {body}
    </Link>
  ) : (
    body
  );
}

export function EmptyState({ title, description, action, icon: Icon }: { title: string; description?: string; action?: React.ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-white/60 px-6 py-10 text-center">
      {Icon && <Icon className="mb-2 size-8 text-zinc-400" aria-hidden />}
      <p className="text-sm font-medium text-zinc-800">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const TONES: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  paid: "bg-emerald-50 text-emerald-700 border-emerald-200",
  booked: "bg-emerald-50 text-emerald-700 border-emerald-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  attended: "bg-emerald-50 text-emerald-700 border-emerald-200",
  won: "bg-emerald-50 text-emerald-700 border-emerald-200",
  ok: "bg-emerald-50 text-emerald-700 border-emerald-200",
  low: "bg-emerald-50 text-emerald-700 border-emerald-200",
  hot: "bg-red-50 text-red-700 border-red-200",
  expiring: "bg-amber-50 text-amber-800 border-amber-200",
  partial: "bg-amber-50 text-amber-800 border-amber-200",
  waitlist: "bg-amber-50 text-amber-800 border-amber-200",
  medium: "bg-amber-50 text-amber-800 border-amber-200",
  warm: "bg-amber-50 text-amber-800 border-amber-200",
  trial: "bg-violet-50 text-violet-700 border-violet-200",
  negotiation: "bg-indigo-50 text-indigo-700 border-indigo-200",
  contacted: "bg-sky-50 text-sky-700 border-sky-200",
  new: "bg-sky-50 text-sky-700 border-sky-200",
  scheduled: "bg-sky-50 text-sky-700 border-sky-200",
  upcoming: "bg-sky-50 text-sky-700 border-sky-200",
  frozen: "bg-cyan-50 text-cyan-800 border-cyan-200",
  expired: "bg-red-50 text-red-700 border-red-200",
  unpaid: "bg-red-50 text-red-700 border-red-200",
  high: "bg-red-50 text-red-700 border-red-200",
  no_show: "bg-red-50 text-red-700 border-red-200",
  lost: "bg-zinc-100 text-zinc-600 border-zinc-200",
  cold: "bg-zinc-100 text-zinc-600 border-zinc-200",
  cancelled: "bg-zinc-100 text-zinc-600 border-zinc-200",
  refunded: "bg-zinc-100 text-zinc-600 border-zinc-200",
  transferred: "bg-zinc-100 text-zinc-600 border-zinc-200",
  upgraded: "bg-zinc-100 text-zinc-600 border-zinc-200",
  none: "bg-zinc-100 text-zinc-600 border-zinc-200",
};

const LABELS: Record<string, string> = { no_show: "No-show", none: "No plan", expiring: "Expiring soon", front_desk: "Front desk" };

export function StatusBadge({ status, label, className }: { status: string; label?: string; className?: string }) {
  return (
    <Badge variant="outline" className={cn("font-medium capitalize", TONES[status] ?? "bg-zinc-50 text-zinc-700", className)} data-status={status}>
      {label ?? LABELS[status] ?? status.replace(/_/g, " ")}
    </Badge>
  );
}

export function Money({ paise, className }: { paise: number; className?: string }) {
  return <span className={cn("tabular", className)}>{formatINR(paise)}</span>;
}

export function KV({ items, className }: { items: [React.ReactNode, React.ReactNode][]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2", className)}>
      {items.map(([k, v], i) => (
        <div key={i} className="flex justify-between gap-3 border-b border-dashed border-zinc-100 py-1.5 sm:block sm:border-0 sm:py-0">
          <dt className="text-muted-foreground sm:text-xs">{k}</dt>
          <dd className="text-right font-medium text-zinc-900 sm:text-left">{v || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DemoTag() {
  return (
    <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-amber-800" title="Fictional demo record">
      DEMO
    </span>
  );
}

export const isDemoPhone = (p: string) => p.startsWith("90000") || p.startsWith("90001") || p.startsWith("90002");

export function Avatar({ name, photo, size = 40 }: { name: string; photo?: string | null; size?: number }) {
  const ini = name
    .replace(/\(.*?\)/g, "")
    .replace(/[^\p{L}\s]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
  if (photo)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photo} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  return (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-zinc-900 font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.36 }} aria-hidden>
      {ini}
    </span>
  );
}
