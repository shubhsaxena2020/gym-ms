import type { Metadata } from "next";
import { getDb } from "@/db";
import { getSetting } from "@/lib/settings";
import { EnquiryForm } from "./enquiry-form";

export const metadata: Metadata = { title: "Enquire", robots: { index: true, follow: true } };

/** Public, embeddable enquiry form for the gym website: creates a lead with a follow-up for today. */
export default async function EnquirePage() {
  const gym = await getSetting(await getDb(), "gym");
  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 py-10" style={{ ["--brand" as string]: gym.primaryColor }}>
      <div className="w-full max-w-md rounded-2xl border bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold tracking-widest text-[var(--brand)] uppercase">{gym.name}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Book a free trial</h1>
        <p className="mt-1 text-sm text-muted-foreground">Leave your number and we&apos;ll call you to plan your first workout.</p>
        <EnquiryForm />
        <p className="mt-4 text-[11px] text-muted-foreground">We use your number only to contact you about this enquiry.</p>
      </div>
    </div>
  );
}
