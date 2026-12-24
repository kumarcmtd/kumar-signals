# Ai Happy — market structure & early reversal engine: audit, build and validation

**Live on Ai Happy since 24 Dec 2026 as an observation-only panel: NOT VALIDATED – OBSERVATION ONLY.** No strategy, panel or validation rule changed. The audit below is from 23 Dec 2026; the live version is described in the next section.

**Verdict: NOT VALIDATED · NO TRADE.**
- I built the six new structure detectors and wired them into Ai Happy as a separate, guarded panel. It shows observations only.
- The independent 10-year test approved **0 of 72** configurations (6 detectors × 6 timeframes × 2 markets).
- The new engine does **not** catch moves earlier than the old radar.
- Neither the new engine nor the old radar catches moves more often than a random detector that gives the same number of readings.
- Their trade-ready readings are right as often as chance (about 39%), and the 0–100 structure score does not predict anything.
- Nothing can make a paper call or a CALL/PUT signal: the live version has no approval path and no option pricing at all, and the withdrawn EMA-momentum strategy stays withdrawn.

## Live version (24 Dec 2026): how each deployment condition is met

1. **Labelled NOT VALIDATED – OBSERVATION ONLY.** The label is a dark badge under the panel title and repeats on every opened card. The audit fold's hint also says NOT VALIDATED.
2. **Identifies strong support, strong resistance, breakouts, breakdowns, failed breakouts and failed breakdowns.**
   - Each market gets a key-levels line: the nearest STRONG support below the latest price, the nearest STRONG resistance above it, and any strong zone the price is inside, each with its timeframe, tests and distance.
   - Detectors A–F name each structure.
3. **Shows bullish and bearish structure early.**
   - Each structure moves through Watch → Early confirmation → Structure confirmed.
   - Early-warning chips sit above the lists.
   - There is a 🟢 Bullish list and a 🔴 Bearish list, up to 3 each, one card per structure. Rallies from support and reversals from resistance are listed first at the same stage, as asked.
4. **Never a CALL or PUT signal, no influence on the validated engine.**
   - Titles say "bullish/bearish structure".
   - The option-strike block (`optionIntel.ts`, `StructureOption.tsx`) and the approval path (`approved.ts`) were removed.
   - Levels are named "confirms above/below", "fails below/above" and "next levels"; there is no stop loss and no reward/risk.
   - Tests check that the panel has no CALL/PUT-signal, option-strike or paper-signal text, that the structure code never imports the validated engine, records, pushes or fetches, and that the validated engine and server (`utils/strategy/*`, `happyCron.ts`, `cron.ts`, `routes.ts`) never import the structure code.
5. **Nothing existing disturbed.**
   - The live build (`aaccf2e`) and the new build were loaded with identical test data and a fixed clock.
   - All **20** existing panels appear in the same order, and their full text is **identical, word for word**. Only the two new panels were added.
   - Both show the same 4 NO TRADE readings, with no page errors and no sideways scroll at phone width.
   - No server file changed.
6. **Detection logic kept separate.** It lives in `frontend/src/utils/structure/`: grade, early, kit, reversal, breaks, failed, score and engine, each tested on its own (35 tests).
7. **Rollback.** Production before this deploy was `aaccf2e`. If any check fails after deploying, `main` goes straight back to it.

**Cost.** The engine takes about 32–38 ms per market per run on page-sized data, against 29–32 ms for the existing radar. It reruns once a minute.

## 0. How this was done

- **Checkpoint.** Production stays on `aaccf2e`, the rollback point. All work is on `claude/natural-gas-crude-oil-options-qkizj2` and nothing was deployed.
- **Audit first.** I read the existing code and recorded the gaps (section 1) before writing anything.
- **Sealed holdout.** The first GitHub run (51422086469, commit `0d99684`) loaded **2017–2022 only**; 2023–26 was not even downloaded.
  - Every configuration already failed on the training years.
  - The rules were then frozen at `0d99684`.
- **Holdout opened once.**
  - Between the frozen commit and the final run, the detector, score and audit rules changed by **zero lines**.
  - There were two harness changes, both disclosed:
    - The first open run (51423580108) crashed before printing any result: spreading hundreds of thousands of readings into `push()` overflowed the call stack. The readings are now appended one by one (`5b00fe7`).
    - I added a move-by-move new-vs-old cross-check for section D. It is reporting only (`f2929fb`).
  - Reference run: **51424489107** (commit `f2929fb`). Run 51424346204 (`5b00fe7`) gave the same numbers without the cross-check.
- **Data.**
  - **Price history:** Dukascopy NYMEX CFD 5-minute candles in MCX hours, rupees at a smooth USDINR, MCX's real option-expiry rule. No MCX history is available, so this is a study of the logic, not of MCX fills.
  - **Option prices:** Black-76 **modelled** premiums. No MCX option history exists.
  - **Volume** in the study is CFD tick volume.
  - **Public logs:** the GitHub logs are public, so they print aggregates and dated rows **without prices**.

## 1. Audit of the existing code (before any change)

**What feeds what**
- `AiHappy.tsx` drives two independent engines from the same React Query data: 5-minute candles, 30-minute history and the option chain. There are no extra requests.
  - **Validated strategy engine:** `strategy/validated.ts`, then `live.ts` `liveDecision`, used on the page and by `src/happyCron.ts`. It alone makes paper calls.
  - **Opportunity Radar** (`utils/radar`):
    - `pivots`, then `series`, then `zones`, then `detectors`/`momentum`;
    - then `opportunityRadar` (six timeframes, higher-timeframe agreement, evidence label, top 4);
    - then `lifecycle` (server, `src/radarCron.ts`, KV `radar:v1:<SYM>`, `/api/radar`) and `optionCheck` (page).

**How the two engines connect**
- The radar imports only:
  - candle helpers: `finishedBars`, `atrSeries`;
  - option-pricing helpers: `black76`, `costs`, `optionLevels`, `record`.
- It **never** reads `validated.ts`, and the strategy engine imports nothing from the radar.
- On the server, the radar scan runs after the Ai Happy call check in the 5-minute chain. Each step is wrapped so that one failing step cannot stop the others.

**Gaps found**
1. **No resistance-rejection detector.** There was no PUT detector for a rejection at resistance; the support-base detector was CALL only.
2. **No early-confirmation stage.** Reversals went straight from watch to confirmed.
3. **Zone strength was only a ranking number.** There was no STRONG / MODERATE / WEAK grade, and volume at the level, defended sweeps and held retests were not used.
4. **The "Evidence: Strong/Moderate/Weak" label had no predictive value.** Strong was right 38.6% of the time and Weak 39.7% (Crude, radar audit).
5. **The same structure appeared twice across timeframes.** Zone ids include the swing time on each timeframe, so a level seen on 15m and on 1h showed as two cards.
6. **The radar's ~95% recall came from volume, not skill.** It gave about 20 confirmed readings a session and was never compared with a random detector giving the same number of readings.
7. **The option layer checked the at-the-money strike only**, with no gamma or vega.
8. **A zone's id changes when its first swing leaves the 400-candle window** (minor).

**Kept unchanged:** finished candles only, causal swing points and zones, the stale-feed pause, the "NOT VERIFIED" option headline, and no calls from the radar.

## A. Files changed

**New: engine** (`frontend/src/utils/structure/`, each file small and testable on its own)
- `grade.ts`: STRONG / MODERATE / WEAK zones.
- `early.ts`: early warnings.
- `kit.ts`: shared stages, levels, the strong-level rule and the role history.
- `reversal.ts`: detectors A and B.
- `breaks.ts`: detectors C and D.
- `failed.ts`: detectors E and F.
- `score.ts`: the 0–100 structure score.
- `engine.ts`: six timeframes, conflicts, de-duplication, categories.
- `approved.ts` and `optionIntel.ts` were built for the audit round, then **removed for the live version**: there is no approval path and no option pricing. Both are kept in the git history at `14412e3`.
- `structureFacts.ts`: the audit's facts, generated from the run output.

