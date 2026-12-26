import { useLocation } from "react-router-dom";
import { useMarketStatus } from "../api/hooks";
import { useDataAge } from "../store/dataAgeStore";
import { liveBadge, type Badge, type BadgeTone } from "../utils/liveBadge";
import { LiveControl } from "./LiveControl";

// LIVE glows green; MCX OPEN is a plain green dot (session open, prices not claimed); STALE DATA amber; CLOSED red.
const DOT: Record<BadgeTone, string> = {
  live: "bg-[var(--color-buy)] shadow-[0_0_6px_var(--color-buy)]",
  open: "bg-[var(--color-buy)]",
  stale: "bg-amber-500",
  closed: "bg-[var(--color-sell)]",
};

export function Header() {
  const { data: market } = useMarketStatus();
  const { pathname } = useLocation();
  const report = useDataAge((s) => s.report);
  let badge: Badge;
  try {
    badge = liveBadge(market?.isOpen, report, pathname);
  } catch {
    badge = market?.isOpen ? { label: "MCX OPEN", tone: "open", detail: null } : { label: "CLOSED", tone: "closed", detail: null };
  }

  return (
    <header className="safe-top sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-[var(--color-border)]">
      <div className="max-w-lg mx-auto px-4 py-3 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold bg-gradient-to-r from-[var(--color-primary)] to-indigo-600 bg-clip-text text-transparent">
            Kumar Signals Pro
          </h1>
          <p className="text-[11px] text-[var(--color-muted)] -mt-0.5">MCX Crude Oil &amp; Natural Gas</p>
        </div>
        <div className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${badge.tone === "stale" ? "bg-amber-100 text-amber-900" : "bg-[var(--color-surface-soft)]"}`}>
          <span className={`h-2 w-2 rounded-full ${DOT[badge.tone]}`} />
          <span>{badge.label}</span>
          <span className="text-[var(--color-muted)] font-normal">{badge.detail ?? market?.timeLabel}</span>
        </div>
      </div>
      {/* Only renders on pages outside the six main tabs. */}
      <LiveControl />
    </header>
  );
}
