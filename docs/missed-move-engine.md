# Ai Happy — missed-move engine: forensic audit, build, validation

**Verdict: NOT VALIDATED — OBSERVATION ONLY** (both markets, every predeclared trading and precision test failed).

The new engine catches most big moves before half their size. But a detector that picks **random moments**, given the same number of readings each year, catches almost as many. Its readings go the right way **no more often than chance**, and **0 of 120 options configurations** passed the gate. It is a separate, observation-only panel. It is **not connected to any CALL/PUT signal** and has no path to become one.

| Judged on 2023–26 | Crude Oil | Natural Gas |
|---|---|---|
| Major moves caught before half their size (EARLY or CONFIRMED) | **89.4%** | **90.9%** |
| Random timing, same number of readings | 89.0% | 87.6% |
| Confirmed readings that went 1.5 ATR their way before 1 ATR against | **38.4%** (95% CI 37.7–39.0) | **38.2%** (37.6–38.8) |
| Chance (every hourly close, both ways) | 38.9% | 38.9% |
| Options cells passing the predeclared gate | **0 of 60** | **0 of 60** |

**About 2023–26.** It is out-of-sample for this design: the rules were frozen on 2017–22 first. But those years were opened once before, for the base-engine verdict, so it is **not a fresh, untouched holdout**. The genuinely unseen test is the live paper record that the server now keeps.

---

## A. Preserved features

Nothing existing was deleted, replaced or rewired. These are unchanged:

- the validated strategy engine (`strategy/validated.ts`, `happyCron.ts`), its approvals, the Crude withdrawal and the paper calls;
- the Opportunity Radar, the Structure Engine and the Base engine, with their panels and audits;
- trade logs, the permanent ledger, option analytics, News & Events, cost calculations, data-health checks, notifications, the layout and every other page.

The new engine is its own module (`frontend/src/utils/missedMove/`). It reads the radar's shared swing points, zones and ATR, read-only. It imports nothing from the base or structure engines. From `strategy/live.ts` it uses only `finishedBars`, the shared finished-candle builder; it reads no validated config.

**Checked, not assumed:**

- **Page regression.** The live build (`348d2ee`) and the new build were run side by side on identical made-up data:
  - all **23 existing Ai Happy panels are identical**, in text and order;
  - **1 panel was added**;
  - no page errors, no tripped module guard, no horizontal scroll at 400 px.
- **All 44 routes, every API failing:** 0 page errors on both builds. The new panel shows "DATA UNAVAILABLE" in that case.
- **Bundle.** The shared main bundle is byte-for-byte the same size (1,762.98 kB). The lazily loaded Ai Happy chunk grew from 337.4 kB to 392.8 kB (gzip 104.0 → 121.5 kB), including the audited per-detector facts.
- **Tests.** All **1,054 existing frontend tests** and **123 existing worker tests** pass unchanged. No old test was edited.
- **Lint.** It still reports the same 32 existing warnings, none in the new files.

## B. Files created

| Where | Files |
|---|---|
| Engine (`frontend/src/utils/missedMove/`) | `kit.ts` (shared rules and constants), `levels.ts` (support / resistance as known at a candle), `dataCheck.ts`, `supportReversal.ts`, `resistanceRejection.ts`, `impulseMomentum.ts`, `stairStep.ts`, `fastBreakdown.ts`, `failedBreakRecovery.ts`, `engine.ts`, `lifecycle.ts` (paper records), `autopsy.ts` (live autopsy), `facts.ts` (audit numbers) |
| Panel | `components/happy/MissedMoveBox.tsx`, `MissedMoveCard.tsx`, `MissedAutopsy.tsx`, `missedLook.ts`; `hooks/happy/useMissedMove.ts` |
| Server | `src/missedMoveCron.ts` |
| Tests | `frontend/src/__tests__/missedMoveDetect.test.ts`, `missedMoveEngine.test.ts`, `test/worker/missedMoveCron.test.ts` |
| Audit (GitHub Actions only) | `scripts/audit/missedLib.ts`, `missedForensic.ts`, `missedAudit.ts`, `missedMore.ts`, `missed-holdout.txt`, `.github/workflows/missed-audit.yml` |
| Report | `docs/missed-move-engine.md` (this file) |

