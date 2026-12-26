# AI-BEST Opportunity Radar — audit, design, results, deployment

**Status**
- The first radar is live (deployed from commit `d12a69f`).
- **Radar v2 — the fixes from the December 2026 audit in section 1 — is on the development branch only. It is not deployed.**
- Ai Happy is not touched. The V1 engine and the V2 panel are unchanged. V2 and the radar stay detection-only: no orders, no trade records, no execution permission.
- The radar sits behind `FEATURES.AI_BEST_RADAR` (off = the page as before).

The data limits apply to every historical number:
- Prices are Dukascopy 1-minute candles (USD × a smoothed USDINR), not MCX quotes. **Every result here is simulated; none is an actual MCX trading result.**
- Options are **modelled** (Black-76, tested spread, liquidity assumed), not exchange fills.
- News and weather have **no timestamped history**, so only the EIA report could act as a catalyst in the replay. The news and weather engines are not historically validated.

## 1. Audit v2 (December 2026)

Training run 51925996291 (commit `2815c63`) and final run 51926897293 (commit `30c8e46`). The radar rules and the low-evidence rule were fixed before each run, and nothing was tuned on the final run.

### 1.1 Root causes found

| # | Problem | Effect | Where |
|---|---|---|---|
| 1 | `sameMove()` merged every momentum and continuation signal of one side, and every level-less signal of one kind. The merged item took the most advanced stage. | Two independent rallies showed as one item. A fresh CONFIRMED rally could sit inside an older item labelled "EXTENDED — DO NOT CHASE". | `collect.ts` |
| 2 | Items were rebuilt every minute with no lasting identity and no outcome, and the list stopped at 12 without saying so. | One opportunity could not be followed; ended setups just vanished; extra items were hidden. | `radar.ts`, `RadarPanel.tsx` |
| 3 | V2 Engine C returned WATCH for a headline or a forecast revision even on a flat market. | A news item with no price reaction showed as an EARLY "News-driven move". | `scan.ts` |
| 4 | A stale 1-minute feed kept producing items. | Old setups looked live. | `radar.ts` |
| 5 | Repeated 1-minute candles (same start time) were not removed. | Volume and ranges counted twice. | `aiBestV2/reliability.ts` |
| 6 | The radar's copy of the zones accepted one-touch zones. | "Strong" levels from a single candle. | `scan.ts` |
| 7 | **Audit harness bug** (scripts only): opening ranges were computed for the next IST day. | Opening-range breakouts and their retests were never replayed in the earlier V2 and radar audits. Found by the new repaint check. | `replayV2.ts`, `replayRadar.ts` |

### 1.2 Corrections (surgical, detection only)

- **sameMove** (`collect.ts`): same side and setup group; anchors (the level, else the origin; the trigger for momentum and continuation) within 0.5 ATR5; triggers within 0.75 ATR5; latest events within 30 minutes, or both still waiting for confirmation; an EARLY reading never merges with an EXTENDED one. The same move seen on 1m, 3m, 5m and 15m, or by V1, V2 and the radar, is still one item (tested).
- **Lifecycle** (`lifecycle.ts`, `useRadarLifecycle.ts`; browser memory only, nothing stored or sent):
  - lasting IDs such as `CR-1957-CE-CNIC` (market, IST minute first seen, side, hash);
  - EARLY / DEVELOPING / CONFIRMED / EXTENDED / INVALIDATED / COMPLETED;
  - INVALIDATED = a finished 1-minute candle after the item was first shown trades through the invalidation;
  - COMPLETED = +2 ATR5 from the price at confirmation (T1 = +1 ATR5 is noted on the way);
  - an ended setup is never listed again, but a new sweep after it is a new opportunity.
