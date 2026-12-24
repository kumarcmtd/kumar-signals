// AI-BEST's own card shells: a fold that renders its body only when open, and a guard so a module error pauses
// only that card (nothing here is shared with Ai Happy).

import { Component, useState, type ReactNode } from "react";

export function BestFold({ title, hint, open: start = false, children }: { title: string; hint?: ReactNode; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(start);
  return (
    <section className="rounded-3xl bg-white/95 p-3.5 shadow-md ring-1 ring-slate-100">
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

export class BestGuard extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return <p className="rounded-2xl bg-white/80 px-3 py-2 text-[11.5px] font-bold text-slate-500">{`${this.props.name}: paused after an error — the rest of AI-BEST keeps working.`}</p>;
    return this.props.children;
  }
}
