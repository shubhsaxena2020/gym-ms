import type { DB } from "@/db";
import { auditLog } from "@/db/schema";

/**
 * Append-only audit trail. `details` must never contain personal data:
 * only ids, field names, counts and amounts.
 */
export async function audit(
  db: DB,
  e: { userId?: string | null; userName?: string; action: string; entity?: string; entityId?: string; details?: Record<string, unknown>; ip?: string },
) {
  try {
    await db.insert(auditLog).values({
      userId: e.userId ?? null,
      userName: e.userName ?? "",
      action: e.action,
      entity: e.entity ?? "",
      entityId: e.entityId ?? "",
      details: e.details ?? {},
      ip: e.ip ?? "",
    });
  } catch (err) {
    // Never let audit failures leak data to logs; log only the action name.
    console.error("audit write failed for action", e.action, (err as Error).name);
  }
}