- **Phases** (`kit.ts`): early reversal, confirmed reversal, trend continuation, breakout, momentum burst, catalyst reaction.
- **Timeframes:** the 15-minute frame adds reversals only. 15m–4h trends are context and never block or permit anything (tested).
- **Catalysts:** news and weather items need a price reaction to appear. The catalyst line shows the reaction in ATR5 and says that a catalyst never makes an opportunity by itself. Finer news tags (OPEC+, sanctions, supply disruption, pipeline, shipping / Hormuz, refinery, inventory data, LNG, gas storage, production, freeze-offs, temperature) are display only.
- **Levels:** radar zones need two genuine tests.
- **Data quality:** a 1-minute feed more than 3 minutes old gives DATA UNAVAILABLE; repeated candles are removed and counted in the reliability list; a missing option chain never removes an item (tested).
- **Low-evidence list** (`evidence.ts`): setup families measurably worse than random minutes in 2023–24 training (rule in 1.3) are shown in their own section and never get a STRONG label. Nothing is hidden.
- **Panel:** ID, phase and life chips; first-seen time (IST); trigger, current price and invalidation; sections for live, extended, recent outcomes (90 minutes) and low-evidence setups. Each section shows 8, then "Show all N". Strength is labelled "not a probability of winning".

### 1.3 How it was measured (`scripts/aibestRadar/audit2.ts`)

- **Periods** (one market × one period per job):
  - 2021–22: **untouched** — never loaded or scored by any AI-BEST audit before;
  - 2023–24: **training** — the only period used to choose anything (the low-evidence list);
  - 2025 to 24 Dec 2026: **validation** — seen in earlier audits; nothing chosen on it.
- **Low-evidence rule**, fixed before the training run: 300+ alerts AND a +1-ATR5-before-stop rate below random minutes with z ≤ −2.5 AND a median 60-minute favourable move at least 0.05 ATR5 below random. It picked 10 families in each market.
- **NEW** (this fix) against **OLD** (a frozen copy of the deployed `d12a69f`), on the same minutes and through the same lifecycle tracker.
- **Baselines:** a 1-hour breakout (5-minute close beyond the last 12 candles) and a 1-hour-extreme reversal candle, each with a 15-minute cool-down per side.
- **Alert** = an opportunity ID reaching a stage for the first time. Reference = the next minute's open. Stop = the invalidation, kept between 0.5 and 1.5 ATR5. A stop and a target in the same minute count as the stop.
- **Random** = the same day, side and stop distance at a random minute.
- **Big move** = 3+ five-minute ATRs. **Chance** = random flags of that side at the same rate landing between 10 minutes before the move and its halfway point.
- **Option books** (modelled, every charge): the first fresh alert of each kind; one position at a time, at most 3 a day, ₹4,000 daily loss limit, 15-minute pause after a stop.
- **Repaint check:** about one minute in a thousand is re-scanned on candles cut at that minute and compared with the replay.

### 1.4 Results — Crude Oil (simulated)

