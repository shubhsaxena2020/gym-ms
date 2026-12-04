import Link from "next/link";
import { LogOut } from "lucide-react";
import { asc, eq } from "drizzle-orm";
import { requirePage } from "@/lib/auth";
import { can, ROLE_LABEL, type Permission } from "@/lib/permissions";
import { getDb, isDemoMode } from "@/db";
import { branches } from "@/db/schema";
import { getSetting } from "@/lib/settings";
import { activeBranch } from "@/lib/branch";
import { BranchSwitcher, SideNav, type NavItem } from "@/components/nav";
import { logoutAction, switchBranchAction } from "@/actions/session";
import { Avatar } from "@/components/kit";
import { fmtDate, todayIST } from "@/lib/time";
import { CommandPalette, type PaletteGroup } from "@/components/command-palette";
import { quickActionsFor } from "@/lib/quick-actions";

const NAV: { href: string; label: string; icon: NavItem["icon"]; perm: Permission; group: string; secondary?: boolean; pinned?: boolean }[] = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard", perm: "dashboard.view", group: "Today" },
  { href: "/attendance", label: "Check-in desk", icon: "attendance", perm: "attendance.view", group: "Today" },
  { href: "/kiosk", label: "Entrance QR", icon: "kiosk", perm: "attendance.checkin", group: "Today", secondary: true },
  { href: "/members", label: "Members", icon: "members", perm: "members.view", group: "Today" },
  { href: "/billing", label: "Billing", icon: "billing", perm: "billing.view", group: "Today" },
  { href: "/leads", label: "Leads", icon: "leads", perm: "leads.view", group: "Today" },
  { href: "/classes", label: "Classes", icon: "classes", perm: "classes.view", group: "Training" },
  { href: "/pt", label: "Personal training", icon: "pt", perm: "pt.view", group: "Training" },
  { href: "/messages", label: "WhatsApp", icon: "messages", perm: "messages.send", group: "Grow" },
  { href: "/reports", label: "Reports", icon: "reports", perm: "reports.view", group: "Grow" },
  { href: "/ai", label: "AI assistant", icon: "ai", perm: "ai.analytics", group: "Grow", secondary: true },
  { href: "/expenses", label: "Expenses", icon: "expenses", perm: "expenses.add", group: "Admin", secondary: true },
  { href: "/staff", label: "Staff & roles", icon: "staff", perm: "staff.manage", group: "Admin", secondary: true },
  { href: "/settings", label: "Settings", icon: "settings", perm: "settings.plans", group: "Admin", pinned: true },
  { href: "/audit", label: "Audit log", icon: "audit", perm: "audit.view", group: "Admin", secondary: true },
];

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePage();
  const db = await getDb();
  const [gym, branchList, scoped] = await Promise.all([
    getSetting(db, "gym"),
    can(user.role, "branches.all") ? db.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.active, true)).orderBy(asc(branches.name)) : Promise.resolve([]),
    activeBranch(user),
  ]);
  const items: NavItem[] = NAV.filter((n) => can(user.role, n.perm)).map(({ href, label, icon, group, secondary, pinned }) => ({ href, label, icon, group, secondary, pinned }));
  const palette: PaletteGroup[] = [
    { heading: "Quick actions", items: quickActionsFor(user.role).map((a) => ({ id: a.id, label: a.label, href: a.href, key: a.key })) },
    { heading: "Go to", items: items.map((i) => ({ id: i.href, label: i.label, href: i.href })) },
  ];
  return (
    <div style={{ ["--brand" as string]: gym.primaryColor, ["--brand-2" as string]: gym.accentColor }}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[60] focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-zinc-900 focus:shadow">
        Skip to main content
      </a>
      <SideNav items={items} gymName={gym.shortName} tagline={gym.tagline} />
      <div className="lg:pl-60">
        {isDemoMode() ? (
          <div className="no-print bg-amber-400 px-4 py-1 text-center text-xs font-medium text-amber-950" data-testid="demo-banner">
            DEMO MODE · fictional members only · in-memory data resets when the server restarts
          </div>
        ) : (
          process.env.SHOW_DEMO_BANNER === "1" && (
            <div className="no-print bg-amber-300 px-4 py-1 text-center text-xs font-medium text-amber-950" data-testid="demo-banner">
              DEMO DATA · all members are fictional · do not enter real member information yet
            </div>
          )
        )}
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b bg-white px-4 pl-14 lg:pl-8">
          <div className="flex min-w-0 items-center gap-3">
            <p className="hidden text-sm text-muted-foreground md:block">
              <span className="font-medium text-zinc-900">{fmtDate(todayIST())}</span> IST
            </p>
            {branchList.length > 1 && <BranchSwitcher branches={branchList} value={scoped ?? "all"} action={switchBranchAction} />}
          </div>
          <div className="flex items-center gap-1">
            <CommandPalette groups={palette} />
            <Link href="/account" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-zinc-50">
              <Avatar name={user.name} size={32} />
              <span className="sr-only">My account:</span>
              <span className="hidden leading-tight sm:block">
                <span className="block max-w-[180px] truncate text-sm font-medium text-zinc-800" data-testid="current-user">
                  {user.name}
                </span>
                <span className="block text-xs text-muted-foreground" data-testid="current-role">
                  {ROLE_LABEL[user.role]}
                </span>
              </span>
            </Link>
            <form action={logoutAction}>
              <button className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-zinc-600 hover:bg-zinc-100" aria-label="Sign out">
                <LogOut className="size-4" aria-hidden />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </form>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto outline-none max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
