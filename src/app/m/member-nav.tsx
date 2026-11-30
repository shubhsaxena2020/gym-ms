"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Dumbbell, Home, LineChart, Receipt } from "lucide-react";

const ITEMS = [
  { href: "/m", label: "Home", icon: Home },
  { href: "/m/classes", label: "Classes", icon: CalendarDays },
  { href: "/m/plan", label: "My plan", icon: Dumbbell },
  { href: "/m/progress", label: "Progress", icon: LineChart },
  { href: "/m/payments", label: "Payments", icon: Receipt },
];

export function MemberNav() {
  const path = usePathname();
  if (path === "/m/checkin") return null;
  return (
    <nav aria-label="Member" className="fixed inset-x-0 bottom-0 z-30 border-t bg-white pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {ITEMS.map(({ href, label, icon: Icon }) => {
          const active = href === "/m" ? path === "/m" : path.startsWith(href);
          return (
            <li key={href}>
              <Link href={href} aria-current={active ? "page" : undefined} className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${active ? "text-[var(--brand)]" : "text-zinc-500"}`}>
                <Icon className="size-5" aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
