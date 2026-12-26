# AI-BEST Opportunity Radar — audit, design, results, deployment

Status: **on the development branch only — not deployed.** Ai Happy is not touched. The existing V1 engine and the
V2 panel are kept unchanged. The radar sits behind `FEATURES.AI_BEST_RADAR` (off = the page as before).

Every historical number below comes from GitHub Actions run 51919592303. The radar rules were fixed at commit
`110d25c` before that run; nothing was tuned on its results.

The data limits apply to every number:
- Prices are Dukascopy 1-minute candles converted to rupees, not MCX quotes.
- Options are **modelled** (Black-76, tested spread), not exchange fills.
- News and weather have **no usable history**, so only the EIA report could act as a catalyst in the replay.

## 1. Why AI-BEST missed rallies, and why V2 failed (from the earlier audits)

**The existing engine** (run 51540071249, training years only):

| | Crude | NG |
|---|---|---|
| Big moves where a setup fired before halfway | 65.9% | 59.6% |
| …and also passed every check before halfway | 3.1% | 0.5% |

The causes:
- **The 75-point score gate** blocked 93–97% of triggers. Mean scores were only 55–73, and the catalyst part was stuck at 8/25 without news history.
- **VWAP and slower trends** cost reversal setups points: 41–46% were on the "wrong" side of VWAP and 54–60% were against the slower trends.
- **Momentum looked extended** far more often than it fired (Crude: 29,334 extended minutes against 1,406 triggered), because of a 2.5-ATR5-from-VWAP rule.
- **The ₹2,000 target** needed a median move of 3.0 ATR5 (Crude) and 3.2 ATR5 (NG); the median best move inside a trade was about 1.0 ATR5.
- **A missing or illiquid option** replaced the whole opportunity with NO TRADE.

**V2 engines A, B and C** (runs 51542530019, 51544005490 and 51544551344):
- Every engine and threshold lost money in training, with profit factor 0.30–0.48 per market.
- Their entries were no better than a random entry minute.
- All six thresholds stayed null, so V2 is detection only.

**What the radar fixes in the architecture:**
- It takes every V1 and V2 setup **before** the score gate, option check and risk rules.
- It has no VWAP veto and no 1-hour or 4-hour permission.
- It applies one do-not-chase rule to every setup (1 ATR5 past the trigger, or 2 ATR5 from where the move began), replacing the VWAP-distance rule.
- The ₹2,000 target is information, not a condition.
- A missing option chain never removes an opportunity.

## 2. Design (`frontend/src/utils/aiBestRadar/`)

**Layer A — detection**

Setups covered on 1m, 3m and 5m, CE and PE independently:
- strong support bounce and strong resistance rejection;
- failed breakdown or breakout (sweep and reclaim);
- previous-day high or low break, and day-high or day-low break;
- opening-range break, range break, and zone break;
- breakout retest;
- momentum expansion;
- **strong volume candle** (new);
- VWAP reclaim or rejection;
- **sudden reversal** (new);
- shallow-pullback continuation;
- news, weather and EIA moves.

Sources: the V1 scanner, V2 engines A, B and C, and three radar detectors (`detectors.ts`: strong volume candle, sudden reversal, breakout retest).

- **Merging:** signals describing the same move merge into one opportunity. "Same move" means same side, same group and levels within 0.3 ATR5 (`collect.ts`).
- **Stages:**
  - EARLY = the first sign;
  - DEVELOPING = the trigger fired but the evidence is missing;
  - CONFIRMED = trigger plus evidence on finished candles;
  - EXTENDED = do not chase.
- **Strength** (0–100) ranks the evidence from six price-based parts; it is never a probability (`strength.ts`).
- **Headlines** follow a fixed rule:
  - STRONG BULLISH / BEARISH OPPORTUNITY = CONFIRMED, strength 70+, volume or range expansion, and two or more pieces of evidence;
  - BULLISH / BEARISH OPPORTUNITY = other CONFIRMED setups;
  - BREAKOUT / BREAKDOWN FORMING, MOMENTUM EXPANSION, POSSIBLE REVERSAL, or EARLY BULLISH / BEARISH SETUP = EARLY and DEVELOPING setups, by group;
  - EXTENDED — DO NOT CHASE.

**Layer B — manual trading information** (`manual.ts`), for each opportunity:
- option from the live chain: ATM or ITM, bid, ask, spread, volume, OI, delta and expiry;
- estimated premium entry, with a "skip above" price;
- stop at the setup's invalidation (at least 0.5 ATR5; flagged when wider than 1.5 ATR5);
- T1 at 1 ATR5 and T2 at 2 ATR5, or just before an opposing zone;
- extended target where the ₹ target (₹2,000 net by default) would be met, with how far the future must move;
- profit after every charge, maximum loss, R:R and time;
- every execution restriction: not confirmed yet, extended, session, stale data, option problems, wide stop, close opposing level.

**Page:** the radar panel is the first card on /ai-best. It shows the strongest bullish and bearish opportunity, the full list, layer B on tap, data freshness, slower-trend context and the measured results.

## 3. Historical audit (2023–26; training 2023–24, validation 2025, out-of-sample 2026)

