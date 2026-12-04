"use client";

import * as React from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";

export type Picked = { id: string; name: string; code: string; phone: string };

/** Debounced member search (name / mobile / code). Writes the chosen id to a hidden input. */
export function MemberPicker({ name = "memberId", onPick, initial, placeholder = "Search member by name, mobile or code", autoFocus, excludeId }: { name?: string; onPick?: (m: Picked | null) => void; initial?: Picked | null; placeholder?: string; autoFocus?: boolean; excludeId?: string }) {
  const [q, setQ] = React.useState("");
  const [results, setResults] = React.useState<Picked[]>([]);
  const [picked, setPicked] = React.useState<Picked | null>(initial ?? null);
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  React.useEffect(() => {
    if (q.trim().length < 2) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/members/search?q=${encodeURIComponent(q)}`, { signal: ctl.signal });
        if (!r.ok) return;
        const j = (await r.json()) as { results: Picked[] };
        setResults(j.results.filter((x) => x.id !== excludeId));
        setActive(0);
        setOpen(true);
      } catch {}
    }, 180);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, excludeId]);
  const shown = q.trim().length < 2 ? [] : results;
  const choose = (m: Picked | null) => {
    setPicked(m);
    setOpen(false);
    setQ("");
    onPick?.(m);
  };
  if (picked)
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border bg-zinc-50 px-3 py-2 text-sm" data-testid="picked-member">
        <input type="hidden" name={name} value={picked.id} />
        <span>
          <b className="font-medium">{picked.name}</b> <span className="text-muted-foreground">· {picked.code} · {picked.phone}</span>
        </span>
        <button type="button" onClick={() => choose(null)} className="rounded p-1 hover:bg-zinc-200" aria-label="Change member">
          <X className="size-4" />
        </button>
      </div>
    );
  return (
    <div className="relative">
      <input type="hidden" name={name} value="" />
      <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => shown.length && setOpen(true)}
        onKeyDown={(e) => {
          if (!open || !shown.length) return;
          if (e.key === "ArrowDown") (e.preventDefault(), setActive((a) => Math.min(shown.length - 1, a + 1)));
          if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(0, a - 1)));
          if (e.key === "Enter") (e.preventDefault(), choose(shown[active]));
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder={placeholder}
        className="pl-8"
        autoFocus={autoFocus}
        role="combobox"
        aria-expanded={open}
        aria-controls="member-results"
        aria-label="Search member"
        data-testid="member-search"
      />
      {open && (
        <ul id="member-results" role="listbox" className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-lg border bg-white py-1 text-sm shadow-lg">
          {shown.length === 0 ? (
            <li className="px-3 py-2 text-muted-foreground">No members found</li>
          ) : (
            shown.map((r, i) => (
              <li
                key={r.id}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(r)}
                className={`flex w-full cursor-pointer justify-between px-3 py-2 text-left ${i === active ? "bg-zinc-100" : "hover:bg-zinc-50"}`}
              >
                <span className="font-medium">{r.name}</span>
                <span className="text-xs text-muted-foreground">
                  {r.code} · {r.phone}
                </span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