**New: screen**
- In `components/happy/`: `StructureBox.tsx`, `StructureCard.tsx`, `StructureAudit.tsx`, `structureLook.ts`, `ModuleGuard.tsx`.
- `hooks/happy/useStructure.ts`.

**New: tests**
- In `frontend/src/__tests__/`: `structureDetect.test.ts` and `structureEngine.test.ts` (35 tests, including the isolation checks described in the live-version section).

**New: audit (GitHub only)**
- In `scripts/audit/`: `structureAudit.ts`, `structureLib.ts`, `structureTrade.ts`, `structure-holdout.txt`.
- `.github/workflows/structure-audit.yml`.
- This report.

**Changed**
- `frontend/src/pages/AiHappy.tsx`: 4 import lines and 6 lines of JSX. The new guarded panel sits under the radar box and its audit fold under the missed-opportunity panel; nothing was removed or moved.
- `scripts/audit/sim.ts`: an optional exit-IV stress, default unchanged. The re-run quant audit reproduced its earlier numbers exactly (search-adjusted p 0.5425).

**Not touched**
- The whole Opportunity Radar (`utils/radar/*`, its cards, server scan and `/api/radar`).
- `validated.ts`, `live.ts`, `happyCron.ts`, `radarCron.ts`, `routes.ts`, `cron.ts`.
- Every other page. No worker (server) file changed in this round.

## B. Existing features kept

- **Every Ai Happy panel stays as it was:**
  - hero;
  - ⚡ Momentum & Breakout Radar and its missed-opportunity panel;
  - trend map;
  - market structure;
  - validated strategy cards (both NO TRADE);
  - quality report;
  - options panel;
  - data health;
  - today, signal audit, autopsy, performance, strategy lab, news, money rules, how it works.
- **API connections, alerts and the server's 5-minute chain are unchanged.**
- **Regression:**
  - The frontend test suite has **1,021 tests in 96 files, all passing**; that is the 985 from the last round plus the new ones. The worker suite has **123 tests in 28 files, all passing**.
  - The type checks (`tsc -b`, the audit scripts) are clean, lint shows no new warnings, and the `vite build` succeeds.
  - The branch "Tests" run on GitHub passed.
- **Isolation:** if the new panel throws, `ModuleGuard` replaces only that panel with a short notice. The engine is computed inside the guarded panel, so an error there cannot reach the rest of the page.

## C. New detectors implemented

Each pair below is **one detector written for both directions**: the PUT version is the true mirror, not a by-product of another detector. Each moves through **WATCH → EARLY CONFIRMATION → TRADE-READY CANDIDATE**, then **EXTENDED (do not chase)**, which sticks once price has run 1 ATR past the confirming close.

- **A/B: strong support reversal (CALL) and strong resistance reversal (PUT).**
  - WATCH: price is at a graded zone after a 2-ATR move into it.
  - EARLY: a rejection candle: a long wick, a sweep that closes back inside, or a wide candle away from the zone.
  - CANDIDATE: the swing low (high) holds, then a close beyond the minor swing high (low).
- **C/D: support breakdown (PUT) and resistance breakout (CALL).**
  - WATCH needs at least two of four signs of pressure: higher lows or lower highs, compression, closes leaning one way, weaker reactions. Touching a level is never enough.
  - EARLY: a decisive close 0.1 ATR beyond the zone, with no oversized candle required, or two closes beyond it.
  - CANDIDATE: no reclaim for 3 candles and then continuation, or a retest of the broken edge that turns away.
- **E/F: failed breakdown (CALL) and failed breakout (PUT).**
  - WATCH: a weak pierce of a graded zone, 0.15 ATR beyond it.
  - EARLY: a close back inside within 4 candles, in the upper (lower) half of the candle.
  - CANDIDATE: the sweep extreme holds and price closes beyond the minor swing.
- **Strong levels only for A, B, D, E and F.** These five are defined on *strong* levels, so a pattern at a moderate zone stays a WATCH. C (a weakening support) may confirm on a moderate zone.
- **Zone grade:**
  - Touches alone never make a zone STRONG. It also needs real rejections plus one more piece of evidence: a defended sweep or failed break, a held role-flip retest, or volume at the tests.
  - Stale or weakening levels lose points.
  - Everything is causal: only swing points confirmed by then are used, and a zone's role at any past candle is replayed from its breaks.
- **Early warnings:**
  - selling and buying exhaustion;
  - accumulation at support and distribution at resistance;
  - bullish and bearish displacement;
  - momentum speeding up and slowing down;
  - compression;
  - liquidity sweeps above and below.
  A warning is never an entry.
- **Six timeframes (5m, 10m, 15m, 30m, 1h, 4h):**
  - Higher-timeframe trends are shown, and conflicts are stated plainly ("Counter-trend: 4h trend down — smaller size or skip"); no setup is hidden because of them.
  - One card per structure: same direction and overlapping zones across timeframes keep the most advanced, best-scored reading.
- **Every card shows:**
  - direction, detection timeframe and higher-timeframe trends;
  - nearest support and resistance;
  - the level that confirms it, the level where it fails, and the next three levels in its direction. The live version shows no stop loss and no reward/risk, because it is not a trade plan;
  - stage, a 0–100 score broken into its seven parts, and the evidence ticks;
  - the historical record, or NOT VALIDATED.
- **Score weights.** Your weights are used exactly (structure 20, zone 20, price action 20, momentum 15, volume 10, timeframes 10, entry 5), and the card labels them "design weights — not a probability". Missing volume scores 0 and is shown as "n/a".
- **Categories (live version):**
  - WATCH covers the Watch and Early confirmation stages.
  - CONFIRMED is a confirmed structure on the chart, still only an observation.
  - There is no third category: the live version cannot produce a paper signal.
- **Option intelligence.** I built and tested this for the audit round (at-the-money and in-the-money strikes, Greeks, costs, NOT VERIFIED rules). It was **removed from the live version**, because pricing CE/PE strikes under a structure reads as a CALL/PUT signal. It is kept in the git history at `14412e3`.

## D. Historical opportunities newly detected

Over the same moves, on the same candles: 2,834 for Crude and 2,768 for NG, all 10 years.

| | Early by both | **Only the new engine** | Only the old radar | Neither |
|---|---:|---:|---:|---:|
| Crude Oil | 2,300 | **40** | 446 | 48 |
| Natural Gas | 2,259 | **32** | 433 | 44 |

- The new engine newly caught **40** (Crude) and **32** (NG) moves early that the old radar did not. It lost **446** and **433** that the old radar caught early.
- When both caught a move early, the new engine confirmed a **median 15 minutes later**.
- **The new engine is not earlier.** It gives about a third as many confirmed readings (22 vs 68 a session over the six timeframes), so it touches fewer moves in time.

## E. Opportunities still missed

**New engine over 10 years**
- Crude: early 2,340, late 345, watched only 149, missed outright 0.
- NG: early 2,291, late 301, watched only 176, missed outright 0.

**Reasons for the moves not caught early** (Crude / NG; old radar in brackets):

| Reason | Crude | NG |
|---|---|---|
| Confirmation too late | 303 (63) | 269 (60) |
| Reversal confirmation too strict | 82 | 78 |
| Session restriction | 51 | 58 |
| Entry price too extended | 49 | 63 |
| Data unavailable | 9 | 9 |
| Higher-timeframe filter blocked | 0 (no filter hides setups) | 0 |
| Support/resistance zone not detected, no genuine setup | 0 | 0 |

