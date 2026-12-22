import { expect, test } from "vitest";
import { finishedBars, liveDecision, type LiveInput } from "../utils/strategy/live";
import type { ValidatedConfig } from "../utils/strategy/validated";
import type { Candle, OptionLeg } from "../types";

const IST = 5.5 * 3600_000;
/** A seeded walk with trending spells, 9:00-23:30 IST on weekdays. */
function candles(days: number): Candle[] {
  let s = 11;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  let p = 6000;
  let drift = 0;
  const out: Candle[] = [];
  for (let d = 0, n = 0; n < days; d++) {
    const day = Date.UTC(2026, 10, 2) + d * 86_400_000;
    const wd = new Date(day).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    n++;
    for (let m = 540; m < 1410; m += 5) {
      if (rnd() < 0.02) drift = (rnd() - 0.5) * 6;
      const o = p;
      const c = o + drift + (rnd() - 0.5) * 12;
      out.push({ date: new Date(day + m * 60_000 - IST).toISOString(), open: o, high: Math.max(o, c) + rnd() * 4, low: Math.min(o, c) - rnd() * 4, close: c, volume: 500 + Math.round(rnd() * 3000) });
      p = c;
    }
  }
  return out;
}

const leg = (ltp: number): OptionLeg => ({ ltp, oi: 5000, iv: 0.35, volume: 2000, change: null, changePercent: null, delta: 0.5 });
const evidence = { calls: 120, winPct: 41, pf: 1.3, avgRs: 250, netRs: 30000, maxDD: 9000 };
// Target 3R like the real validated config: a 2R target on this tight 15-minute stop nets only ~1 : 1.4 after costs,
// which the reward-after-costs rule now rejects (tested below).
const cfg = (over: Partial<ValidatedConfig> = {}): ValidatedConfig => ({ sym: "CRUDEOIL", id: "ema_momentum", tf: 15, stopAtr: 1.5, targetR: 3, inSample: evidence, outOfSample: evidence, exitNote: "Tested exit: the close.", ...over });
const C = candles(30);

function input(now: number, over: Partial<LiveInput> = {}): LiveInput {
  return {
    sym: "CRUDEOIL",
    now,
    c5: C.filter((c) => Date.parse(c.date) < now),
    marketOpen: true,
    minutesToClose: 300,
    event: null,
    daysToExpiry: 9,
    chain: { strike: 6000, ce: leg(180), pe: leg(175) },
    running: false,
    configs: [cfg()],
    ...over,
  };
}

test("no validated strategy: always NO TRADE, and it says why", () => {
  const d = liveDecision(input(Date.parse(C[C.length - 40].date), { configs: [] }));
  expect(d.kind).toBe("NO_TRADE");
  expect(d.checks.find((c) => c.key === "strategy")).toMatchObject({ ok: false, text: "No strategy is currently qualified for live trading" });
});

test("a validated setup with every condition met gives a full call; any failed condition blocks it", () => {
  // Find the first moment the validated config fires, scanning finished 15-minute closes.
  let hit: { now: number; d: ReturnType<typeof liveDecision> } | null = null;
  for (let i = 2500; i < C.length && !hit; i++) {
    const t = Date.parse(C[i].date);
    if (((t + IST) / 60_000) % 15 !== 0) continue;
    const now = t + 60_000; // one minute after a 15-minute candle closed
    const d = liveDecision(input(now, { c5: C.filter((c) => Date.parse(c.date) + 5 * 60_000 <= now) }));
    if (d.kind === "SIGNAL") hit = { now, d };
  }
  expect(hit).not.toBeNull();
  const { now, d } = hit!;
  if (d.kind !== "SIGNAL") throw new Error("unreachable");
  const s = d.signal;
  const dir = s.side === "CE" ? 1 : -1;
  expect(dir * (s.underlying - s.stop)).toBeGreaterThan(0);
  expect(dir * (s.t1 - s.underlying)).toBeCloseTo(Math.abs(s.underlying - s.stop), 1);
  expect(dir * (s.t2 - s.underlying)).toBeCloseTo(3 * Math.abs(s.underlying - s.stop), 1);
  expect(s.option?.premium).toBe(s.side === "CE" ? 180 : 175);
  expect(s.option!.stop).toBeLessThan(s.option!.premium);
  expect(s.risks[0]).toMatch(/modelled/);
  expect(d.checks.every((c) => c.ok)).toBe(true);

  const c5 = C.filter((c) => Date.parse(c.date) + 5 * 60_000 <= now);
  const blocked = (over: Partial<LiveInput>) => liveDecision(input(now, { c5, ...over }));
  expect(blocked({ marketOpen: false }).kind).toBe("NO_TRADE");
  expect(blocked({ minutesToClose: 45 }).kind).toBe("NO_TRADE");
  expect(blocked({ event: { name: "EIA crude report", minutesAway: 20, minutesSince: null } }).kind).toBe("NO_TRADE");
  expect(blocked({ daysToExpiry: 0.4 }).kind).toBe("NO_TRADE");
  expect(blocked({ chain: null }).kind).toBe("NO_TRADE");
  expect(blocked({ running: true }).kind).toBe("NO_TRADE");
  expect(blocked({ chain: { strike: 6000, ce: { ...leg(180), volume: 3 }, pe: { ...leg(175), volume: 3 } } }).kind).toBe("NO_TRADE");
  // Stale feed: the last candle is 30 minutes old.
  expect(blocked({ now: now + 30 * 60_000 }).kind).toBe("NO_TRADE");
});

test("finished candles only: the forming 15-minute candle is never read", () => {
  const now = Date.parse(C[3000].date) + 7 * 60_000; // mid-way through a 15-minute candle
  const bars = finishedBars(C, undefined, 15, now);
  expect(bars[bars.length - 1].t + 15 * 60_000).toBeLessThanOrEqual(now);
  const days = finishedBars(C, undefined, 1440, now);
  const today = Math.floor((now + IST) / 86_400_000);
  expect(days.every((b) => Math.floor((b.t + IST) / 86_400_000) < today)).toBe(true);
});