## C. Files modified (smallest possible changes)

| File | Change |
|---|---|
| `frontend/src/pages/AiHappy.tsx` | +4 lines: the import, and the panel in its own `ModuleGuard`, right under the Base panel |
| `frontend/src/api/client.ts` | +3 lines: a type import and one GET call (`/api/missed-move`) |
| `src/radarCron.ts` | +4 / −1: an **optional** callback that hands the radar's own candles to the new scan. The radar's behaviour is unchanged and its test passes as before |
| `src/cron.ts` | +7 / −1: in the FAST chain, the radar scan is followed by the missed-move scan on the same candles |
| `src/routes.ts` | +6: `GET /api/missed-move` (read-only, like `/api/radar`) |

## D. The six detector systems

**Rules shared by every detector:**

- Each setup follows **one episode**: a visit to a level, an impulse candle, or a trend leg.
- Its stages are WATCH → EARLY → CONFIRMED → EXTENDED (do not chase). Each stage is fixed at the candle that completed it.
- Each stage is judged only on candles up to then, and on levels known **before** the episode began. So a stage time never moves and never back-dates. Across 597,430 replayed stage readings (both markets), **0** were shown earlier than they first appeared.
- Finished candles only.
- Sizes are in ATRs. Every constant was fixed before any real data was seen.
- One episode per level at a time: a new visit to the same level ends the older, unconfirmed one.
- Bullish and bearish are shown separately and never forced to agree.

| # | Detector (both sides) | WATCH | EARLY | CONFIRMED | Ends |
|---|---|---|---|---|---|
| 1 / 5 | **Strong support reversal / strong resistance rejection.** No base or 12-candle rule. The level must be known before the visit, tested at least twice, and not weak | Price back within 0.5 ATR of the level | The first independent evidence: a rejection wick, a failed poke through, or a displacement candle | A close beyond everything the visit made. Against its own timeframe's trend, it must also clear the last swing, so a pullback inside a trend is not called a reversal | A close through the far edge or a 0.25 ATR sweep (detector 6 takes over), 24 candles unconfirmed, or 8 candles after confirming |
| 2 | **Early impulse.** An impulse is not a spike | — (an impulse has no forming stage) | Its own candle: range ≥ 1.5 ATR, body ≥ 60%, close in the outer 25%, local structure broken, not the tail of a 2.5 ATR run, one per burst | A close beyond the impulse extreme within 3 candles | A close back past the midpoint before follow-through, back past the open, or no follow-through in 3 |
| 3 | **Stair-step rally / decline.** Higher lows and highs, no big candle needed, one reading per trend leg | A higher low after a first step of ≥ 1 ATR and a pullback of ≤ 61.8% | A continuation candle within 1.5 ATR of the higher low | A close above the step high (a higher high) | A close below the higher low, or 24 candles. Later steps of the same leg add no new reading |
| 4 | **Fast support breakdown / resistance breakout.** No 8-candle compression needed | Pressure: a fast approach (2 ATR in 6 candles) or a second touch after a weak bounce | A decisive close through the far edge | On the break candle if it is a displacement candle with 4 of 6 checks; otherwise follow-through within 3 candles or a failed retest within 6 | A close back through the edge by 0.25 ATR |
| 6 | **Failed breakdown / breakout recovery.** It reports what price did and **never claims trapped traders** | The break attempt | A reclaim within 4 candles (a close 0.25 ATR back inside) | A close beyond everything since the attempt, with the attempt's extreme intact | A new extreme beyond the attempt, or a close back through |

**What each card shows** (Part 5):

- its own timeframe, the higher timeframes' trends and whether they agree or it is countertrend;
- the nearest support and resistance;
- every stage time reached, in IST, and the latest completed candle;
- the level that confirms it and the one where it fails;
- the evidence for (✓ / ✗ / – no data) and against, plus its 2023–26 record beside chance.