| Measure | 2021-22 untouched OOS | 2023-24 training | 2025-26 validation |
|---|---|---|---|
| Sessions · big moves · repaint differences | 516 · 3262 · 0 of 451 | 516 · 3261 · 0 of 449 | 512 · 3223 · 0 of 446 |
| **Detection before halfway** (radar vs random flags at the same rate) |  |  |  |
| NEW CONFIRMED, main list | 79.4 vs 77.9 (68/session) | 79.8 vs 77.3 (70/session) | 82.0 vs 77.7 (69/session) |
| NEW CONFIRMED, all | 94.4 vs 91.5 (132/session) | 93.7 vs 90.8 (132/session) | 95.1 vs 91.8 (137/session) |
| OLD CONFIRMED | 94.7 vs 91.8 (135/session) | 93.9 vs 91.1 (134/session) | 95.2 vs 92.0 (139/session) |
| NEW STRONG headline | 42.6 vs 46.2 (22/session) | 46.1 vs 45.8 (23/session) | 48.5 vs 48.1 (24/session) |
| OLD STRONG headline | 56.2 vs 65.7 (44/session) | 58.9 vs 64.5 (44/session) | 63.2 vs 69.5 (51/session) |
| Baseline: 1-hour breakout | 39.8 vs 40.8 (18/session) | 39.1 vs 41.5 (20/session) | 39.7 vs 40.8 (19/session) |
| Baseline: 1-hour-extreme reversal candle | 41.4 vs 27.5 (10/session) | 39.6 vs 25.6 (10/session) | 40.1 vs 26.2 (10/session) |
| Median minutes before halfway (CONFIRMED) | 26 | 25 | 26 |
| Same big moves: only NEW · only OLD (CONFIRMED) | 0.2% · 0.5% | 0.3% · 0.5% | 0.3% · 0.4% |
| **+1 ATR5 before the stop, %** (alert vs random) |  |  |  |
| NEW CONFIRMED, main list | 48.9 vs 50.3 | 49 vs 49.1 | 49 vs 50.2 |
| NEW CONFIRMED, low-evidence | 44.5 vs 46.9 | 44 vs 46.4 | 44.5 vs 46.2 |
| OLD CONFIRMED | 46.7 vs 48 | 46.6 vs 47.7 | 46.7 vs 47.7 |
| NEW STRONG headline | 46.2 vs 48.1 | 46.1 vs 46.9 | 46.1 vs 47.7 |
| OLD STRONG headline | 43.9 vs 45.3 | 43.5 vs 45 | 43.4 vs 44.8 |
| Baseline: 1-hour breakout | 45.9 vs 49.2 | 46.5 vs 49.1 | 46.8 vs 49.6 |
| Baseline: reversal candle | 45.8 vs 46.5 | 45.7 vs 44.3 | 45.6 vs 44.3 |
| Sudden reversals up · down (CONFIRMED) | 55.3 vs 52.1 · 53.9 vs 53.3 | 53.4 vs 50.7 · 54.5 vs 52.3 | 53.1 vs 52.8 · 54.4 vs 54 |
| Median 60-min MFE, ATR5 (NEW CONFIRMED main list vs random) | 1.48 vs 1.51 | 1.54 vs 1.53 | 1.46 vs 1.50 |
| **Noise** |  |  |  |
| NEW: opportunities / session · near-identical pairs on screen / session | 441.1 · 16.1 | 439.5 · 16.7 | 443.2 · 15.5 |
| OLD: opportunities / session · near-identical pairs on screen / session | 458.3 · 70.8 | 454.8 · 66.8 | 460.7 · 65.1 |
| NEW: false starts (invalidated before T1) · COMPLETED (T2) | 38.5% · 24.5% | 38.4% · 25% | 39.5% · 24% |
| **MODELLED option books** (PF · ₹ per trade vs random timing) |  |  |  |
| NEW CONFIRMED | 0.18 · -390 vs -349 | 0.14 · -280 vs -202 | 0.25 · -379 vs -335 |
| NEW STRONG | 0.29 · -360 vs -329 | 0.20 · -295 vs -259 | 0.34 · -346 vs -310 |
| OLD CONFIRMED | 0.16 · -383 vs -277 | 0.12 · -289 vs -264 | 0.23 · -384 vs -321 |
| OLD STRONG | 0.24 · -360 vs -240 | 0.17 · -281 vs -271 | 0.26 · -376 vs -312 |
| BASELINE 1-hour breakout | 0.26 · -348 vs -317 | 0.18 · -268 vs -251 | 0.30 · -344 vs -349 |

### 1.5 Results — Natural Gas (simulated)

