"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import {
  BarChart3, Bot, CalendarDays, ClipboardList, Dumbbell, LayoutDashboard, Menu, MessageCircle, QrCode, ReceiptIndianRupee, ScanLine, ScrollText, Settings, Shield, UserPlus, Users, Wallet, X,
} from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS = {
  dashboard: LayoutDashboard,
  members: Users,
  attendance: ScanLine,
  kiosk: QrCode,
  billing: ReceiptIndianRupee,
  leads: UserPlus,
  pt: Dumbbell,
  classes: CalendarDays,
  expenses: Wallet,
  reports: BarChart3,
  messages: MessageCircle,
  ai: Bot,
  staff: Shield,
  settings: Settings,
  audit: ScrollText,
  plans: ClipboardList,
} as const;

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; group: string; badge?: number };

function Links({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const path = usePathname();
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <nav aria-label="Main" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {groups.map((g) => (
        <div key={g}>
          <p className="px-2 pb-1.5 text-[10px] font-semibold tracking-widest text-zinc-500 uppercase">{g}</p>
          <ul className="space-y-0.5">
            {items
              .filter((i) => i.group === g)
              .map((i) => {
                const Icon = ICONS[i.icon];
                const active = path === i.href || (i.href !== "/dashboard" && path.startsWith(i.href + "/")) || path === i.href;
                return (
                  <li key={i.href}>
                    <Link
                      href={i.href}
                      prefetch
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                        active ? "bg-white/10 text-white" : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100",
                      )}
                    >
                      <Icon className={cn("size-4 shrink-0", active && "text-[color:var(--brand-light,#fb923c)]")} aria-hidden />
                      <span className="flex-1 truncate">{i.label}</span>
                      {i.badge ? <span className="rounded-full bg-[var(--brand)] px-1.5 text-[10px] font-semibold text-white">{i.badge}</span> : null}
                    </Link>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Brand({ name, tagline }: { name: string; tagline: string }) {
  return (
    <div className="flex h-16 items-center gap-2.5 border-b border-white/10 px-5">
      <span className="flex size-8 items-center justify-center rounded-lg bg-[var(--brand)] text-white">
        <Dumbbell className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 leading-tight">
        <p className="truncate text-sm font-semibold text-white">{name}</p>
        <p className="truncate text-[11px] text-zinc-500">{tagline}</p>
      </div>
    </div>
  );
}

export function SideNav({ items, gymName, tagline }: { items: NavItem[]; gymName: string; tagline: string }) {
  const [open, setOpen] = React.useState(false);
  const path = usePathname();
  React.useEffect(() => setOpen(false), [path]);
  return (
    <>
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col bg-zinc-950 lg:flex">
        <Brand name={gymName} tagline={tagline} />
        <Links items={items} />
      </aside>
      <button type="button" className="no-print fixed top-3.5 left-3 z-40 rounded-lg p-2 text-zinc-700 hover:bg-zinc-100 lg:hidden" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}>
        <Menu className="size-5" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-zinc-950 shadow-xl">
            <button type="button" className="absolute top-4 right-3 rounded-lg p-1.5 text-zinc-400 hover:bg-white/10" aria-label="Close menu" onClick={() => setOpen(false)}>
              <X className="size-5" />
            </button>
            <Brand name={gymName} tagline={tagline} />
            <Links items={items} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
    </>
  );
}

export function BranchSwitcher({ branches, value, action }: { branches: { id: string; name: string }[]; value: string; action: (fd: FormData) => void }) {
  const ref = React.useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} action={action} className="flex items-center gap-1.5">
      <label htmlFor="branch-switch" className="sr-only">
        Branch
      </label>
      <select id="branch-switch" name="branch" defaultValue={value} onChange={() => ref.current?.requestSubmit()} className="h-8 max-w-[11rem] rounded-lg border bg-white px-2 text-sm" data-testid="branch-switcher">
        <option value="all">All branches</option>
        {branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
    </form>
  );
}