No probability is shown. "N of 8 checks met" is labelled as not a probability.

## E. Crude Oil results

- **History:** 2017–26. 2,835 major moves (3 one-hour ATRs within 12 hours) and 5,123 regular moves (1.5 within 6 hours), over 2,575 sessions.
- **Data:** Dukascopy NYMEX CFD 5-minute candles in MCX hours.
- **Engines:** every engine is the app's own code, replayed candle by candle on the same candles.

| All years | Readings / session | Before 25% | Before 50% | Before 75% | Seen at all (recall) | Precision (95% CI) | False positives · per session | Delay to first confirmation |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Missed-move — EARLY or CONFIRMED** | 46.3 | 62.6% | 90.2% | 97.2% | 99.9% | 39.1% (38.9–39.4) | 58.2% · 27.0 | 30 min |
| Missed-move — CONFIRMED only | 22.6 | 25.6% | 67.9% | 87.9% | 97.5% | 39.0% (38.6–39.4) | 58.2% · 13.1 | 75 min |
| Base engine — EARLY or CONFIRMED | 28.1 | 48.6% | 75.9% | 87.1% | 94.5% | 39.2% | 57.9% · 16.3 | 50 min |
| Structure engine — CANDIDATE | 22.3 | 34.3% | 64.3% | 81.0% | 94.7% | 38.7% | 58.1% · 13.0 | 70 min |
| Opportunity Radar | 68.2 | 38.9% | 76.8% | 91.5% | 99.3% | 39.1% | 57.9% · 39.5 | 60 min |
| *Random, same count as missed-move E/C* | 46.3 | 72.8% | 89.6% | 96.0% | | 38.8% | | |
| *Random, same count as missed-move CONFIRMED* | 22.6 | 50.3% | 73.1% | 86.1% | | 38.9% | | |

- Chance is 38.9%. MFE and MAE after a reading were 2.11 and 2.10 ATR: the move after a reading is as big against as for.
- **Skill** (before half the move, minus matched random), per period: 2017–20 **+0.2**, 2021–22 **+1.6**, 2023–24 **+0.5**, 2025–26 **−0.1** points.
- **Options, all cells pooled** (2017–26):
  - CALL: 23,946 trades, PF **0.69**, −₹282 a trade, max drawdown ₹67.7 lakh.
  - PUT: 21,647 trades, PF **0.69**, −₹269 a trade.
  - Best single cell: early bearish impulse, 30m, adjusted p **0.999**.
  - Walk-forward picks: −₹85,653.
- Move by move against the base engine: 2,051 moves were early for both, 505 only for the new engine, 101 only for the base engine, and 178 for neither.

## F. Natural Gas results

2,769 major and 4,663 regular moves, over 2,575 sessions.

| All years | Readings / session | Before 25% | Before 50% | Before 75% | Seen at all | Precision (95% CI) | False positives · per session | Delay |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Missed-move — EARLY or CONFIRMED** | 46.1 | 64.0% | 89.8% | 96.8% | 99.9% | 39.0% (38.8–39.3) | 58.4% · 26.9 | 35 min |
| Missed-move — CONFIRMED only | 21.6 | 27.9% | 67.4% | 86.5% | 97.5% | 38.8% (38.4–39.2) | 58.6% · 12.7 | 75 min |
| Base engine — EARLY or CONFIRMED | 27.0 | 50.3% | 74.6% | 84.8% | 93.1% | 39.0% | 58.5% · 15.8 | 45 min |
| Structure engine — CANDIDATE | 23.1 | 35.5% | 64.0% | 80.7% | 93.6% | 38.1% | 59.0% · 13.6 | 65 min |
| Opportunity Radar | 69.1 | 41.1% | 76.1% | 90.5% | 99.1% | 39.1% | 58.2% · 40.2 | 60 min |
| *Random, same count as missed-move E/C* | 46.1 | 72.5% | 88.0% | 95.0% | | 39.0% | | |
| *Random, same count as missed-move CONFIRMED* | 21.6 | 49.5% | 70.6% | 83.3% | | 39.0% | | |

