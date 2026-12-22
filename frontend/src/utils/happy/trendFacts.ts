// How often the futures price was higher / lower after each trend-map score,
// counted on 2017-2026 history by scripts/trend-study.ts (the "Trend-map
// study" GitHub workflow) with the same rule the page uses. Copied from its
// output; re-run the workflow to check. Price direction only -- not the
// chance that an option buy makes money.

export interface TrendFact {
  /** Timeframes up minus timeframes down. */
  score: number;
  /** Past moments with this score (finished 5-minute candles). */
  n: number;
  /** % of them with the price higher / lower one hour later. */
  up1: number;
  dn1: number;
  /** % higher / lower at the day's last candle. */
  upC: number;
  dnC: number;
}

export const TREND_MEASURED = "2017–2026";

// Measured 22 Dec 2026: 448,131 Crude and 440,397 NG moments. Every score
// came out close to 50/50 an hour later (and at the close), in 2017-21 and
// 2022-26 alike, and a high 15-minute volume changed it by 1-2 points at most:
// the trend so far does not predict the next hour.
export const TREND_FACTS: Record<"CRUDEOIL" | "NATURALGAS", TrendFact[]> = {
  CRUDEOIL: [
    { score: -6, n: 45588, up1: 49.4, dn1: 49.5, upC: 50.4, dnC: 49.2 },
    { score: -5, n: 31231, up1: 50.4, dn1: 48.3, upC: 50.7, dnC: 48.8 },
    { score: -4, n: 26388, up1: 50.8, dn1: 47.9, upC: 53.8, dnC: 45.8 },
    { score: -3, n: 28008, up1: 50.6, dn1: 48.1, upC: 51.4, dnC: 48.2 },
    { score: -2, n: 21970, up1: 50, dn1: 49, upC: 50.2, dnC: 49.4 },
    { score: -1, n: 27005, up1: 51.2, dn1: 47.6, upC: 52, dnC: 47.5 },
    { score: 0, n: 21934, up1: 50.8, dn1: 47.9, upC: 52.5, dnC: 47.1 },
    { score: 1, n: 27218, up1: 50.2, dn1: 48.6, upC: 51.2, dnC: 48.4 },
    { score: 2, n: 22901, up1: 50.5, dn1: 47.9, upC: 52.6, dnC: 46.9 },
    { score: 3, n: 29718, up1: 50.5, dn1: 48.1, upC: 52.5, dnC: 47.1 },
    { score: 4, n: 30926, up1: 50.8, dn1: 47.7, upC: 53.2, dnC: 46.3 },
    { score: 5, n: 38312, up1: 49.9, dn1: 48.6, upC: 52.4, dnC: 47 },
    { score: 6, n: 66248, up1: 49.2, dn1: 49, upC: 50.2, dnC: 49.2 },
  ],
  NATURALGAS: [
    { score: -6, n: 52929, up1: 48.7, dn1: 49.6, upC: 45.6, dnC: 53.8 },
    { score: -5, n: 36129, up1: 48.4, dn1: 50.1, upC: 48.5, dnC: 51.1 },
    { score: -4, n: 28996, up1: 48.7, dn1: 50, upC: 48.7, dnC: 50.9 },
    { score: -3, n: 29950, up1: 48.4, dn1: 50.3, upC: 48.4, dnC: 51.3 },
    { score: -2, n: 21668, up1: 46.9, dn1: 52.1, upC: 47.5, dnC: 52.1 },
    { score: -1, n: 25411, up1: 49, dn1: 50.1, upC: 48.2, dnC: 51.5 },
    { score: 0, n: 20349, up1: 48.8, dn1: 50.1, upC: 49.2, dnC: 50.4 },
    { score: 1, n: 25566, up1: 49.5, dn1: 49.3, upC: 48.7, dnC: 50.9 },
    { score: 2, n: 21415, up1: 50.4, dn1: 48.3, upC: 48.5, dnC: 51.3 },
    { score: 3, n: 28055, up1: 50.8, dn1: 47.9, upC: 49.4, dnC: 50.2 },
    { score: 4, n: 28584, up1: 49.4, dn1: 49.4, upC: 49.2, dnC: 50.4 },
    { score: 5, n: 33075, up1: 50.7, dn1: 48.2, upC: 49.5, dnC: 50 },
    { score: 6, n: 57670, up1: 49.1, dn1: 49.6, upC: 49, dnC: 50.6 },
  ],
};
