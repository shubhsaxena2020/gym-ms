import { can, type Role } from "@/lib/permissions";

export type QuickAction = { id: string; label: string; href: string; key?: string };

/** Role-permitted quick actions, most valuable first. The first one is the dashboard's primary CTA. */
export function quickActionsFor(role: Role): QuickAction[] {
  const all: (QuickAction & { show: boolean })[] = [
    { id: "new-member", label: "New member", href: "/members/new", key: "n", show: can(role, "members.edit") },
    { id: "my-pt", label: "Personal training", href: "/pt", key: "p", show: !can(role, "members.edit") && can(role, "pt.view") },
    { id: "check-in", label: "Check in", href: "/attendance", key: "c", show: can(role, "members.edit") },
    { id: "add-lead", label: "Add lead", href: "/leads?new=1", key: "l", show: can(role, "leads.edit") },
    { id: "collect-dues", label: "Collect dues", href: "/billing?status=due", key: "d", show: can(role, "billing.view") },
    { id: "classes", label: "Classes", href: "/classes", key: "t", show: can(role, "classes.view") },
    { id: "pt", label: "Personal training", href: "/pt", key: "p", show: can(role, "members.edit") && can(role, "pt.view") },
  ];
  return all.filter((a) => a.show).map((a) => ({ id: a.id, label: a.label, href: a.href, key: a.key }));
}
