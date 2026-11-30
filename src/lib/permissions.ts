import type { Role } from "@/db/schema";
export type { Role };

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  front_desk: "Front desk",
  trainer: "Trainer",
  member: "Member",
};

const STAFF: Role[] = ["owner", "manager", "front_desk", "trainer"];
const MGMT: Role[] = ["owner", "manager"];
const DESK: Role[] = ["owner", "manager", "front_desk"];

/** Single source of truth for authorisation (checked server-side on every page/action). */
export const PERMISSIONS = {
  "dashboard.view": STAFF,
  "dashboard.revenue": MGMT,
  "members.view": STAFF,
  "members.edit": DESK,
  "members.medical": ["owner", "manager", "trainer"],
  "members.delete": MGMT,
  "members.contact": DESK,
  "memberships.sell": DESK,
  "memberships.freeze": DESK,
  "memberships.transfer": MGMT,
  "memberships.cancel": MGMT,
  "billing.view": DESK,
  "billing.create": DESK,
  "billing.discount_unlimited": MGMT,
  "billing.refund": MGMT,
  "billing.void": MGMT,
  "billing.dayclose": DESK,
  "billing.reopen": ["owner"],
  "attendance.view": STAFF,
  "attendance.checkin": DESK,
  "attendance.override": MGMT,
  "attendance.import": MGMT,
  "leads.view": DESK,
  "leads.edit": DESK,
  "pt.view": STAFF,
  "pt.sell": DESK,
  "pt.sessions": ["owner", "manager", "trainer"],
  "pt.all_trainers": DESK,
  "classes.view": STAFF,
  "classes.manage": MGMT,
  "classes.book": DESK,
  "classes.attendance": ["owner", "manager", "trainer"],
  "plans.fitness": ["owner", "manager", "trainer"],
  "expenses.view": MGMT,
  "expenses.add": DESK,
  "reports.view": MGMT,
  "reports.commission_own": ["trainer"],
  "messages.send": DESK,
  "ai.analytics": MGMT,
  "staff.manage": MGMT,
  "settings.manage": ["owner"],
  "settings.plans": MGMT,
  "audit.view": ["owner"],
  "branches.all": MGMT,
  "portal": ["member"],
} satisfies Record<string, Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, perm: Permission): boolean {
  return (PERMISSIONS[perm] as Role[]).includes(role);
}

export const isStaff = (role: Role) => role !== "member";