- **Why the last row is 0.** With 20+ confirmed readings and ~96 watch readings a session, every major move had *some* reading near it. The autopsy therefore cannot tell a structural blind spot apart from luck. That is the same volume effect shown in F.
- **Caught early but still not traded:** 2,056 (Crude) and 2,033 (NG) moves had an entry available, but no approved strategy exists to trade them ("Strategy not validated").
- **Every move's row** has its IST time, direction, timeframe, move size in ATR and %, first watch, confirmation and reason. The rows are in run 51424489107 as `EROW` lines, without prices. The biggest misses are in the appendix.

## F. False-signal rate

A reading counts as **right** if price moves 1.5 one-hour ATRs its way before 1 ATR against within 12 hours. This is measured on the 5-minute candles **after** each reading.

The audit's first version had a look-ahead: it scored a 15-minute reading on the one-hour candle containing it. I caught that on synthetic data and fixed it before any real run.

| | Right | False signals | Readings a session |
|---|---:|---:|---:|
| New CANDIDATE (Crude / NG) | 38.7% / 38.1% | 61.3% / 61.9% | 22.3 / 23.1 |
| New WATCH and EARLY | 39.0% / 38.7% | 61.0% / 61.3% | 95.8 / 98.2 |
| Old radar confirmed | 39.1% / 39.1% | 60.9% / 60.9% | 68.1 / 69.1 |
| Random detector, same count as new | 38.9% / 39.0% | 61.1% / 61.0% | 22.3 / 23.1 |
| Chance (every hourly close) | 38.9% / 39.1% | 61.1% / 60.9% | |

- **Early rate** (Crude / NG): new 82.6% / 82.8%, random with the same count 85.9% / 87.2%, old radar 96.9% / 97.3%.
- **Nothing predicts better than chance:**
  - the readings themselves;
  - the structure score: 80–100 was right 38.6% / 37.9%, 60–79 38.8% / 38.4%, 40–59 38.8% / 37.8%;
  - any detector: 36.8–39.5%;
  - any timeframe: 37.3–41.1%.

## G. CALL and PUT separately (all detectors and timeframes pooled, modelled options after every cost)

| | 2017–20 | 2021–22 | 2023–24 OOS | 2025–26 test | All years |
|---|---|---|---|---|---|
| Crude CALL | PF 0.66 | 0.71 | 0.70 | 0.66 | 20,044 trades · won 27% · **PF 0.68** · −₹265/trade |
| Crude PUT | PF 0.70 | 0.71 | 0.67 | 0.67 | 19,947 · 25% · **PF 0.69** · −₹236 |
| NG CALL | PF 0.34 | 0.61 | 0.49 | 0.45 | 20,204 · 22.7% · **PF 0.48** · −₹478 |
| NG PUT | PF 0.38 | 0.46 | 0.44 | 0.44 | 20,391 · 22.2% · **PF 0.43** · −₹520 |

Pooled trades from different configurations overlap in time, so these figures describe the record; they are not a portfolio.

## H. Crude Oil and Natural Gas separately

Both markets lose in every period, every side and every timeframe.

**NG is far worse** (PF 0.43–0.48 against 0.68–0.69 for Crude). Modelled NG option costs (spread and charges) are larger against its premiums, the same pattern every earlier Ai Happy audit found. All 36 configurations fail in each market. The per-configuration tables are in the appendix.

## I. Each timeframe (pooled, all years, PF after costs)

| | 5m | 10m | 15m | 30m | 1h | 4h |
|---|---:|---:|---:|---:|---:|---:|
| Crude | 0.62 | 0.69 | 0.73 | 0.75 | 0.81 | 0.69 |
| NG | 0.37 | 0.47 | 0.52 | 0.52 | 0.58 | 0.61 |

Slower timeframes lose less per unit of risk, because costs weigh less on larger moves. None makes money.

## J. Profit factor after costs

- Every one of the 72 configurations has an all-years PF below 1.
- No configuration has a PF of 1 or more in every one of the four periods.
- A few are above 1 in one or two periods only. For example, Crude support reversal 1h had PF 1.67 in 2023–24 and 1.32 in 2025–26, but lost in 2017–20 (PF 0.57), and its all-years PF is 0.87. With 72 tries, some cells look good in some periods by chance.

## K. Maximum drawdown

These are one-lot drawdowns over 10 years for the pooled records, so they are not tradeable portfolios:
- Crude: CALL ₹53,46,488, PUT ₹47,62,262.
- NG: CALL ₹96,63,093, PUT ₹1,05,97,499.

Each configuration's own drawdown is in the appendix. For example, Crude support reversal 5m had ₹7,39,208.

## L. Statistical confidence

- **Multiple-testing correction** (max-t over 36 cells per market, daily net, 10 years):
  - Crude: best t = −0.17, adjusted p **1.0**.
  - NG: best t = −0.52, adjusted p **1.0**.
- **No cell anywhere has an individual p of 0.05 or below.** By chance alone, about 2 per market would.
- **Bootstrap:** 0 of 72 cells have a 95% lower bound for ₹/trade above zero.
- **Wilson win-rate intervals** are in the appendix. For example, Crude support reversal 5m won 22.7–25.7% of its trades. With its average win of ₹1,721 and average loss of ₹864, it needed 33.4% to break even.
- **Walk-forward** (pick on past years, check on the year before, trade the next):
  - Crude picked twice (2021 and 2023) and lost both times, −₹18,354 in total.
  - NG never had anything pass.

## M. Strategies approved for paper testing

**None.** No configuration passed the gate set before the run:
1. train (30+ trades, PF ≥ 1.1);
2. validation (15+, PF ≥ 1.1);
3. out-of-sample (15+, PF ≥ 1.0);
4. untouched test (10+, PF ≥ 1.0);
5. search-adjusted p ≤ 0.10;
6. bootstrap lower bound above 0;
7. profitable without its best 5% of trades;
8. PF ≥ 1 with entry 15 minutes late;
9. PF ≥ 1 with exit IV 10% lower;
10. PF ≥ 1 with the spread doubled.

Nothing was switched on. The live panel has no approval path at all, so any future strategy would have to pass the existing validated engine's own rules.

## N. Strategies rejected, and why

**All 72 configurations are rejected.**
- 70 fail the very first test: they lose money on the 2017–20 training years.
- The rest fail validation or later tests and the search correction.
- The most any configuration passed is 2 of 10 tests (58 passed none, 11 passed one, 3 passed two).
- Each one's first failed test is listed in the appendix.

**What this means.** The six detectors find the chart patterns you described, and they find them on finished candles without look-ahead or repainting. But those patterns, on 10 years of crude and gas, are followed by the expected move no more often than a random moment is. Once option costs are paid, every version loses.

## O. Remaining limitations

1. **No MCX history.** The study uses global CFD candles and a modelled rupee price. MCX's own gaps, liquidity and session quirks are not in it.
2. **No MCX option history.** Every option result is a Black-76 model with modelled IV and spread. Option liquidity cannot be tested historically.
3. **News is only the scheduled EIA reports.** Entries are blocked around them and EIA days are reported separately. There is no historical headline feed.
4. **Volume in the study is CFD tick volume.** The live page uses MCX volume, and when volume is missing the score's volume part is 0, never invented.
5. **WATCH readings are frequent** (about 96 a session over six timeframes). The page shows at most 3 bullish and 3 bearish structures per market, one card per structure, with only the first card in each list open and no alerts or pushes. It is still a lot of watching for something that predicts nothing.
6. **Page only.** The engine runs on the page only. Unlike the old radar, it has no server-side record of its setups.
7. **The 0–100 score is a design, not a model.** It does not predict, and the card says so.

## P. Deployment