**How it was measured:**
- **Alert:** an opportunity of one side and setup group appears or reaches a new stage. The same side, group and stage counts again only after 15 minutes.
- **Reference:** the next minute's open.
- **Stop:** the invalidation, kept between 0.5 and 1.5 ATR5.
- **Random:** the same day, side and stop distance at a random minute.

**Detection: big moves (3+ ATR5) first flagged before half their size**

| | Crude 2025 / 2026 | NG 2025 / 2026 |
|---|---|---|
| Any live stage | 99.8% / 99.9% (chance 98.9 / 99.0) | 99.9% / 99.9% (chance 99.3 / 99.2) |
| CONFIRMED | 94.5% / 95.5% (chance 85.3 / 86.2) | 95.1% / 95.8% (chance 88.0 / 87.6) |
| STRONG headline | 58.7% / 57.7% (chance 56.8 / 58.4) | 65.6% / 64.9% (chance 64.4 / 63.4) |
| Median minutes before halfway (any / CONFIRMED) | 32–35 / 24–27 | 31–32 / 23–24 |

The radar sees almost every move early. But it raises about 300–350 alerts a session across sides, groups and stages. Random flags at that rate would catch nearly as many. CONFIRMED beats chance by 7–10 points; STRONG matches chance. Training 2023–24 shows the same picture.

**Alert quality: +1 ATR5 (T1) before the stop, radar against random**

| | Crude 2025 / 2026 | NG 2025 / 2026 |
|---|---|---|
| CONFIRMED | 45.7 / 46.1 vs 46.9 / 46.9 | 46.3 / 46.3 vs 47.4 / 46.6 |
| STRONG bullish | 40.1 / 42.2 vs 43.6 / 44.3 | 43.0 / 43.3 vs 45.0 / 44.3 |
| STRONG bearish | 44.0 / 42.1 vs 44.0 / 44.4 | 42.8 / 40.9 vs 44.3 / 42.2 |

- MFE and MAE (the furthest move for and against in 60 minutes) are within about 0.1 ATR5 of random.
- **Sudden reversals** are the only setup above random in both markets in 2025–26: 53–56% vs 51–52% for +1 ATR5 first, and about 33% vs 29–30% for +2 ATR5. That is small. With about 26 setup groups compared, one group looking better is partly expected by chance.
- Retests, bounces, pullback continuations and day-extreme breaks were slightly **below** random.

**Trading the alerts (information only; modelled options, every charge)**

| Book | Crude 2025 / 2026 | NG 2025 / 2026 |
|---|---|---|
| Every CONFIRMED alert, profit factor | 0.14 / 0.24 | 0.10 / 0.11 |
| Every STRONG alert, profit factor | 0.18 / 0.33 | 0.10 / 0.13 |

Every book loses, and loses slightly more than random timing. A round trip in the option costs about 0.4 ATR5 (Crude) to 1 ATR5 (NG), and the alerts carry no measurable directional edge to pay for it.

**Conclusion:**
- The radar meets the visibility goal: it flags nearly every rally and sell-off early, on both sides, and never hides one behind a gate.
- It is **not** a predictor. What follows its alerts is no better than random, so blind entries lose.
- It is a map for your own chart reading, as you intended. Nothing in it is marked validated or profitable.

## 4. Data sources and what is missing

**Live, as already audited:**
- MCX futures 1-minute candles with the server's data time, and 5-minute candles;
- the live option chain (bid, ask, volume, OI);
- the exchange lot list;
- the news feed, with merged duplicates and publication times;
- GFS and ECMWF degree-day snapshots every 3 hours;
- the EIA calendar.

**Missing for the historical test:**
- a news archive and a weather-model archive (Engine C's news and weather moves could not be tested);
- MCX option quotes (options were modelled);
- MCX tick volume (Dukascopy tick volume was used).

## 5. Tests and checks

- **New tests:** 19 radar tests covering:
  - each new detector, the stage mapping, merging and headlines;
  - a missing chain keeping every opportunity;
  - no look-ahead, both sides, and no BUY or SELL;
  - layer B targets and stops;
  - isolation from Ai Happy and the feature switch.
- **Full suites:** frontend 106 files / 1,174 tests, worker 30 / 131. Both type checks are clean, lint has the same 32 old warnings, and the build works. The GitHub test run on the branch passed (51919592233).
- **Regression in a browser (made-up data):**
  - Ai Happy's 24 panels are identical to main from before AI-BEST.
  - All 45 pages load with no errors or tripped guards.
  - The radar is first on /ai-best; with the switch off it is gone, and V1 and V2 still show.
  - No V2 or radar record is saved, Ai Happy's saved data is untouched, and there is no BUY or SELL wording.

## 6. Deployment (after approval only)

1. Push the approved branch commit to `main`. The "Deploy Worker" GitHub Action builds and deploys, and "Tests" runs again.
2. Check that the deploy log reports a new worker version.
3. On the phone, open Ai Super Fast and check that "App version" shows the new build time, then reload /ai-best.
4. To switch the radar off, set `AI_BEST_RADAR: false` in `frontend/src/config/features.ts` and deploy. Or roll back to `439666a`.
