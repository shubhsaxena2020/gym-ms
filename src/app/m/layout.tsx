import type { Metadata } from "next";
import { getDb, isDemoMode } from "@/db";
import { getSetting } from "@/lib/settings";
import { MemberNav } from "./member-nav";

export const metadata: Metadata = { title: { default: "My gym", template: "%s · My gym" } };

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const gym = await getSetting(await getDb(), "gym");
  return (
    <div className="min-h-screen bg-zinc-50 pb-20" style={{ ["--brand" as string]: gym.primaryColor, ["--brand-2" as string]: gym.accentColor }}>
      {(isDemoMode() || process.env.SHOW_DEMO_BANNER === "1") && <div className="bg-amber-400 px-4 py-1 text-center text-[11px] font-medium text-amber-950">DEMO · fictional data</div>}
      <header className="sticky top-0 z-20 border-b bg-white/90 px-4 py-3 backdrop-blur">
        <p className="mx-auto max-w-lg text-sm font-semibold">{gym.shortName}</p>
      </header>
      <main className="mx-auto max-w-lg px-4 py-4">{children}</main>
      <MemberNav />
    </div>
  );
}
