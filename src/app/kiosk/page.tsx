import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { branches } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { getSetting } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { displayKey } from "@/server/attendance";
import { KioskQr } from "./kiosk-qr";

export const metadata: Metadata = { title: "Entrance QR" };

/** Full-screen entrance display: members scan this rotating QR with their phone camera to check in. */
export default async function KioskPage({ searchParams }: { searchParams: Promise<{ b?: string }> }) {
  const user = await requirePage("attendance.view");
  const db = await getDb();
  const sp = await searchParams;
  const [gym, list, scoped] = await Promise.all([getSetting(db, "gym"), db.select().from(branches).where(eq(branches.active, true)).orderBy(asc(branches.createdAt), asc(branches.name)), activeBranch(user)]);
  const branch = list.find((b) => b.id === (user.branchId ?? sp.b ?? scoped)) ?? list[0];
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-zinc-950 px-4 py-10 text-white" style={{ ["--brand" as string]: gym.primaryColor }}>
      <div className="text-center">
        <p className="text-sm font-medium tracking-widest text-zinc-400 uppercase">{branch?.name}</p>
        <h1 className="mt-1 text-3xl font-semibold sm:text-4xl">{gym.name}</h1>
        <p className="mt-2 text-zinc-400">Scan with your phone camera to check in</p>
      </div>
      {branch ? <KioskQr branchId={branch.id} /> : <p>No branch configured.</p>}
      {!user.branchId && list.length > 1 && (
        <form className="flex items-center gap-2 text-sm text-zinc-400">
          <label htmlFor="kb">Branch</label>
          <select id="kb" name="b" defaultValue={branch?.id} className="rounded bg-zinc-800 px-2 py-1 text-white">
            {list.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <button className="rounded border border-zinc-700 px-2 py-1">Switch</button>
        </form>
      )}
      {branch && can(user.role, "attendance.checkin") && (
        <details className="max-w-md text-center text-xs text-zinc-400">
          <summary className="cursor-pointer">Entrance screen link (no login needed)</summary>
          <p className="mt-2">Open this on the TV/tablet at the entrance. It only shows this rotating code, never member data.</p>
          <a className="mt-1 block break-all text-zinc-300 underline" href={`/display?b=${branch.id}&k=${displayKey(branch.id)}`} data-testid="display-link">
            /display?b={branch.id}&amp;k=…
          </a>
        </details>
      )}
      <p className="max-w-md text-center text-xs text-zinc-400">The code changes every minute, so it only works at the gym. First time? Ask the desk for your member-portal PIN.</p>
    </div>
  );
}