**Deployed on 24 Dec 2026, observation-only version.**
- Production before was `aaccf2e`; that is the rollback point.
- Steps followed:
  1. The branch "Tests" run passed.
  2. `main` was fast-forwarded to the reviewed dev-branch commit.
  3. "Deploy Worker" and the main "Tests" run were watched to completion.
- **Rollback, if anything fails:** revert `main` back to `aaccf2e`. Run `git revert` over the deploy range and push to `main`; that redeploys automatically.
- **Switch the panel off later without touching anything else:** remove the two `<ModuleGuard>` blocks in `AiHappy.tsx` (6 lines). Nothing else depends on them.
- **The panel must never feed trade calls.** Any future strategy goes through the existing validated engine and its rules.

---

## Appendix: generated tables (from run 51424489107; exact, no hand copying)

### Detection, both markets (10 years, same candles)

| Market | Engine | Early | Late | Watched only | Missed | Early rate | Share of move left at confirmation | Confirmed readings / session | Right (hit rate) | False signals |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Crude Oil | New engine | 2,340 | 345 | 149 | 0 | 82.6% | 81% | 22.3 | 38.7% | 61.3% |
| Crude Oil | Old radar | 2,746 | 75 | 13 | 0 | 96.9% | 84% | 68.1 | 39.1% | 60.9% |
| Crude Oil | Random detector, same count as new | | | | | 85.9% | | 22.3 | 38.9% | 61.1% |
| Crude Oil | Chance (every hourly close) | | | | | | | | 38.9% | 61.1% |
| Natural Gas | New engine | 2,291 | 301 | 176 | 0 | 82.8% | 82% | 23.1 | 38.1% | 61.9% |
| Natural Gas | Old radar | 2,692 | 69 | 7 | 0 | 97.3% | 84% | 69.1 | 39.1% | 60.9% |
| Natural Gas | Random detector, same count as new | | | | | 87.2% | | 23.1 | 39% | 61% |
| Natural Gas | Chance (every hourly close) | | | | | | | | 39.1% | 60.9% |

| Market | Moves | Early by both | Only the NEW engine (newly caught) | Only the old radar | Neither | New vs old when both early (median) | WATCH readings / session (right %) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Crude Oil | 2,834 | 2,300 | 40 | 446 | 48 | 15 min later | 95.8 (39%) |
| Natural Gas | 2,768 | 2,259 | 32 | 433 | 44 | 15 min later | 98.2 (38.7%) |

### Why moves were not caught early (one reason per move)

| Reason | Crude Oil new (old) | Natural Gas new (old) |
|---|---:|---:|
| Confirmation too late | 303 (63) | 269 (60) |
| Reversal confirmation too strict | 82 (0) | 78 (0) |
| Entry price too extended | 49 (8) | 63 (3) |
| Session restriction | 51 (15) | 58 (10) |
| Data unavailable | 9 (2) | 9 (3) |
| Support zone not detected | 0 (0) | 0 (0) |
| Resistance zone not detected | 0 (0) | 0 (0) |
| Higher timeframe filter blocked | 0 (0) | 0 (0) |
| No genuine setup | 0 (0) | 0 (0) |
| Strategy not validated (caught early, entry available, nothing approved to trade it) | 2,056 (2,415) | 2,033 (2,369) |

### Crude Oil: CALL vs PUT, timeframes, detectors (modelled option trades after every cost; trades · won · PF · ₹/trade)

| Group | 2017–20 train | 2021–22 validation | 2023–24 out-of-sample | 2025–26 untouched test | All years | Max drawdown |
|---|---|---|---|---|---|---:|
| All CALL setups | 7,942 · 26.6% · PF 0.66 · −₹178 | 4,097 · 28.9% · PF 0.71 · −₹319 | 3,847 · 26.8% · PF 0.7 · −₹243 | 4,158 · 26.3% · PF 0.66 · −₹397 | 20,044 · 27% · PF 0.68 · −₹265 | ₹53,46,488 |
| All PUT setups | 8,260 · 25.3% · PF 0.7 · −₹138 | 3,910 · 25.4% · PF 0.71 · −₹299 | 3,872 · 23.6% · PF 0.67 · −₹251 | 3,905 · 25.4% · PF 0.67 · −₹363 | 19,947 · 25% · PF 0.69 · −₹236 | ₹47,62,262 |
| Timeframe 5m | 7,492 · 23.7% · PF 0.6 · −₹155 | 3,651 · 25.2% · PF 0.67 · −₹278 | 3,886 · 22.8% · PF 0.62 · −₹236 | 3,826 · 23.1% · PF 0.59 · −₹364 | 18,855 · 23.7% · PF 0.62 · −₹238 | ₹44,93,558 |
| Timeframe 10m | 3,911 · 25.9% · PF 0.68 · −₹153 | 1,927 · 27.1% · PF 0.69 · −₹336 | 1,797 · 25.2% · PF 0.66 · −₹278 | 1,888 · 26.9% · PF 0.71 · −₹325 | 9,523 · 26.2% · PF 0.69 · −₹248 | ₹23,72,643 |
| Timeframe 15m | 2,582 · 28% · PF 0.74 · −₹145 | 1,333 · 29.9% · PF 0.74 · −₹314 | 1,123 · 29.2% · PF 0.83 · −₹150 | 1,268 · 26.5% · PF 0.66 · −₹472 | 6,306 · 28.3% · PF 0.73 · −₹247 | ₹15,71,663 |
| Timeframe 30m | 1,305 · 29.2% · PF 0.72 · −₹209 | 650 · 30.3% · PF 0.77 · −₹333 | 553 · 27.3% · PF 0.7 · −₹368 | 684 · 31.4% · PF 0.79 · −₹328 | 3,192 · 29.6% · PF 0.75 · −₹287 | ₹9,57,126 |
| Timeframe 1h | 692 · 33.5% · PF 0.9 · −₹83 | 348 · 31.3% · PF 0.77 · −₹467 | 278 · 34.5% · PF 0.89 · −₹145 | 318 · 33.3% · PF 0.72 · −₹584 | 1,636 · 33.2% · PF 0.81 · −₹272 | ₹4,65,556 |
| Timeframe 4h | 220 · 35% · PF 0.64 · −₹422 | 98 · 33.7% · PF 0.91 · −₹164 | 82 · 34.1% · PF 0.52 · −₹885 | 79 · 45.6% · PF 0.68 · −₹682 | 479 · 36.3% · PF 0.69 · −₹491 | ₹2,54,275 |
| Strong support reversal | 2,627 · 26.8% · PF 0.64 · −₹194 | 1,287 · 29.8% · PF 0.81 · −₹207 | 1,175 · 27.2% · PF 0.78 · −₹178 | 1,312 · 26.5% · PF 0.69 · −₹354 | 6,401 · 27.4% · PF 0.72 · −₹227 | ₹14,56,582 |
| Strong resistance reversal | 2,460 · 24.9% · PF 0.63 · −₹174 | 1,134 · 26.3% · PF 0.72 · −₹277 | 1,198 · 23.1% · PF 0.65 · −₹269 | 1,154 · 25.6% · PF 0.65 · −₹401 | 5,946 · 24.9% · PF 0.66 · −₹257 | ₹15,53,111 |
| Support breakdown | 3,527 · 23.3% · PF 0.73 · −₹122 | 1,710 · 24.2% · PF 0.73 · −₹273 | 1,653 · 22.6% · PF 0.7 · −₹210 | 1,705 · 22.8% · PF 0.71 · −₹298 | 8,595 · 23.2% · PF 0.71 · −₹204 | ₹18,53,293 |
| Resistance breakout | 3,023 · 23.4% · PF 0.66 · −₹169 | 1,600 · 25% · PF 0.6 · −₹410 | 1,532 · 23.8% · PF 0.63 · −₹258 | 1,634 · 23.1% · PF 0.57 · −₹486 | 7,789 · 23.8% · PF 0.61 · −₹302 | ₹23,83,337 |
| Failed breakdown | 2,292 · 30.4% · PF 0.69 · −₹172 | 1,210 · 33.2% · PF 0.75 · −₹320 | 1,140 · 30.4% · PF 0.69 · −₹290 | 1,212 · 30.3% · PF 0.73 · −₹323 | 5,854 · 31% · PF 0.72 · −₹256 | ₹15,34,016 |
| Failed breakout | 2,273 · 29% · PF 0.75 · −₹126 | 1,066 · 26.5% · PF 0.68 · −₹362 | 1,021 · 25.8% · PF 0.67 · −₹295 | 1,046 · 29.5% · PF 0.65 · −₹428 | 5,406 · 28% · PF 0.69 · −₹263 | ₹14,27,279 |

