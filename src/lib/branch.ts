import { cookies } from "next/headers";
import type { SessionUser } from "./auth";
import { can } from "./permissions";

export const BRANCH_COOKIE = "gms_branch";

/**
 * Branch scope for lists and reports: owners/managers pick a branch (or "all") with the
 * switcher; front desk and trainers are pinned to their own branch (or see all if unassigned).
 */
export async function activeBranch(user: SessionUser): Promise<string | null> {
  if (!can(user.role, "branches.all")) return user.branchId;
  const v = (await cookies()).get(BRANCH_COOKIE)?.value;
  return v && v !== "all" && /^[0-9a-f-]{36}$/.test(v) ? v : null;
}

/** Branch to stamp on new records (check-ins, invoices, payments). */
export function writeBranch(user: SessionUser, scoped: string | null, fallback: string | null): string | null {
  return user.branchId ?? scoped ?? fallback;
}
