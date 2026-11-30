import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { branches } from "@/db/schema";
import { getSetting } from "@/lib/settings";
import { verifyDisplayKey } from "@/server/attendance";
import { KioskQr } from "../kiosk/kiosk-qr";

export const metadata: Metadata = { title: "Check in" };

/** Login-free entrance display for a TV/tablet. The branch key only unlocks the rotating QR. */
export default async function DisplayPage({ searchParams }: { searchParams: Promise<{ b?: string; k?: string }> }) {
  const sp = await searchParams;
  if (!sp.b || !/^[0-9a-f-]{36}$/.test(sp.b) || !sp.k || !verifyDisplayKey(sp.b, sp.k)) notFound();
  const db = await getDb();
  const [[branch], gym] = await Promise.all([db.select().from(branches).where(eq(branches.id, sp.b)).limit(1), getSetting(db, "gym")]);
  if (!branch) notFound();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-zinc-950 px-4 py-10 text-white">
      <div className="text-center">
        <p className="text-sm font-medium tracking-widest text-zinc-400 uppercase">{branch.name}</p>
        <h1 className="mt-1 text-3xl font-semibold sm:text-4xl">{gym.name}</h1>
        <p className="mt-2 text-zinc-400">Scan with your phone camera to check in</p>
      </div>
      <KioskQr branchId={branch.id} displayKey={sp.k} />
      <p className="max-w-md text-center text-xs text-zinc-500">The code changes every minute. First time? Ask the desk for your member-portal PIN.</p>
    </div>
  );
}
