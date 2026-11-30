import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { AutoCheckIn } from "./auto-checkin";

/** Landing page encoded in the entrance QR. Requires the member to be signed in (30-day session). */
export default async function CheckInPage({ searchParams }: { searchParams: Promise<{ b?: string; t?: string }> }) {
  const sp = await searchParams;
  await requireMember(`/m/checkin?b=${encodeURIComponent(sp.b ?? "")}&t=${encodeURIComponent(sp.t ?? "")}`);
  if (!sp.b || !sp.t)
    return (
      <div className="py-16 text-center">
        <p className="text-lg font-semibold">Scan the QR code at the entrance</p>
        <p className="mt-1 text-sm text-muted-foreground">Open your phone camera and point it at the screen near the desk.</p>
        <Link href="/m" className="mt-6 inline-block text-sm underline">
          Back home
        </Link>
      </div>
    );
  return <AutoCheckIn b={sp.b} t={sp.t} />;
}
