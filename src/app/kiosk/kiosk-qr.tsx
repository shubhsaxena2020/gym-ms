"use client";

import * as React from "react";

export function KioskQr({ branchId, displayKey }: { branchId: string; displayKey?: string }) {
  const [svg, setSvg] = React.useState<string>("");
  const [left, setLeft] = React.useState(60);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch(`/api/kiosk/qr?b=${branchId}${displayKey ? `&k=${displayKey}` : ""}`, { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { svg: string; expiresInMs: number };
        if (!alive) return;
        setSvg(j.svg);
        setError("");
        setLeft(Math.ceil(j.expiresInMs / 1000));
        timer = setTimeout(load, Math.max(1000, j.expiresInMs + 300));
      } catch {
        if (!alive) return;
        setError("Connection lost — retrying…");
        timer = setTimeout(load, 5000);
      }
    };
    load();
    const tick = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => {
      alive = false;
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [branchId, displayKey]);
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="size-[min(80vw,420px)] rounded-3xl bg-white p-5 shadow-2xl [&_svg]:size-full" data-testid="kiosk-qr" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="text-sm text-zinc-400" aria-live="polite">
        {error || `New code in ${left}s`}
      </p>
    </div>
  );
}