- Chance is 39.1%.
- **Skill** per period: 2017–20 **+0.7**, 2021–22 **+1.5**, 2023–24 **+3.0**, 2025–26 **+3.4** points. It is positive every time, but below the predeclared +5.
- **Options, pooled:**
  - CALL: 21,880 trades, PF **0.49**, −₹504 a trade.
  - PUT: 20,913 trades, PF **0.49**, −₹487 a trade.
  - Best cell: stair-step decline, 1h, adjusted p **0.9998**.
  - Walk-forward picks: −₹26,875.
- Move by move against the base engine: 2,005 both, 482 new only, 62 base only, 220 neither.

## G. All six timeframes (all years, EARLY or CONFIRMED readings of that timeframe alone)

| Timeframe | Crude: readings / session · before 50% (random same count) · precision | NG: readings / session · before 50% (random) · precision |
|---|---|---|
| 5m | 22.2 · 79.5% (72.9%) · 38.9% | 22.1 · 79.9% (71.1%) · 38.9% |
| 10m | 10.9 · 60.1% (51.4%) · 39.1% | 10.9 · 62.2% (51.6%) · 39.0% |
| 15m | 7.1 · 45.0% (39.4%) · 39.4% | 7.1 · 49.5% (40.0%) · 39.0% |
| 30m | 3.7 · 25.1% (23.7%) · 39.8% | 3.6 · 24.0% (24.1%) · 39.9% |
| 1h | 2.0 · 11.6% (13.7%) · 39.4% | 1.9 · 11.7% (14.0%) · 39.7% |
| 4h | 0.5 · 1.8% (4.1%) · 38.8% | 0.5 · 1.2% (4.0%) · 39.4% |

- The fast timeframes (5m–15m) beat their own random by 5.6–10.6 points on *detection*; 30m is level with it, and 1h and 4h fall below it.
- **Precision is at chance on every timeframe** (chance 38.9% Crude, 39.1% NG).
- Each timeframe was tested on its own. None was forced to agree with another.
- **By detector (all years):** precision ranged 37.1–40.8% against side chance of 38.4–39.8%. No detector separates from chance in both markets. The highest were:
  - failed breakdown recovery: 40.4% on Crude, but 38.6% on NG;
  - fast resistance breakout: 40.8% on NG, but 39.6% on Crude.

  Neither repeats across markets, which is what noise looks like over 20 groups.

## H. Compared with random timing and the existing engines

- **Matched random is the honest yardstick.** More readings catch more moves early, whatever their quality.
  - The engine's "before half" lead over the base engine is about 14–15 points.
  - Almost all of that lead disappears against a random detector with the same number of readings: Crude +0.6, NG +1.8 over all years.
- **Regular moves** (1.5 ATR within 6 hours), before half the move:
  - Crude: 63.4%, while random timing with the same count gets **72.6%**.
  - NG: 64.2%, against **71.9%**.
  - On the smaller, everyday moves, the engine is **worse than random timing**.
- **By category** (the forensic A–J, all years), against its own matched random:
  - Above random: resistance rejection without a pattern (G) by +5.9 (Crude) and +6.5 (NG); strong support bounce (A) by +4.0 and +2.2; displacement after sideways (D) by +5.0 and +7.9.
  - Below random: V-shapes (B) by −3.6 and −0.4; sudden breakdowns (F) by −0.3 and −6.7; restricted moves (J) by −6.5 and −5.1.

  These are 26 after-the-fact subgroup comparisons. They describe where its readings fall. They are not a validation.
- **Validated strategy.** Untouched. The engine never reads or feeds it.

## I. Missed-move autopsy

**Before building:** forensic run 51504149920, 2017–22 only. Every major move was put in one category A–J, and the three live engines were scored per category.

- The biggest gaps were:
  - G, resistance rejection: the base engine caught 78.7% (Crude) and 77.6% (NG) before half;
  - B, V-shape: 81.4% and 82.4%;
  - H, failed breakout: 87.0% and 81.6%;
  - J, session-restricted moves.
