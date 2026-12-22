// A white Ai Happy card that opens and closes. Closed, its body is not even
// rendered -- the heavy Pro panels cost nothing until someone opens them.

import { useState, type ReactNode } from "react";

export function Fold({ title, hint, defaultOpen = false, children }: { title: string; hint?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-3xl bg-white p-3.5 shadow-md">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 text-left">
        <span className="shrink-0 text-[13px] font-black text-slate-800">{title}</span>
        <span className="ml-auto min-w-0 truncate text-right text-[11px] font-bold text-slate-500">{hint}</span>
        <span className="shrink-0 text-[12px] font-black text-slate-400" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open && <div className="mt-2.5 space-y-2.5">{children}</div>}
    </section>
  );
}