| Measure | 2021-22 untouched OOS | 2023-24 training | 2025-26 validation |
|---|---|---|---|
| Sessions · big moves · repaint differences | 516 · 3583 · 0 of 410 | 516 · 3345 · 0 of 395 | 512 · 3408 · 0 of 407 |
| **Detection before halfway** (radar vs random flags at the same rate) |  |  |  |
| NEW CONFIRMED, main list | 86.1 vs 87.1 (102/session) | 86.9 vs 86.4 (96/session) | 87.3 vs 87.0 (99/session) |
| NEW CONFIRMED, all | 93.8 vs 93.1 (146/session) | 94.1 vs 93.0 (140/session) | 95.0 vs 93.3 (144/session) |
| OLD CONFIRMED | 93.8 vs 93.3 (148/session) | 94.2 vs 93.1 (141/session) | 95.3 vs 93.4 (145/session) |
| NEW STRONG headline | 65 vs 67.5 (46/session) | 64.6 vs 66.7 (44/session) | 63.8 vs 67.5 (45/session) |
| OLD STRONG headline | 68.8 vs 74.4 (59/session) | 69 vs 74 (57/session) | 68.9 vs 74.7 (59/session) |
| Baseline: 1-hour breakout | 35.9 vs 39.8 (18/session) | 36.5 vs 41.7 (18/session) | 37.1 vs 41.7 (18/session) |
| Baseline: 1-hour-extreme reversal candle | 34.6 vs 24.2 (9/session) | 38.7 vs 26.8 (10/session) | 39.5 vs 26.7 (10/session) |
| Median minutes before halfway (CONFIRMED) | 24 | 23 | 24 |
| Same big moves: only NEW · only OLD (CONFIRMED) | 0.4% · 0.4% | 0.4% · 0.4% | 0.3% · 0.6% |
| **+1 ATR5 before the stop, %** (alert vs random) |  |  |  |
| NEW CONFIRMED, main list | 46 vs 46.8 | 45.9 vs 47.1 | 46.5 vs 46.8 |
| NEW CONFIRMED, low-evidence | 48 vs 50.6 | 47.7 vs 51.2 | 48.5 vs 51.1 |
| OLD CONFIRMED | 46.5 vs 47.8 | 46.4 vs 47.9 | 47.1 vs 48 |
| NEW STRONG headline | 42.4 vs 44 | 42.4 vs 44.2 | 43 vs 43.7 |
| OLD STRONG headline | 43.2 vs 44.9 | 43.4 vs 44.9 | 44 vs 45.5 |
| Baseline: 1-hour breakout | 45.4 vs 49.6 | 44.7 vs 49.8 | 46.8 vs 50 |
| Baseline: reversal candle | 46.8 vs 44.9 | 45.8 vs 45.6 | 47.5 vs 45.5 |
| Sudden reversals up · down (CONFIRMED) | 53.9 vs 53 · 53.9 vs 53.1 | 53.3 vs 52.5 · 51.9 vs 52.4 | 53 vs 52.5 · 53.9 vs 52.3 |
| Median 60-min MFE, ATR5 (NEW CONFIRMED main list vs random) | 1.53 vs 1.54 | 1.52 vs 1.55 | 1.50 vs 1.53 |
| **Noise** |  |  |  |
| NEW: opportunities / session · near-identical pairs on screen / session | 450.0 · 16.5 | 438.3 · 15.5 | 445.8 · 16.8 |
| OLD: opportunities / session · near-identical pairs on screen / session | 460.3 · 67.7 | 449.8 · 64.1 | 458.0 · 64.2 |
| NEW: false starts (invalidated before T1) · COMPLETED (T2) | 38.5% · 26.1% | 39.3% · 24.9% | 38.7% · 25.3% |
| **MODELLED option books** (PF · ₹ per trade vs random timing) |  |  |  |
| NEW CONFIRMED | 0.08 · -725 vs -604 | 0.06 · -430 vs -369 | 0.11 · -481 vs -470 |
| NEW STRONG | 0.09 · -724 vs -668 | 0.06 · -431 vs -390 | 0.13 · -472 vs -477 |
| OLD CONFIRMED | 0.06 · -754 vs -672 | 0.05 · -431 vs -388 | 0.11 · -497 vs -486 |
| OLD STRONG | 0.09 · -719 vs -657 | 0.06 · -431 vs -371 | 0.11 · -495 vs -472 |
| BASELINE 1-hour breakout | 0.08 · -720 vs -664 | 0.09 · -402 vs -400 | 0.17 · -426 vs -487 |

### 1.6 What the numbers say

