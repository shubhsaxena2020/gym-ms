import QRCode from "qrcode";
import { formatINR } from "@/lib/money";
import { upiLink } from "@/lib/upi";

/**
 * Lets a member pay a balance from any UPI app (scan on another phone/print, or tap on the same
 * phone). Record-only: the desk confirms the payment and records it with the UPI reference.
 */
export async function UpiPay({ vpa, payee, amountPaise, note, compact = false }: { vpa: string; payee: string; amountPaise: number; note: string; compact?: boolean }) {
  const link = upiLink({ vpa, payee, amountPaise, note });
  if (!link) return null;
  const svg = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return (
    <div className={`flex items-center gap-4 ${compact ? "" : "rounded-2xl border bg-white p-4"}`} data-testid="upi-pay">
      <div className="size-28 shrink-0 [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: svg }} aria-label="UPI payment QR code" role="img" />
      <div className="min-w-0 text-sm">
        <p className="font-semibold">Pay {formatINR(amountPaise)} by UPI</p>
        <p className="truncate text-xs text-muted-foreground">To {vpa}</p>
        <a href={link} className="no-print mt-2 inline-block rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white">
          Open UPI app
        </a>
        <p className="mt-1 text-[11px] text-muted-foreground">Show the payment confirmation at the desk so it can be recorded.</p>
      </div>
    </div>
  );
}