### Crude Oil: every detector × timeframe (all years; OOS = 2023–24, test = 2025–26)

| Cell | Trades · won · PF · ₹/trade | Win-rate 95% CI | Bootstrap 95% ₹/trade | OOS PF | Test PF | Max DD | Tests passed | Verdict |
|---|---|---|---|---:|---:|---:|---:|---|
| A Support reversal CALL 5m | 3,065 · 24.1% · PF 0.63 · −₹240 | 22.7–25.7% | −₹299 to −₹179 | 0.81 | 0.65 | ₹7,39,208 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| A Support reversal CALL 10m | 1,562 · 27.3% · PF 0.72 · −₹227 | 25.1–29.5% | −₹329 to −₹126 | 0.61 | 0.67 | ₹3,57,130 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| A Support reversal CALL 15m | 1,001 · 30.8% · PF 0.79 · −₹199 | 28–33.7% | −₹359 to −₹41 | 0.87 | 0.6 | ₹2,04,148 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| A Support reversal CALL 30m | 462 · 34.8% · PF 0.82 · −₹206 | 30.6–39.3% | −₹488 to ₹84 | 0.67 | 0.73 | ₹1,00,459 | 1/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more) |
| A Support reversal CALL 1h | 236 · 39% · PF 0.87 · −₹191 | 33–45.3% | −₹710 to ₹317 | 1.67 | 1.32 | ₹98,200 | 2/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 7 more) |
| A Support reversal CALL 4h | 75 · 38.7% · PF 0.85 · −₹269 | 28.5–50% | −₹1,305 to ₹777 | 0.55 | 1.11 | ₹34,489 | 1/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more) |
| B Resistance reversal PUT 5m | 2,905 · 23.8% · PF 0.65 · −₹207 | 22.3–25.4% | −₹264 to −₹149 | 0.51 | 0.67 | ₹6,08,813 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| B Resistance reversal PUT 10m | 1,395 · 25.7% · PF 0.67 · −₹260 | 23.5–28.1% | −₹365 to −₹151 | 0.67 | 0.67 | ₹3,80,801 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| B Resistance reversal PUT 15m | 908 · 26.5% · PF 0.66 · −₹309 | 23.8–29.5% | −₹463 to −₹151 | 0.84 | 0.55 | ₹2,88,224 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| B Resistance reversal PUT 30m | 453 · 26% · PF 0.72 · −₹313 | 22.2–30.3% | −₹571 to −₹37 | 1.06 | 0.75 | ₹1,49,327 | 1/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more) |
| B Resistance reversal PUT 1h | 222 · 23.9% · PF 0.66 · −₹471 | 18.7–29.9% | −₹948 to ₹34 | 0.62 | 0.57 | ₹1,07,208 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| B Resistance reversal PUT 4h | 63 · 31.7% · PF 0.59 · −₹594 | 21.6–44% | −₹1,327 to ₹215 | 0.41 | 1.1 | ₹44,852 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| C Support breakdown PUT 5m | 3,973 · 20.8% · PF 0.59 · −₹235 | 19.5–22.1% | −₹284 to −₹185 | 0.65 | 0.58 | ₹9,45,815 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| C Support breakdown PUT 10m | 2,066 · 22.9% · PF 0.75 · −₹176 | 21.2–24.8% | −₹274 to −₹73 | 0.64 | 0.89 | ₹4,00,335 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| C Support breakdown PUT 15m | 1,390 · 27.1% · PF 0.86 · −₹113 | 24.9–29.5% | −₹248 to ₹22 | 0.95 | 0.8 | ₹1,75,686 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| C Support breakdown PUT 30m | 707 · 26.6% · PF 0.82 · −₹177 | 23.5–30% | −₹384 to ₹48 | 0.66 | 0.83 | ₹1,79,537 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| C Support breakdown PUT 1h | 369 · 28.2% · PF 0.82 · −₹226 | 23.8–33% | −₹638 to ₹187 | 0.78 | 0.6 | ₹1,19,313 | 1/10 | NOT VALIDATED: validation 2021–22: 15+ trades, PF ≥ 1.1, net > 0 (and 8 more) |
| C Support breakdown PUT 4h | 90 · 32.2% · PF 0.44 · −₹986 | 23.5–42.4% | −₹1,777 to −₹169 | 0.11 | 0.18 | ₹90,139 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| D Resistance breakout CALL 5m | 3,518 · 21.6% · PF 0.56 · −₹271 | 20.2–23% | −₹327 to −₹212 | 0.52 | 0.52 | ₹9,59,271 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| D Resistance breakout CALL 10m | 1,880 · 23.2% · PF 0.59 · −₹300 | 21.3–25.2% | −₹393 to −₹213 | 0.68 | 0.59 | ₹5,66,862 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| D Resistance breakout CALL 15m | 1,265 · 24.5% · PF 0.61 · −₹349 | 22.2–27% | −₹486 to −₹214 | 0.71 | 0.54 | ₹4,50,670 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| D Resistance breakout CALL 30m | 655 · 28.1% · PF 0.7 · −₹329 | 24.8–31.7% | −₹562 to −₹110 | 0.57 | 0.79 | ₹2,24,344 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| D Resistance breakout CALL 1h | 348 · 33% · PF 0.7 · −₹410 | 28.3–38.1% | −₹778 to −₹43 | 1.06 | 0.52 | ₹1,60,074 | 1/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more) |
| D Resistance breakout CALL 4h | 123 · 37.4% · PF 0.77 · −₹330 | 29.4–46.2% | −₹1,018 to ₹348 | 0.66 | 0.71 | ₹44,780 | 1/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more) |
| E Failed breakdown CALL 5m | 2,845 · 28.3% · PF 0.65 · −₹244 | 26.7–30% | −₹309 to −₹178 | 0.62 | 0.53 | ₹7,13,960 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| E Failed breakdown CALL 10m | 1,338 · 31.1% · PF 0.68 · −₹294 | 28.7–33.6% | −₹420 to −₹157 | 0.58 | 0.77 | ₹4,16,017 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| E Failed breakdown CALL 15m | 878 · 33.4% · PF 0.73 · −₹289 | 30.3–36.6% | −₹473 to −₹99 | 0.73 | 0.79 | ₹2,66,588 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| E Failed breakdown CALL 30m | 476 · 35.7% · PF 0.91 · −₹125 | 31.5–40.1% | −₹485 to ₹229 | 0.93 | 1.34 | ₹1,52,855 | 1/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more) |
| E Failed breakdown CALL 1h | 237 · 41.4% · PF 0.85 · −₹236 | 35.3–47.7% | −₹795 to ₹302 | 0.88 | 0.84 | ₹74,420 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| E Failed breakdown CALL 4h | 80 · 37.5% · PF 0.66 · −₹555 | 27.7–48.5% | −₹1,343 to ₹228 | 0.93 | 0.44 | ₹46,740 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| F Failed breakout PUT 5m | 2,549 · 25.3% · PF 0.66 · −₹224 | 23.7–27.1% | −₹286 to −₹161 | 0.62 | 0.66 | ₹5,72,577 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| F Failed breakout PUT 10m | 1,282 · 30.1% · PF 0.71 · −₹251 | 27.7–32.7% | −₹371 to −₹120 | 0.79 | 0.66 | ₹3,25,229 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| F Failed breakout PUT 15m | 864 · 29.7% · PF 0.73 · −₹265 | 26.8–32.9% | −₹447 to −₹82 | 0.89 | 0.68 | ₹2,30,034 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| F Failed breakout PUT 30m | 439 · 28% · PF 0.52 · −₹639 | 24–32.4% | −₹892 to −₹390 | 0.38 | 0.43 | ₹2,87,975 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| F Failed breakout PUT 1h | 224 · 36.2% · PF 0.95 · −₹63 | 30.2–42.6% | −₹608 to ₹540 | 0.48 | 0.99 | ₹60,968 | 1/10 | NOT VALIDATED: validation 2021–22: 15+ trades, PF ≥ 1.1, net > 0 (and 8 more) |
| F Failed breakout PUT 4h | 48 · 41.7% · PF 0.93 · −₹85 | 28.8–55.7% | −₹967 to ₹952 | 0.73 | 5.81 | ₹26,725 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |

