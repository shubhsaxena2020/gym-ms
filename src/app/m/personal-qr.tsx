"use client";

import * as React from "react";

export function PersonalQr({ svg, code }: { svg: string; code: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="mt-3">
      <button type="button" onClick={() => setOpen((o) => !o)} className="text-sm font-medium text-[var(--brand)] underline" aria-expanded={open}>
        {open ? "Hide my code" : "Show my member code"}
      </button>
      {open && (
        <div className="mt-3 flex flex-col items-center gap-2">
          <div className="size-52 rounded-xl border bg-white p-2 [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: svg }} data-testid="personal-qr" />
          <p className="font-mono text-sm">{code}</p>
        </div>
      )}
    </div>
  );
}
