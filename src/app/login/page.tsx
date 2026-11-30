import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Dumbbell } from "lucide-react";
import { getUser } from "@/lib/auth";
import { getDb, isDemoMode } from "@/db";
import { getSetting } from "@/lib/settings";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [u, sp] = await Promise.all([getUser(), searchParams]);
  if (u) redirect(u.role === "member" ? "/m" : "/dashboard");
  const gym = await getSetting(await getDb(), "gym");
  const showDemo = isDemoMode() || process.env.SHOW_DEMO_BANNER === "1";
  return (
    <div className="grid min-h-screen lg:grid-cols-2" style={{ ["--brand" as string]: gym.primaryColor }}>
      <div className="relative hidden overflow-hidden bg-zinc-950 p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -top-24 -right-24 size-96 rounded-full bg-[var(--brand)] opacity-30 blur-3xl" />
        <div className="relative flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-[var(--brand)]">
            <Dumbbell className="size-5" />
          </span>
          <span className="text-lg font-semibold">{gym.name}</span>
        </div>
        <div className="relative">
          <p className="text-4xl leading-tight font-semibold tracking-tight">{gym.tagline}</p>
          <p className="mt-4 max-w-md text-zinc-400">Members, renewals, GST billing, QR check-in, classes, personal training and leads — in one place, on any phone.</p>
        </div>
        <p className="relative text-xs text-zinc-500">{gym.address}</p>
      </div>
      <div className="flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <span className="flex size-10 items-center justify-center rounded-xl bg-[var(--brand)] text-white">
              <Dumbbell className="size-5" />
            </span>
            <p className="mt-3 text-lg font-semibold">{gym.name}</p>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">Staff: use your email. Members: use your mobile number.</p>
          <LoginForm next={sp.next ?? ""} />
          {showDemo && (
            <div className="mt-6 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900" data-testid="demo-logins">
              <p className="font-semibold">Demo logins (fictional data)</p>
              <ul className="mt-1 space-y-0.5">
                <li>Owner: owner@fbc.demo · Owner@2026</li>
                <li>Manager: manager@fbc.demo · Manager@2026</li>
                <li>Front desk: desk@fbc.demo · Desk@2026</li>
                <li>Trainer: trainer@fbc.demo · Trainer@2026</li>
                <li>Member: 9000010001 · Member@2026</li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