Search-size correction (max-t over the 36 cells, daily net): best failedBreakout|CRUDEOIL|240 t = -0.17, single p 0.5717, adjusted p **1**. Cells whose bootstrap lower bound is above zero: 0. Walk-forward picks: 2019: nothing passed · 2020: nothing passed · 2021: supportBreakdown|CRUDEOIL|60 @ base → 29 trades, −₹4,600 · 2022: nothing passed · 2023: failedBreakout|CRUDEOIL|60 @ base → 21 trades, −₹13,754 · 2024: nothing passed · 2025: nothing passed · 2026: nothing passed. Total: −₹18,354.

| Crude Oil condition | CALL setups | PUT setups |
|---|---|---|
| Volatility calm | 7,822 · 27.7% · PF 0.72 · −₹196 | 7,923 · 22.9% · PF 0.63 · −₹253 |
| Volatility normal | 5,331 · 27.4% · PF 0.69 · −₹254 | 5,371 · 25.6% · PF 0.72 · −₹217 |
| Volatility wild | 6,821 · 26% · PF 0.65 · −₹353 | 6,596 · 27.1% · PF 0.73 · −₹231 |
| Trending (1h ADX ≥ 25) | 10,138 · 27.5% · PF 0.65 · −₹297 | 9,921 · 25.3% · PF 0.65 · −₹272 |
| Sideways (1h ADX < 18) | 3,944 · 28.3% · PF 0.81 · −₹159 | 4,067 · 22.6% · PF 0.65 · −₹278 |
| 60-day bull | 3,667 · 26.8% · PF 0.59 · −₹427 | 3,406 · 25.2% · PF 0.78 · −₹195 |
| 60-day bear | 1,599 · 27.6% · PF 0.68 · −₹279 | 1,547 · 26.3% · PF 0.82 · −₹139 |
| 60-day sideways | 14,371 · 27.1% · PF 0.72 · −₹223 | 14,515 · 24.8% · PF 0.66 · −₹260 |
| Gap day (open ≥ 0.5 ATR away) | 12,774 · 26.8% · PF 0.66 · −₹292 | 12,724 · 25.4% · PF 0.73 · −₹212 |
| EIA report day | 3,844 · 26.8% · PF 0.76 · −₹200 | 3,708 · 25.5% · PF 0.67 · −₹253 |
| Expiry within 5 days | 2,478 · 27.2% · PF 0.72 · −₹213 | 2,486 · 24.7% · PF 0.76 · −₹167 |

### Natural Gas: CALL vs PUT, timeframes, detectors (modelled option trades after every cost; trades · won · PF · ₹/trade)

| Group | 2017–20 train | 2021–22 validation | 2023–24 out-of-sample | 2025–26 untouched test | All years | Max drawdown |
|---|---|---|---|---|---|---:|
| All CALL setups | 8,571 · 20.1% · PF 0.34 · −₹386 | 3,972 · 27.9% · PF 0.61 · −₹635 | 3,931 · 23.1% · PF 0.49 · −₹434 | 3,730 · 22.7% · PF 0.45 · −₹569 | 20,204 · 22.7% · PF 0.48 · −₹478 | ₹96,63,093 |
| All PUT setups | 7,693 · 21.5% · PF 0.38 · −₹344 | 4,150 · 21.7% · PF 0.46 · −₹851 | 4,271 · 23.4% · PF 0.44 · −₹459 | 4,277 · 22.6% · PF 0.44 · −₹575 | 20,391 · 22.2% · PF 0.43 · −₹520 | ₹1,05,97,499 |
| Timeframe 5m | 7,420 · 17.6% · PF 0.26 · −₹367 | 3,796 · 22.4% · PF 0.45 · −₹714 | 3,950 · 20.6% · PF 0.35 · −₹456 | 3,799 · 20.7% · PF 0.38 · −₹533 | 18,965 · 19.8% · PF 0.37 · −₹488 | ₹92,57,115 |
| Timeframe 10m | 3,987 · 21.4% · PF 0.39 · −₹339 | 1,980 · 24.1% · PF 0.52 · −₹729 | 1,971 · 23.6% · PF 0.49 · −₹436 | 1,896 · 23.5% · PF 0.46 · −₹559 | 9,834 · 22.8% · PF 0.47 · −₹480 | ₹47,32,273 |
| Timeframe 15m | 2,752 · 23.7% · PF 0.45 · −₹336 | 1,281 · 26.7% · PF 0.63 · −₹643 | 1,279 · 25.5% · PF 0.5 · −₹468 | 1,297 · 23.9% · PF 0.46 · −₹627 | 6,609 · 24.6% · PF 0.52 · −₹478 | ₹31,58,354 |
| Timeframe 30m | 1,291 · 25.6% · PF 0.4 · −₹443 | 624 · 32.1% · PF 0.59 · −₹906 | 616 · 29.9% · PF 0.63 · −₹414 | 606 · 24.9% · PF 0.45 · −₹790 | 3,137 · 27.6% · PF 0.52 · −₹596 | ₹18,70,713 |
| Timeframe 1h | 650 · 28.6% · PF 0.44 · −₹468 | 358 · 29.1% · PF 0.6 · −₹1,105 | 308 · 30.5% · PF 0.64 · −₹431 | 345 · 28.1% · PF 0.65 · −₹518 | 1,661 · 29% · PF 0.58 · −₹609 | ₹10,15,408 |
| Timeframe 4h | 164 · 31.1% · PF 0.51 · −₹468 | 83 · 41% · PF 0.56 · −₹1,380 | 78 · 35.9% · PF 0.78 · −₹266 | 64 · 35.9% · PF 0.75 · −₹452 | 389 · 35% · PF 0.61 · −₹620 | ₹2,67,862 |
| Strong support reversal | 2,861 · 20% · PF 0.34 · −₹383 | 1,282 · 30% · PF 0.66 · −₹516 | 1,245 · 24% · PF 0.46 · −₹441 | 1,160 · 22.4% · PF 0.41 · −₹613 | 6,548 · 23.2% · PF 0.48 · −₹461 | ₹30,19,827 |
| Strong resistance reversal | 2,289 · 20.8% · PF 0.37 · −₹350 | 1,223 · 21.6% · PF 0.44 · −₹854 | 1,278 · 24.3% · PF 0.42 · −₹474 | 1,307 · 21.7% · PF 0.39 · −₹631 | 6,097 · 21.9% · PF 0.41 · −₹537 | ₹32,76,524 |
| Support breakdown | 3,352 · 19.7% · PF 0.37 · −₹343 | 1,829 · 20% · PF 0.47 · −₹794 | 1,865 · 20.4% · PF 0.38 · −₹502 | 1,766 · 20.9% · PF 0.45 · −₹535 | 8,812 · 20.2% · PF 0.42 · −₹509 | ₹44,89,935 |
| Resistance breakout | 3,138 · 18.2% · PF 0.33 · −₹383 | 1,583 · 24.2% · PF 0.49 · −₹812 | 1,546 · 20.9% · PF 0.52 · −₹395 | 1,514 · 20.3% · PF 0.46 · −₹528 | 7,781 · 20.4% · PF 0.45 · −₹501 | ₹39,07,711 |
| Failed breakdown | 2,572 · 22.5% · PF 0.35 · −₹392 | 1,107 · 30.9% · PF 0.7 · −₹520 | 1,140 · 25.2% · PF 0.49 · −₹479 | 1,056 · 26.4% · PF 0.48 · −₹579 | 5,875 · 25.3% · PF 0.52 · −₹466 | ₹27,45,847 |
| Failed breakout | 2,052 · 25% · PF 0.4 · −₹338 | 1,098 · 24.7% · PF 0.45 · −₹944 | 1,128 · 27.5% · PF 0.54 · −₹370 | 1,204 · 26% · PF 0.47 · −₹573 | 5,482 · 25.7% · PF 0.46 · −₹518 | ₹28,41,446 |

