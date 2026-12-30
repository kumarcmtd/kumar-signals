// AI-BEST's own card shells: a colourful fold that renders its body only when open, and a guard so a module error
// pauses only that card (nothing here is shared with Ai Happy).

import { Component, useEffect, useState, type ReactNode } from "react";

export type Tone = "sky" | "violet" | "amber" | "rose" | "emerald" | "indigo" | "orange" | "fuchsia" | "teal" | "slate";

/** Literal class names per tone (Tailwind only keeps classes it can see written out). */
const TONE: Record<Tone, { ring: string; chip: string; title: string; soft: string; bar: string }> = {
  sky: { ring: "ring-sky-200", chip: "bg-gradient-to-br from-sky-400 to-cyan-500", title: "text-sky-800", soft: "bg-sky-50", bar: "from-sky-400 to-cyan-400" },
  violet: { ring: "ring-violet-200", chip: "bg-gradient-to-br from-violet-500 to-fuchsia-500", title: "text-violet-800", soft: "bg-violet-50", bar: "from-violet-400 to-fuchsia-400" },
  amber: { ring: "ring-amber-200", chip: "bg-gradient-to-br from-amber-400 to-orange-500", title: "text-amber-800", soft: "bg-amber-50", bar: "from-amber-400 to-orange-400" },
  rose: { ring: "ring-rose-200", chip: "bg-gradient-to-br from-rose-500 to-pink-500", title: "text-rose-800", soft: "bg-rose-50", bar: "from-rose-400 to-pink-400" },
  emerald: { ring: "ring-emerald-200", chip: "bg-gradient-to-br from-emerald-500 to-teal-500", title: "text-emerald-800", soft: "bg-emerald-50", bar: "from-emerald-400 to-teal-400" },
  indigo: { ring: "ring-indigo-200", chip: "bg-gradient-to-br from-indigo-500 to-blue-500", title: "text-indigo-800", soft: "bg-indigo-50", bar: "from-indigo-400 to-blue-400" },
  orange: { ring: "ring-orange-200", chip: "bg-gradient-to-br from-orange-500 to-red-500", title: "text-orange-800", soft: "bg-orange-50", bar: "from-orange-400 to-red-400" },
  fuchsia: { ring: "ring-fuchsia-200", chip: "bg-gradient-to-br from-fuchsia-500 to-pink-500", title: "text-fuchsia-800", soft: "bg-fuchsia-50", bar: "from-fuchsia-400 to-pink-400" },
  teal: { ring: "ring-teal-200", chip: "bg-gradient-to-br from-teal-400 to-emerald-500", title: "text-teal-800", soft: "bg-teal-50", bar: "from-teal-400 to-emerald-400" },
  slate: { ring: "ring-slate-200", chip: "bg-gradient-to-br from-slate-500 to-slate-700", title: "text-slate-800", soft: "bg-slate-50", bar: "from-slate-400 to-slate-500" },
};

export function BestFold({ title, icon, hint, tone = "indigo", open: start = false, children }: { title: string; icon: string; hint?: ReactNode; tone?: Tone; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(start);
  // The page-level Simple / Full Analysis control can expand or collapse every detail section.
  // A user can still open or close an individual fold after that global setting is applied.
  useEffect(() => setOpen(start), [start]);
  const t = TONE[tone];
  return (
    <section className={`rounded-3xl bg-white p-3.5 shadow-md ring-2 ${t.ring}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 text-left">
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-2xl text-[15px] shadow-sm ${t.chip}`} aria-hidden="true">
          {icon}
        </span>
        <span className={`shrink-0 text-[13.5px] font-black ${t.title}`}>{title}</span>
        <span className={`ml-auto min-w-0 truncate rounded-full px-2 py-0.5 text-right text-[10.5px] font-bold ${t.soft} ${t.title}`}>{hint}</span>
        <span className={`shrink-0 text-[12px] font-black ${t.title}`} aria-hidden="true">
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
