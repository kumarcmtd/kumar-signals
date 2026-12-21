// The top of Ai Happy: a friendly hello, the MCX clock, and how Ai Happy's own
// calls have gone today.

import type { HappyDay } from "../../utils/happy/today";
import { signedRs } from "./happyStyle";

export function HappyHero({ now, marketOpen, closeLabel, nextOpen, today }: { now: number; marketOpen: boolean; closeLabel: string; nextOpen: string; today: HappyDay }) {
  const hour = Number(new Date(now + 5.5 * 3600_000).toISOString().slice(11, 13));
  const hello = hour < 12 ? "Good morning ☀️" : hour < 17 ? "Good afternoon 🌤️" : "Good evening 🌙";
  const tally =
    today.calls === 0
      ? "No Ai Happy call yet today — it calls only when a tested strategy fires and every check passes."
      : `Today: ${today.calls} call${today.calls > 1 ? "s" : ""} · ${today.won} won · ${today.stopped} stopped${today.running ? ` · ${today.running} running` : ""} · ${signedRs(today.netRs)} a lot`;
  return (
    <section className="rounded-3xl p-4 text-white shadow-lg space-y-2.5" style={{ background: "linear-gradient(135deg,#F59E0B 0%,#EC4899 52%,#8B5CF6 100%)" }}>
      <div className="flex items-center gap-2.5">
        <span className="text-[38px] leading-none drop-shadow" aria-hidden="true">
          😊
        </span>
        <div className="flex-1 min-w-0">
          <h1 className="text-[24px] font-black leading-tight">Ai Happy</h1>
          <p className="text-[11.5px] font-bold text-white/90">{`${hello} Fewer calls, tested ones only.`}</p>
        </div>
      </div>
      <p className={`inline-block rounded-full px-3 py-1 text-[11px] font-black ${marketOpen ? "bg-white text-emerald-700" : "bg-black/25 text-white"}`}>{marketOpen ? `● MCX open · closes ${closeLabel}` : `MCX closed · opens ${nextOpen}`}</p>
      <p className="rounded-2xl bg-white/20 px-3 py-2 text-[12px] font-bold">{tally}</p>
      <p className="text-[10.5px] font-bold leading-snug text-white/90">It calls only on strategies that passed a 10-year test after costs — otherwise NO TRADE. Every page's calls are scored below, losers included.</p>
    </section>
  );
}