### Natural Gas: every detector × timeframe (all years; OOS = 2023–24, test = 2025–26)

| Cell | Trades · won · PF · ₹/trade | Win-rate 95% CI | Bootstrap 95% ₹/trade | OOS PF | Test PF | Max DD | Tests passed | Verdict |
|---|---|---|---|---:|---:|---:|---:|---|
| A Support reversal CALL 5m | 3,134 · 20.5% · PF 0.37 · −₹482 | 19.1–21.9% | −₹540 to −₹428 | 0.3 | 0.4 | ₹15,11,339 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| A Support reversal CALL 10m | 1,593 · 24.4% · PF 0.54 · −₹392 | 22.3–26.5% | −₹488 to −₹294 | 0.56 | 0.48 | ₹6,26,594 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| A Support reversal CALL 15m | 1,071 · 24.8% · PF 0.59 · −₹403 | 22.3–27.5% | −₹551 to −₹264 | 0.66 | 0.35 | ₹4,31,967 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| A Support reversal CALL 30m | 448 · 29.9% · PF 0.54 · −₹554 | 25.9–34.3% | −₹814 to −₹286 | 0.55 | 0.42 | ₹2,49,892 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| A Support reversal CALL 1h | 252 · 25.8% · PF 0.51 · −₹761 | 20.8–31.5% | −₹1,265 to −₹260 | 0.42 | 0.38 | ₹1,91,774 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| A Support reversal CALL 4h | 50 · 44% · PF 0.82 · −₹274 | 31.2–57.7% | −₹1,311 to ₹790 | 0.47 | 0.15 | ₹33,106 | 1/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more) |
| B Resistance reversal PUT 5m | 2,918 · 19.4% · PF 0.35 · −₹489 | 18–20.9% | −₹542 to −₹438 | 0.33 | 0.37 | ₹14,26,920 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| B Resistance reversal PUT 10m | 1,478 · 22.7% · PF 0.43 · −₹519 | 20.7–24.9% | −₹621 to −₹409 | 0.41 | 0.31 | ₹7,73,225 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| B Resistance reversal PUT 15m | 984 · 24.7% · PF 0.46 · −₹560 | 22.1–27.5% | −₹691 to −₹406 | 0.4 | 0.44 | ₹5,52,515 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| B Resistance reversal PUT 30m | 436 · 24.8% · PF 0.35 · −₹861 | 21–29% | −₹1,093 to −₹629 | 0.49 | 0.31 | ₹3,75,364 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| B Resistance reversal PUT 1h | 233 · 26.2% · PF 0.57 · −₹621 | 21–32.2% | −₹1,017 to −₹177 | 0.98 | 0.64 | ₹1,45,045 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| B Resistance reversal PUT 4h | 48 · 39.6% · PF 0.78 · −₹241 | 27–53.7% | −₹1,016 to ₹562 | 0.91 | 1.24 | ₹33,116 | 1/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more) |
| C Support breakdown PUT 5m | 3,898 · 17.2% · PF 0.34 · −₹497 | 16–18.4% | −₹545 to −₹448 | 0.3 | 0.37 | ₹19,37,736 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| C Support breakdown PUT 10m | 2,139 · 20.3% · PF 0.42 · −₹488 | 18.7–22.1% | −₹570 to −₹408 | 0.37 | 0.54 | ₹10,44,410 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| C Support breakdown PUT 15m | 1,495 · 22.3% · PF 0.48 · −₹486 | 20.3–24.5% | −₹598 to −₹364 | 0.4 | 0.53 | ₹7,31,566 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| C Support breakdown PUT 30m | 770 · 24.5% · PF 0.55 · −₹527 | 21.6–27.7% | −₹732 to −₹318 | 0.59 | 0.53 | ₹4,12,853 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| C Support breakdown PUT 1h | 407 · 28.5% · PF 0.48 · −₹770 | 24.3–33.1% | −₹1,126 to −₹425 | 0.45 | 0.41 | ₹3,25,955 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| C Support breakdown PUT 4h | 103 · 31.1% · PF 0.62 · −₹558 | 22.9–40.6% | −₹1,224 to ₹253 | 0.48 | 0.09 | ₹63,312 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| D Resistance breakout CALL 5m | 3,533 · 18.1% · PF 0.38 · −₹473 | 16.8–19.4% | −₹530 to −₹415 | 0.44 | 0.3 | ₹16,73,728 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| D Resistance breakout CALL 10m | 1,932 · 19.9% · PF 0.42 · −₹523 | 18.2–21.7% | −₹615 to −₹427 | 0.52 | 0.46 | ₹10,17,387 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| D Resistance breakout CALL 15m | 1,283 · 21.4% · PF 0.46 · −₹559 | 19.2–23.7% | −₹695 to −₹426 | 0.45 | 0.53 | ₹7,17,819 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| D Resistance breakout CALL 30m | 617 · 26.9% · PF 0.68 · −₹349 | 23.6–30.5% | −₹568 to −₹117 | 0.84 | 0.56 | ₹2,17,840 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| D Resistance breakout CALL 1h | 324 · 28.1% · PF 0.54 · −₹645 | 23.5–33.2% | −₹1,037 to −₹243 | 0.41 | 0.78 | ₹2,44,529 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| D Resistance breakout CALL 4h | 92 · 34.8% · PF 0.6 · −₹825 | 25.8–44.9% | −₹2,092 to ₹340 | 2.13 | 1.69 | ₹1,15,467 | 2/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 7 more) |
| E Failed breakdown CALL 5m | 2,870 · 22.5% · PF 0.4 · −₹492 | 21–24% | −₹558 to −₹430 | 0.35 | 0.46 | ₹14,15,756 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| E Failed breakdown CALL 10m | 1,393 · 24.5% · PF 0.51 · −₹502 | 22.3–26.8% | −₹624 to −₹373 | 0.55 | 0.48 | ₹7,08,590 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| E Failed breakdown CALL 15m | 916 · 28.9% · PF 0.65 · −₹360 | 26.1–31.9% | −₹536 to −₹181 | 0.58 | 0.43 | ₹3,30,012 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| E Failed breakdown CALL 30m | 428 · 33.4% · PF 0.65 · −₹460 | 29.1–38% | −₹771 to −₹147 | 0.76 | 0.38 | ₹1,99,007 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| E Failed breakdown CALL 1h | 220 · 35% · PF 0.87 · −₹161 | 29–41.5% | −₹654 to ₹389 | 0.62 | 0.83 | ₹71,670 | 1/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more) |
| E Failed breakdown CALL 4h | 48 · 31.3% · PF 0.33 · −₹1,379 | 19.9–45.3% | −₹2,356 to −₹304 | 0.25 | 0.85 | ₹70,614 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| F Failed breakout PUT 5m | 2,612 · 22.6% · PF 0.38 · −₹497 | 21.1–24.3% | −₹559 to −₹434 | 0.41 | 0.39 | ₹13,00,087 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| F Failed breakout PUT 10m | 1,299 · 27.4% · PF 0.52 · −₹442 | 25–29.9% | −₹548 to −₹330 | 0.58 | 0.53 | ₹5,80,958 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| F Failed breakout PUT 15m | 860 · 28.7% · PF 0.55 · −₹467 | 25.8–31.8% | −₹626 to −₹299 | 0.61 | 0.45 | ₹4,03,723 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| F Failed breakout PUT 30m | 438 · 28.8% · PF 0.35 · −₹980 | 24.7–33.2% | −₹1,270 to −₹706 | 0.51 | 0.44 | ₹4,32,136 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |
| F Failed breakout PUT 1h | 225 · 31.6% · PF 0.66 · −₹519 | 25.8–37.9% | −₹1,031 to ₹55 | 1.54 | 1.02 | ₹1,53,344 | 2/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 7 more) |
| F Failed breakout PUT 4h | 48 · 33.3% · PF 0.72 · −₹339 | 21.7–47.5% | −₹1,285 to ₹664 | 1 | 0.45 | ₹24,881 | 0/10 | NOT VALIDATED: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more) |

