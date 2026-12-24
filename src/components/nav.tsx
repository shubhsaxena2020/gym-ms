"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import {
  BarChart3, Bot, CalendarDays, ClipboardList, Dumbbell, LayoutDashboard, Menu, MessageCircle, QrCode, ReceiptIndianRupee, ScanLine, ScrollText, Settings, Shield, UserPlus, Users, Wallet, X, ChevronRight,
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

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; group: string; badge?: number; secondary?: boolean; pinned?: boolean };

function Links({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const path = usePathname();
  const pinned = items.filter((i) => i.pinned);
  const more = items.filter((i) => i.secondary && !i.pinned);
  const main = items.filter((i) => !i.secondary && !i.pinned);
  const groups = [...new Set(main.map((i) => i.group))];
  const isActive = (href: string) => path === href || path.startsWith(href + "/");
  const moreActive = more.some((i) => isActive(i.href));
  const renderItem = (i: NavItem) => {
    const Icon = ICONS[i.icon];
    const active = isActive(i.href);
    return (
      <li key={i.href}>
        <Link
          href={i.href}
          prefetch
          onClick={onNavigate}
          aria-current={active ? "page" : undefined}
          className={cn("flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors", active ? "bg-white/10 font-medium text-white" : "text-zinc-300 hover:bg-white/5 hover:text-white")}
        >
          <Icon className="size-4 shrink-0 text-zinc-400" aria-hidden />
          <span className="flex-1 truncate">{i.label}</span>
          {i.badge ? <span className="rounded-full bg-[var(--brand)] px-1.5 text-[11px] font-semibold text-white">{i.badge}</span> : null}
        </Link>
      </li>
    );
  };
  return (
    <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col px-3 py-4">
      <div className="flex-1 space-y-5 overflow-y-auto">
        {groups.map((g) => (
          <div key={g}>
            <p className="px-2 pb-1.5 text-[11px] font-medium tracking-[0.06em] text-zinc-400 uppercase">{g}</p>
            <ul className="space-y-0.5">{main.filter((i) => i.group === g).map(renderItem)}</ul>
          </div>
        ))}
        {more.length > 0 && (
          <details open={moreActive} className="group">
            <summary className="flex cursor-pointer list-none items-center gap-1 px-2 pb-1.5 min-h-6 text-[11px] font-medium tracking-[0.06em] text-zinc-400 uppercase [&::-webkit-details-marker]:hidden">
              More ({more.length})
              <ChevronRight className="size-3 transition-transform group-open:rotate-90" aria-hidden />
            </summary>
            <ul className="space-y-0.5">{more.map(renderItem)}</ul>
          </details>
        )}
      </div>
      {pinned.length > 0 && <ul className="shrink-0 space-y-0.5 border-t border-white/10 pt-3">{pinned.map(renderItem)}</ul>}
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
        <p className="truncate text-[11px] text-zinc-400">{tagline}</p>
      </div>
    </div>
  );
}

export function SideNav({ items, gymName, tagline }: { items: NavItem[]; gymName: string; tagline: string }) {
  const [open, setOpen] = React.useState(false);
  const openBtn = React.useRef<HTMLButtonElement>(null);
  const dialogRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    // Keep Tab (and assistive tech) inside the menu: make everything outside the dialog inert while it is open, then restore.
    const btn = openBtn.current;
    const made: Element[] = [];
    for (let node: Element | null = dialogRef.current; node && node.parentElement && node.parentElement !== document.body; node = node.parentElement) {
      for (const sib of Array.from(node.parentElement.children)) {
        if (sib !== node && !sib.hasAttribute("inert")) {
          sib.setAttribute("inert", "");
          made.push(sib);
        }
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      // Wrap Tab inside the menu (the rest of the page is inert, so focus would otherwise leave for the browser chrome).
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')).filter((el) => el.checkVisibility());
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !dialogRef.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !dialogRef.current.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      made.forEach((el) => el.removeAttribute("inert"));
      btn?.focus(); // restore focus once the page is no longer inert
    };
  }, [open]);
  return (
    <>
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col bg-zinc-950 lg:flex">
        <Brand name={gymName} tagline={tagline} />
        <Links items={items} />
      </aside>
      <button ref={openBtn} type="button" className="no-print fixed top-3.5 left-3 z-40 rounded-lg p-2 text-zinc-700 hover:bg-zinc-100 lg:hidden" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}>
        <Menu className="size-5" aria-hidden />
      </button>
      {open && (
        <div ref={dialogRef} className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-zinc-950 shadow-xl">
            <button type="button" className="absolute top-4 right-3 rounded-lg p-1.5 text-zinc-400 hover:bg-white/10" aria-label="Close menu" autoFocus onClick={() => setOpen(false)}>
              <X className="size-5" aria-hidden />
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
    <form ref={ref} action={action} className="flex min-w-0 items-center gap-1.5">
      <label htmlFor="branch-switch" className="sr-only">
        Branch
      </label>
      <select id="branch-switch" name="branch" defaultValue={value} onChange={() => ref.current?.requestSubmit()} className="h-8 w-full min-w-0 max-w-[11rem] rounded-lg border bg-white px-2 text-sm" data-testid="branch-switcher">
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
