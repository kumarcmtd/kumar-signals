// Detector 5: STRONG RESISTANCE REJECTION (bearish) -- the mirror of detector 1 at a resistance known before the
// visit: WATCH when price is back at it, EARLY on an upper rejection wick, a failed attempt higher or a bearish
// displacement candle, CONFIRMED on a close below everything the visit has made. A normal pullback inside an
// ongoing uptrend is not a rejection: while its own timeframe makes higher highs and lows, it confirms only on a
// close below the last swing low. A close through the resistance (or a 0.25 ATR sweep above it) hands the visit
// to the failed-breakout detector.

import type { Series } from "../radar/series";
import type { LevelsAt } from "./levels";
import { levelReversal } from "./supportReversal";

export const resistanceRejection = (s: Series, t: number, lv: LevelsAt) => levelReversal(s, t, lv, -1, "resistanceRejection", { level: "resistance", up: "below", swing: "low" });