1. **No look-ahead:** 0 differences in 2,558 re-scanned minutes.
2. **Detection:** the radar flags nearly every big move before halfway, about 25 minutes early at the median. But it raises 130–146 CONFIRMED alerts a session, and random flags at that rate would catch 91–93%. The gain over chance is 1–3 points.
3. **Forward outcome:** what follows an alert is no better than random minutes, in every period and market. Main-list CONFIRMED alerts reached +1 ATR5 before the stop 0.1–1.4 points *less* often than random.
4. **The low-evidence list held out of sample:** the families picked on 2023–24 stayed 1.7–2.6 points below random in untouched 2021–22 and in 2025–26, in both markets. The main list moved closer to random, but not above it.
5. **Duplicates:** near-identical pairs shown together fell from 64–71 to 15–17 a session. Opportunities per session and detection hardly changed (only 0.2–0.6% of big moves were caught by one version and not the other).
6. **STRONG** is rarer in NEW (low-evidence families cannot be STRONG) and is still no better than chance at detection or random at follow-through.
7. **Option books** lose in every period and market (PF 0.05–0.34). 23 of the 24 radar books did worse than random timing.
8. **Small, consistent signs only:** sudden reversals were above random in 11 of 12 market × period × side cells, by 0.3–3.2 points. The simple reversal-candle baseline beat chance at detection by 10–14 points with 9–10 alerts a session. With about 30 groups compared, these are leads for future research, not edges, and neither would pay option costs.

### 1.7 Before and after (same minutes, same tracker)

| | OLD (deployed `d12a69f`) | NEW (this fix) |
|---|---|---|
| Independent rallies or sell-offs | merged into one item per side | separate opportunities (tested) |
| Fresh rally inside an older EXTENDED item | possible | never (tested) |
| Near-identical pairs on screen per session | 64–71 | 15–17 |
| Opportunities per session (tracker) | 450–461 | 438–450 |
| Big moves CONFIRMED before halfway | 93.8–95.3% | 93.7–95.1% |
| CONFIRMED: +1 ATR5 before the stop vs random | 46.4–47.1% vs 47.7–48.0% | main list 45.9–49.0% vs 46.8–50.3% |
| STRONG headlines per session | Crude 44–51, NG 57–59 | Crude 22–24, NG 44–46 |
| Lasting ID, INVALIDATED, COMPLETED | none | yes |
| More than 12 items | hidden without notice | "Show all N" |
| Headline or forecast with no price move | shown as EARLY | not shown |
| Stale 1-minute feed | old items shown | DATA UNAVAILABLE |

### 1.8 The other AI-BEST audits, re-run on this branch

- **V2 audit** (run 51925996272), with the opening-range fix:
  - big moves flagged before halfway: Crude 85.9% / 86.1% (2025 / 2026) and NG 86.3% / 85.2%, against about 97% for a random switch — unchanged;
  - unfiltered books: Crude PF 0.32 / 0.34, NG PF 0.34 / 0.35;
  - all six V2 thresholds stay null, so V2 stays detection only. The V2 training round was not repeated: even with opening-range setups included, the unfiltered 2023–24 books were PF 0.30–0.43.
- **V1 backtest** (run 51925996239): Crude 536 trades, PF 0.55; NG 123 trades, PF 0.59. The documented run had 527 / 0.57 and 122 / 0.61. The rules did not change: the earlier runs started on 24 Dec while that day's session was still trading, so they had only part of it. Still NOT VALIDATED.

### 1.9 Limitations

- **Simulated, not MCX:** Dukascopy CFD prices on the front NYMEX contract and a smoothed USDINR (yearly averages interpolated, a small FX look-ahead drift). MCX contract rolls, price limits and the MCX order book are not modelled.
- **Options are modelled:** real fills, spreads and liquidity can be worse.
- **News and weather cannot be validated:** there is no timestamped archive for OPEC+, sanctions, Hormuz or inventory headlines, or for GFS / ECMWF revisions, HDD / CDD, storage, LNG or freeze-offs. Only EIA release times were replayed. Headlines and forecast revisions never make an opportunity without a price reaction.
- **"Untouched" applies to AI-BEST:** some shared building blocks (pivots, zones, series) came from earlier projects whose audits used 2017–22 data.
- **Many comparisons:** about 30 setup groups and several stages were compared, so differences of 1–3 points are within what chance produces.
- **Memory only:** the lifecycle tracker lives in the browser. A reload starts it fresh, so setups that ended before the reload are not listed.

