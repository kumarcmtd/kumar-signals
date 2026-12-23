// The Opportunity Radar's historical audit (docs/radar-audit.md), copied by hand from GitHub run 51411648312
// (scripts/audit/radarAudit.ts, commit 06e5dab -- after the 0.7 ATR zone-width fix, 23 Dec 2026). Global Dukascopy NYMEX CFD candles at a smooth
// USDINR stood in for MCX history (none is available): a study of the radar's logic, not MCX fills. Option
// results are Black-76 MODELLED premiums. One predeclared configuration; nothing was tuned on these numbers.

export interface RadarMarketFacts {
  moves: { rallies: [number, number, number, number]; selloffs: [number, number, number, number] };
  recall: [number, number];
  medianLeadMin: [number, number];
  readings: number;
  precision: number;
  chance: number;
  byQuality: { Strong: number; Moderate: number; Weak: number };
  perSession: number;
  missedWhy: [string, number][];
  bigMissed: { at: string; dir: "rally" | "sell-off"; atr: number; reason: string }[];
  cells: number;
  adjustedP: number;
  steadyCells: string[];
}

export const RADAR_AUDIT = {
  run: 51411648312,
  commit: "06e5dab",
  date: "2026-12-23",
  data: "Dukascopy NYMEX CFD 5-minute candles, 2017–2026, MCX hours, smooth USDINR — a study of the radar's logic, not MCX prices",
  moveRule: "a major move = 3 one-hour ATRs within 12 hours from a swing point; a reading is right when price goes 1.5 ATR its way before 1 ATR against within 12 hours",
  markets: {
    CRUDEOIL: {
      moves: { rallies: [1489, 1185, 226, 78], selloffs: [1347, 1005, 262, 80] },
      recall: [94.8, 94.1],
      medianLeadMin: [300, 240],
      readings: 50104,
      precision: 39.0,
      chance: 39.0,
      byQuality: { Strong: 38.6, Moderate: 38.7, Weak: 39.7 },
      perSession: 19.5,
      missedWhy: [["already extended when seen", 120], ["began between sessions (gap)", 21], ["confirmation rule too strict", 7], ["data missing", 5], ["confirmation too late", 3], ["no zone / no structure", 2]],
      bigMissed: [
        { at: "2026-02-27 23:00", dir: "rally", atr: 9.2, reason: "began between sessions (gap)" },
        { at: "2017-05-05 09:00", dir: "rally", atr: 4.9, reason: "already extended when seen" },
        { at: "2021-06-10 19:00", dir: "sell-off", atr: 6.4, reason: "already extended when seen" },
        { at: "2021-11-25 23:00", dir: "sell-off", atr: 5.5, reason: "data missing" },
      ],
      cells: 36,
      adjustedP: 0.96,
      steadyCells: [],
    },
    NATURALGAS: {
      moves: { rallies: [1349, 1136, 149, 64], selloffs: [1421, 1089, 253, 79] },
      recall: [95.3, 94.4],
      medianLeadMin: [255, 180],
      readings: 50334,
      precision: 39.1,
      chance: 39.0,
      byQuality: { Strong: 39.1, Moderate: 39.1, Weak: 39.2 },
      perSession: 19.6,
      missedWhy: [["already extended when seen", 90], ["began between sessions (gap)", 25], ["confirmation rule too strict", 10], ["data missing", 9], ["confirmation too late", 6], ["no zone / no structure", 3]],
      bigMissed: [
        { at: "2025-10-24 23:00", dir: "rally", atr: 18.7, reason: "data missing" },
        { at: "2019-10-25 18:00", dir: "rally", atr: 16.4, reason: "already extended when seen" },
        { at: "2025-12-23 23:00", dir: "sell-off", atr: 5.9, reason: "began between sessions (gap)" },
        { at: "2017-04-21 16:00", dir: "sell-off", atr: 5.7, reason: "already extended when seen" },
      ],
      cells: 36,
      adjustedP: 1,
      steadyCells: [],
    },
  } satisfies Record<"CRUDEOIL" | "NATURALGAS", RadarMarketFacts>,
} as const;