- The new detectors were designed for those gaps.
- The forensic also showed that a first confirmation *bought on a known big move* looks profitable (PF 2–6). That figure is conditioned on hindsight: an upper bound, not tradeability.

**After (2023–26), moves the new engine did not catch before half the move** (5-minute precision):

| | Crude (121 of 1,141) | NG (103 of 1,126) |
|---|---|---|
| Confirmed after the 5-minute halfway point, but within the same hour | 83 | 80 |
| Session-related (began at a session gap, or in the last trading hour / EIA window / expiry day) | 22 | 15 |
| Confirmation came after that hour | 15 | 8 |
| Seen only as WATCH / already extended | 1 | 0 |

- NG's six biggest misses on 2023–26 all began at about 23:00 IST, in the last trading hour (category J, a time / session restriction). Example: an 18.7 ATR rally that started 24 Oct 2025, which the engine confirmed only after the halfway point.
- **Part 7 on the page.** A **Missed move autopsy** fold replays the engine on the recent live candles (15m / 30m / 1h). For each recent big move it shows:
  - detected or not, and by which detector, timeframe and stage;
  - when, and how many candles after the start;
  - before 25 / 50 / 75%, late, or missed;
  - whether an entry was still possible, already extended, a session gap or missing candles;
  - why not, when it was not early.

  It describes what happened. It never claims a move was predictable.
- **Correction to the forensic report.** Its "regular moves" table measured the 25 / 50 / 75% marks against the 3 ATR major-move size instead of 1.5 ATR. So its "before 25%" column was really "before 50%", and its other two columns were "before the end". The validation audit uses correctly scaled marks.

## J. False positives

- About **58% of confirmations** in every engine, the new one included, went 1 ATR against before 1.5 ATR for.
- The new engine makes about **27 such wrong-way readings per session** across all six timeframes. About 13 of them are on 5m alone.
- That is why the panel:
  - dedupes the same move across timeframes;
  - shows 4 cards per side by default;
  - offers timeframe, detector and stage filters;
  - labels every card observation only.
- The same readings were bought as options and lost after costs in **every** period and condition tested: volatility, trend, 60-day regime, gap days, EIA days and expiry week.

## K. Live paper record (the genuinely unseen test)

**How it records:**

- The server runs the same engine on the radar's own candles every 5 minutes in market hours, with no extra Upstox call. It records every reading in KV `missed:v1:<SYM>`, append-only and idempotent.
- A record holds:
  - id, market, contract, direction, timeframe, detector;
  - WATCH / EARLY / CONFIRMED / EXTENDED times;
  - the data timestamp;
  - an entry reference: the latest 5-minute close when the server first saw EARLY or CONFIRMED. The real delay is included and it is never back-dated.
  - the invalidation and structural levels;
  - the outcome: +1.5 one-hour ATR before −1 within 144 five-minute candles (both in one candle counts as adverse first), with MFE, MAE and the closure reason.
- A reading first seen already EXTENDED gets **no** entry (do not chase).
- There are no orders and no pushes. It keeps recording with the app closed.

**Status:**

- **Not started yet.** It begins with the first market-hours scan after deployment.
- The production KV is not reachable from this session, so the first records must be checked on the page.
- The panel shows the counts. A hit rate appears only after **30 finished entries**.

## L. Unit tests

**Frontend: 32 new tests** in 2 files.

- Each detector on hand-made candles, including its bearish mirror:
  - WATCH → EARLY → CONFIRMED with exact stage indexes;
  - the impulse-vs-spike and late-spike rules;
  - one stair-step reading per leg;
  - fast breakdown handing over to failed-break recovery;
  - one episode per level.