### 1.10 Recommendation

**A — safe for detection-only deployment.** The fixes correct what the screen shows (separate opportunities, lasting IDs, outcomes, no silent cap, no reaction-less news, no stale items). They pass every test, leave Ai Happy, V1 and V2 unchanged and keep the radar switch.

Not C: nothing passed a historical test that a paper trial could confirm. Not D: there is no out-of-sample evidence of an edge.

## 2. Earlier findings: why AI-BEST missed rallies, and why V2 failed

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

## 3. Design (`frontend/src/utils/aiBestRadar/`)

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

- **Merging:** signals describing the same move merge into one opportunity (`collect.ts`, rule in 1.2). The lifecycle tracker then gives each opportunity a lasting ID and an outcome (`lifecycle.ts`).
- **Stages:**
  - EARLY = the first sign;
  - DEVELOPING = the trigger fired but the evidence is missing;
  - CONFIRMED = trigger plus evidence on finished candles;
  - EXTENDED = do not chase;
  - INVALIDATED / COMPLETED = how it ended (lifecycle tracker).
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

**Page:** the radar panel is the first card on /ai-best. It shows the strongest bullish and bearish opportunity, the sections from 1.2 with every item available, layer B on tap, data freshness, slower-trend context and the measured results.

## 4. First radar audit (run 51919592303; superseded by section 1)

Kept as a record. This run used the replay with the opening-range bug (1.1, item 7), so opening-range breakouts and retests were missing, and the alert definition was different (an alert = a side, group and stage, counted again after 15 minutes).

**How it was measured then:**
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

## 5. Data sources and what is missing

**Live, as already audited:**
- MCX futures 1-minute candles with the server's data time, and 5-minute candles;
- the live option chain (bid, ask, volume, OI);
- the exchange lot list;
- the news feed, with merged duplicates and publication times;
- GFS and ECMWF degree-day snapshots every 3 hours;
- the EIA calendar.

**Missing for the historical test:**
- a timestamped news archive and weather-model archive, so Engine C's news and weather moves, the Crude news engine and the NG weather engine have no historical validation (1.9);
- MCX option quotes (options were modelled);
- MCX tick volume (Dukascopy tick volume was used).

## 6. Tests and checks

- **New tests** (`aiBestRadarLife.test.ts`, 29):
  - independent rallies, sell-offs, supports, resistances, breakouts, failed breaks, pullbacks and reversals stay separate; one move seen on 1m / 3m / 5m and by V1, V2 and the radar stays one;
  - a fresh rally is never hidden in an EXTENDED item; EARLY and EXTENDED never merge; keys are unique and `sameMove` is symmetric;
  - slower trends do not change the output; phases; V1 / V2 labels;
  - a headline on a flat market makes no item; a headline plus a real move does;
  - lifecycle: lasting IDs, INVALIDATED never re-listed, a later sweep is new, COMPLETED and T1, a candle touching both counts as INVALIDATED, candles before display and the forming candle are ignored, fade, keep and the daily reset;
  - data: repeated candles removed, a stale feed gives DATA UNAVAILABLE, a missing chain keeps every item;
  - the low-evidence list comes from training only and demotes a real family without hiding it; no storage, network or records; the feature switches.