Search-size correction (max-t over the 36 cells, daily net): best supportReversal|NATURALGAS|240 t = -0.52, single p 0.7191, adjusted p **1**. Cells whose bootstrap lower bound is above zero: 0. Walk-forward picks: 2019: nothing passed · 2020: nothing passed · 2021: nothing passed · 2022: nothing passed · 2023: nothing passed · 2024: nothing passed · 2025: nothing passed · 2026: nothing passed. Total: ₹0.

| Natural Gas condition | CALL setups | PUT setups |
|---|---|---|
| Volatility calm | 8,175 · 22.8% · PF 0.48 · −₹423 | 8,024 · 21.4% · PF 0.37 · −₹510 |
| Volatility normal | 5,828 · 22.9% · PF 0.46 · −₹518 | 6,086 · 21% · PF 0.36 · −₹604 |
| Volatility wild | 6,137 · 22.3% · PF 0.5 · −₹516 | 6,215 · 24.2% · PF 0.55 · −₹451 |
| Trending (1h ADX ≥ 25) | 10,953 · 23.2% · PF 0.44 · −₹532 | 11,109 · 22.6% · PF 0.41 · −₹543 |
| Sideways (1h ADX < 18) | 3,422 · 21.7% · PF 0.54 · −₹401 | 3,447 · 22.2% · PF 0.51 · −₹444 |
| 60-day bull | 2,783 · 25.7% · PF 0.55 · −₹566 | 2,824 · 25.1% · PF 0.55 · −₹529 |
| 60-day bear | 2,150 · 22.7% · PF 0.51 · −₹382 | 2,312 · 20.5% · PF 0.37 · −₹506 |
| 60-day sideways | 14,844 · 22.1% · PF 0.46 · −₹479 | 14,858 · 21.8% · PF 0.41 · −₹527 |
| Gap day (open ≥ 0.5 ATR away) | 13,019 · 22.9% · PF 0.49 · −₹485 | 13,173 · 22.2% · PF 0.46 · −₹510 |
| EIA report day | 3,934 · 20.7% · PF 0.47 · −₹493 | 3,945 · 21.9% · PF 0.44 · −₹547 |
| Expiry within 5 days | 2,839 · 23% · PF 0.55 · −₹378 | 2,914 · 23.7% · PF 0.52 · −₹429 |


### Biggest moves the new engine did not catch early (no prices: the study data may not be redistributed)

| Crude Oil: start (IST) | Move | First TF | Biggest move within 24 h | First WATCH | Confirmation | Status | Reason |
|---|---|---|---:|---:|---:|---|---|
| 2021-11-25 23:00 | sell-off | 5m | 28.5 ATR (13.92%) | 290 min before start | — | watch only | Data unavailable |
| 2019-09-13 14:00 | rally | 10m | 18.8 ATR (16.49%) | 225 min before start | 260 min after start | late | Confirmation too late |
| 2019-04-25 15:00 | sell-off | 30m | 18.3 ATR (6.01%) | 300 min before start | — | watch only | Reversal confirmation too strict |
| 2023-03-31 13:00 | rally | 5m | 16.8 ATR (9.76%) | 230 min before start | 180 min after start | late | Confirmation too late |
| 2018-09-28 18:00 | rally | 5m | 16.3 ATR (5.62%) | 360 min before start | — | watch only | Reversal confirmation too strict |
| 2017-06-20 13:00 | sell-off | 15m | 14.9 ATR (5.73%) | 195 min before start | — | watch only | Entry price too extended |
| 2021-07-16 18:00 | sell-off | 10m | 14.5 ATR (9.04%) | 360 min before start | — | watch only | Reversal confirmation too strict |
| 2019-11-28 23:00 | sell-off | 5m | 14.4 ATR (5.51%) | 300 min before start | 895 min after start | late | Session restriction |
| 2021-02-12 14:00 | rally | 5m | 13.9 ATR (6.08%) | 270 min before start | 255 min after start | late | Confirmation too late |
| 2021-03-04 16:00 | rally | 10m | 13.9 ATR (11.65%) | 360 min before start | — | watch only | Reversal confirmation too strict |

Crude Oil: 2834 major moves — early 2340, late 345, watched only 149, missed 0.

| Natural Gas: start (IST) | Move | First TF | Biggest move within 24 h | First WATCH | Confirmation | Status | Reason |
|---|---|---|---:|---:|---:|---|---|
| 2019-01-11 19:00 | rally | 10m | 25.6 ATR (23.53%) | 355 min before start | 250 min after start | late | Confirmation too late |
| 2024-04-23 18:00 | rally | 15m | 21.7 ATR (21.37%) | 255 min before start | — | watch only | Reversal confirmation too strict |
| 2019-10-25 18:00 | rally | 5m | 21.5 ATR (14.98%) | 335 min before start | 3840 min after start | late | Confirmation too late |
| 2024-09-20 19:00 | rally | 5m | 20.5 ATR (24.61%) | 355 min before start | 150 min after start | late | Confirmation too late |
| 2025-10-24 23:00 | rally | 15m | 19.5 ATR (26.98%) | 345 min before start | — | watch only | Data unavailable |
| 2020-09-21 20:00 | rally | 10m | 19.4 ATR (42.26%) | 240 min before start | — | watch only | Reversal confirmation too strict |
| 2024-12-27 23:00 | rally | 5m | 19.1 ATR (27.45%) | 355 min before start | — | watch only | Session restriction |
| 2020-12-02 19:00 | sell-off | 1h | 15.8 ATR (16.2%) | 360 min before start | — | watch only | Entry price too extended |
| 2024-01-08 19:00 | rally | 30m | 15.5 ATR (22.36%) | 355 min before start | 180 min after start | late | Confirmation too late |
| 2020-02-26 20:00 | sell-off | 15m | 15.0 ATR (13.08%) | 355 min before start | 210 min after start | late | Confirmation too late |

Natural Gas: 2768 major moves — early 2291, late 301, watched only 176, missed 0.