- No-trade: flat candles.
- Data handling: duplicate candles (dropped, same readings), malformed candles, missing candles counted, stale feed paused, a forming candle never used.
- A session gap makes the reading EXTENDED ("gap").
- Timeframe consistency: each timeframe equals a scan of its own candles.
- Card de-duplication. No CALL, PUT, strike or approval anywhere. No import of the validated, base or structure modules.
- **No look-ahead:** the scan at candle t equals the same scan on candles cut at t.
- **No repainting:** stage times never move, a reading first appears at its first stage, and an ended reading never returns.
- **Replay:** candle-by-candle stage times equal a single scan's.
- Paper records: created once, idempotent, entry never back-dated, EXTENDED-first gets no entry, TARGET / STOP / TIMEOUT with adverse-first ties, watches closing, stale scans closing nothing, no rate under 30 entries.
- The autopsy.

Before the tests: random-walk property probes (about 5,800 readings on 5m, 1h and 4h with session gaps) gave 0 look-ahead, 0 moved stage times, 0 back-dated readings and 0 reappearances.

**Worker: 3 new tests.**

- **Dashboard and server use identical logic:** the server's records equal the page engine's readings on the same candles.
- One candle fetch per market per tick, shared with the radar.
- A repeat scan writes nothing, and nothing is pushed.
- After the bell: no fetch, and watches close once.
- A market with no candles is left untouched.

**Totals:** frontend **1,086 passed** (1,054 existing + 32), worker **126 passed** (123 + 3). Both type-checks are clean, and `vite build` succeeds.

## M. Limitations

- **Data.** The history is Dukascopy NYMEX **CFD** candles standing in for MCX (no MCX history is available). CFD tick volume stands in for MCX volume.
- **Option prices.** They are **Black-76 models**, not real fills or real bid/ask.
- **The 2023–26 period** was opened before, for the base verdict, so it is not a fresh holdout. Only the live paper record is genuinely unseen.
- **Reading volume.** About 46 readings per session make a busy panel, even deduped.
- **Server cost.** About 58 ms of CPU per market per 5-minute tick, measured locally on server-sized data (the radar takes about 28 ms). That is within the paid plan, but it is real work.
- **Constants and outcomes.** The constants were fixed by design reasoning, not optimised, which is deliberate. The outcome yardstick (1.5 ATR before 1 ATR in 12 hours) is one choice among many.
- **Not checked live.** The live site and production KV are not reachable from this session, so nothing here verifies live behaviour.

## N. Deployment instructions

1. Merge the branch into `main` (fast-forward). Each push to `main` runs **Deploy Worker**, which builds the frontend and deploys the worker, and **Tests**.
2. No new secret, no `wrangler.jsonc` change, no new cron, and no new Upstox call.
3. **After the first market-hours tick with an Upstox login:**
   - `GET /api/missed-move` returns both markets' records;
   - the panel shows "Live paper record: N entries…".
4. **Rollback:** push `348d2ee` back to `main`. The records in `missed:v1:*` are harmless if left behind.

## O. Commit hashes

- Engine and audit: `a24b10f`.
- Panel and recorder: `55fe2c2`.
- Rules frozen at `a24b10f` (design run 51509478848).
- 2023–26 opened in `0347806` (validation run 51511608781).
- Facts and this report: `18d5e6c` (the deployed commit). This deployment note is on the branch only, so a docs change does not redeploy.

## P. Deployment status

- **Deployed and verified on GitHub (24 Dec 2026):**
  - `main` was fast-forwarded `348d2ee` → `18d5e6c`.
  - **Deploy Worker** run 51516183110 succeeded. The worker version is `1c30317d`, the new Ai Happy chunk was uploaded, and the cron schedules are unchanged (`*/5`, `1-59/5`, `2-59/5`).
  - The **Tests** runs passed on `main` (51516183144) and on the branch (51515945480).
- **Not verified:** the live page, `GET /api/missed-move` and the first paper records. The production site and its KV are not reachable from this session. The first records appear after the first market-hours scan with an Upstox login.
- **To check on the phone:**
  - the 🔎 MISSED MOVE INTELLIGENCE panel under the Base panel on Ai Happy;
  - its "Live paper record" line, after a market-hours tick.
- **Rollback, if anything looks wrong:** push `348d2ee` to `main`.