- **Stale data and the header badge** (`aiBestStale.test.ts`, 14): the 3-minute rule and its edges; the text gives the last candle's IST time and the data's age; no paper signal from stale candles; header states (CLOSED, MCX OPEN, LIVE, STALE DATA); V2 and V1 rendered with stale data say "STALE — NOT A LIVE OPPORTUNITY", show no current status and hide the trade plan; with fresh data they are unchanged.
- **Earlier radar tests:** 19, unchanged and passing.
- **Full suites:** frontend 108 files / 1,217 tests (after the stale-data change; 107 / 1,203 before it); worker 32 files / 131 tests. Both type checks are clean; lint has the same 32 old warnings; the build works. GitHub "Tests" passed on the branch (runs 51925996264 and 51926897284).
- **Browser checks (made-up data):**
  - Ai Happy's 24 panels are identical to main from before AI-BEST; all 45 pages load with no errors or tripped guards;
  - the radar is first on /ai-best, with IDs, IST times, trigger / now / invalidation, all six statuses and the phases; IDs stay the same across refreshes;
  - with the switch off the radar is gone, and V1 and V2 still show;
  - stale data (from the start, or the feed stopping after being live): the header says STALE DATA with the age; the page, V1, V2, the pulse and the scanner say STALE with the last candle's IST time; no trade plan is shown; the radar shows nothing; nothing is recorded. Fresh data: the header says LIVE on /ai-best; every other page says MCX OPEN (CLOSED when MCX is closed);
  - nothing new is stored, Ai Happy's saved data is untouched, and there is no BUY or SELL wording in the radar. The only write request is the app's existing Ai Happy trade-log sync, the same as before this change.

## 7. Deployment and rollback (after approval only)

### 7.1 Watch-only, stale data and the header badge

- Watch-only: the radar and V2 detect; they never show BUY / SELL, never place an order and never record a paper trade (the radar keeps its list in memory only). V2 cannot execute: no engine passed its training replay. The radar has its own switch, `AI_BEST_RADAR`.
- Stale data (MCX open, but the newest finished 1-minute candle ended more than 3 minutes ago, or none arrived): AI-BEST says STALE DATA with that candle's time in IST and the data's age; V1 and V2 label any old detection "STALE — NOT A LIVE OPPORTUNITY" and hide its trade plan; the radar scans nothing; no paper signal can be recorded (`frontend/src/utils/aiBest/freshness.ts`, one rule for the page).
- Header badge on every page (`frontend/src/utils/liveBadge.ts`): LIVE only when the page on screen reports fresh prices (AI-BEST does); STALE DATA when they are old; MCX OPEN when the page does not report its price age (an open exchange does not mean live prices); CLOSED when MCX is closed. Held in memory only; no network call, nothing stored.

### 7.2 Deploy

1. Check that `main` is still the production commit (`d12a69f`). If it has moved, stop.
2. Push the approved commit to `main` (fast-forward only: no merge, no force). "Deploy Worker" installs the locked dependencies, runs the worker typecheck and tests, the frontend tests and the build, and only then uploads to Cloudflare. If any step fails nothing is uploaded and production stays on the previous version.
3. Check that the deploy ran on the approved commit and printed a new version ID.
4. On the phone: Ai Super Fast → "App version" shows the new build time; reload /ai-best.

### 7.3 Rollback

- From GitHub (checked with a dry run): a commit on top of `main` whose files equal `d12a69f` exactly, pushed to `main` without force. "Deploy Worker" then redeploys the previous code (the last deploy took about 80 seconds).

  ```
  git fetch origin main && git checkout --detach origin/main
  git read-tree -u --reset d12a69f
  git commit -m "Roll back AI-BEST radar v2 (restore d12a69f)"
  git push origin HEAD:main
  ```

- From the Cloudflare dashboard (no build): Workers & Pages → this Worker → Deployments → the version deployed from `d12a69f` (its ID is in that commit's "Deploy Worker" log) → Rollback → confirm. With Wrangler: `npx wrangler rollback <version-id> --message "restore d12a69f"`. Then check Ai Super Fast → "App version": it must show the previous build time (26 Dec, about 1:53 pm IST); if it does not, use the GitHub rollback. A dashboard rollback does not change `main`, so push the GitHub rollback too, or the next push to `main` deploys the new code again.
- Radar only: set `AI_BEST_RADAR: false` in `frontend/src/config/features.ts` and deploy; the rest of AI-BEST stays.
- Nothing to clean up: the radar and the header badge keep nothing on the phone or the server, and no server, KV or settings change is involved.
