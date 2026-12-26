# AI-BEST V2 — root causes, engines, replay and recommendation

Status: **deployed (production at `d12a69f`), detection only.** Ai Happy is not changed. The existing AI-BEST engine
is kept as it was (one data fix, section 2, Q8). V2 sits behind its own switch, `FEATURES.AI_BEST_V2`; turning it
off brings back the v1 page exactly.

Every number below comes from the GitHub Actions logs of the audit runs named in each section. Options are
**MODELLED**: Black-76 at a realised-volatility IV, the tested half-spread (0.4% Crude, 0.8% NG), every MCX charge,
with liquidity assumed. Prices are Dukascopy 1-minute candles converted to MCX rupees, not MCX option quotes.
There is no usable news or weather history, so Engine C was replayed on EIA report days only. Nothing was
invented to fill those gaps.

**Re-check, December 2026 (run 51925996272).** The replay had a bug: opening ranges were computed for the next
IST day, so opening-range breakouts and their retests were never replayed. With the fix, the verdict is the same
in both markets — NOT VALIDATED, all six thresholds null, detection only. Big moves flagged before halfway: Crude
85.9% / 86.1% (2025 / 2026), NG 86.3% / 85.2%, against about 97% for a random switch. Unfiltered books: Crude PF
0.32 / 0.34, NG PF 0.34 / 0.35. The training round was not repeated: even with opening-range setups included, the
unfiltered 2023-24 books were PF 0.30-0.43. The page shows the re-check figures (`factsV2.ts`); details are in
`docs/ai-best-radar.md`, section 1.8.

## 1. What the user sees

- **A brighter AI-Best page.** It has a gradient header with feature chips, colour-coded section cards (each with
  an icon chip and a tinted hint), gradient score bars, tinted price and risk cells, coloured scanner and history
  rows, and a gradient calculator. Every section is kept: signal, pulse, news / weather, scanner, why-no-trade,
  calculator and risk settings, history and replay, backtest audit, and how it decides.
- **A new V2 panel, "V2 engines A · B · C".** It shows:
  - the existing engine's verdict beside Engines A, B and C and the combined decision;
  - `UNDERLYING SIGNAL: BULLISH / BEARISH CONFIRMED` kept apart from `OPTION EXECUTION: BLOCKED`, with the
    reason;
  - every signal field in the brief (`DATA UNAVAILABLE` where a value is missing);
  - every execution check, the live data audit, and the replay results.

## 2. Phase 1 — why the existing engine missed moves

Run 51540071249, training years 2023–24 only. "Big move" means 3 or more five-minute ATRs (ATR5).

| | Crude | NG |
|---|---|---|
| Big moves | 3,261 | 3,345 |
| A raw setup TRIGGERED before half the move | 65.9% | 59.6% |
| Passed every check before half the move | 3.1% | 0.5% |
| Never passed at all | 93.4% | 98.6% |

**Q1–Q3. Support reversals, resistance rejections and breakdowns.** The detectors did see them. Reversals and
sweeps triggered before half the move in 62–100% of cases, depending on type. Then the score gate (75+) blocked
93–97% of every setup's triggers. Mean scores were only 55–73, and the catalyst part sat at 8/25 because the
replay has no news history.

The proximity band was not the cause: 92.7% (Crude) and 91.3% (NG) of reversal moves began inside it.

**Q4. Late on rallies.** Momentum expansion was "extended" far more often than it was triggered: 29,334 extended
minutes against 1,406 triggered for Crude, and 29,375 against 1,805 for NG. The cause is its 2.5-ATR5 distance from
VWAP rule. Breakouts were also extended more often than triggered.

When the right-side trigger existed, it came after half the move in 26% (Crude) and 28.6% (NG) of moves. In 10.9%
and 16.7% of moves there was no right-side trigger at all.

**Q5. VWAP and slower-trend interference.** Support and resistance reversals were on the wrong side of VWAP 41–46% of
the time, and against the slower trends 54–60% of the time. Both cost them score points, although that is simply
what a reversal looks like.

**Q6. Reward : risk and the ₹2,000 target.** The target needed a median move of 3.0 ATR5 (Crude) and 3.2 ATR5 (NG).
The median best move reached during a trade was 1.01 and 0.98 ATR5.

| Best move reached in a trade | ≥0.5 | ≥1 | ≥1.5 | ≥2 | ≥3 ATR5 |
|---|---|---|---|---|---|
| Crude | 70.9% | 50.4% | 35.3% | 24.1% | 10.1% |
| NG | 71.4% | 48.2% | 35.7% | 25% | 12.5% |

Only 14.4% (Crude) and 10.7% (NG) of trades reached the target.

**Q7. Option liquidity hiding the underlying signal.** This is a code issue. A missing or illiquid option turned
the whole verdict into NO TRADE, so the underlying setup disappeared from view. V2 always shows the underlying
signal and reports the option block separately.

**Q8. Candle timing.** This is a code issue. Candles were filtered by clock time only, so a candle still forming
when the feed answered could count as finished for up to about 15 seconds.

Fixed for **both** engines: a candle now counts only if it ended before it was fetched
(`reliability.ts → completeCandles`). Expiry handling, lot sizes and stale-data blocks were already in place and
are now also listed in the V2 data audit (section 6).

## 3. V2 design (`frontend/src/utils/aiBestV2/`)

**Engine A — early momentum** (1m / 3m / 5m). Setups:
- opening-range break (morning range and US-open range);
- previous-day or today's high / low break;
- tight-range (squeeze) breakout;
- ignition (two power candles from balance);
- shallow-pullback continuation (at most 38% back).

A break needs range expansion and volume; otherwise it stays WATCH and says why.

**Engine B — strong support / resistance** (3m / 5m):
- Zones are scored on tests, reactions, recency, volume, reclaims, clean breaks and width (`zones.ts`).
- Only strong zones (60+) count, and only the nearest one each way.
- Setups: liquidity sweep and reclaim (failed breakdown / breakout), zone rejection, and zone break.
- No 1-hour or 4-hour confirmation is required.

**Engine C — catalyst plus market reaction** (1m). Catalysts are fresh news, an agreed GFS + ECMWF degree-day
revision, or the EIA report's first five minutes. Each counts only after price moves 0.5 ATR5 its way to a new
extreme; nothing happens if the market rejects it.

**Shared rules for all three engines:**
- CE and PE are scanned independently.
- Distances are in ATR5 on every frame.
- No chasing: nothing counts more than 1 ATR5 past its trigger, or 2 ATR5 past the move's origin for momentum.

**Scores** (`scoreV2.ts`). There are six price-based parts: price action, momentum, support / resistance, volume,
structure and entry quality. Catalyst and option liquidity are scored separately. A score is a ranking, never a
probability.

**Plan** (`planV2.ts`):
- Stop at the setup's invalidation: at least 0.5 ATR5 away, and at most 1.5 ATR5 (wider is refused).
- T1 at 1 ATR5; the stop then moves to the entry.
- Final target at 2 ATR5, or sooner at a strong opposing zone or at the trader's rupee target.
- 30-minute time exit.
- Option premiums are Black-76 estimates, sold at the bid, after every charge and slippage.

**Execution** (`execute.ts`): DETECTED → WATCH → PRICE CONFIRMED → OPTION CHECK → EXECUTABLE PAPER, or
`PRICE CONFIRMED — EXECUTION BLOCKED` with the reasons. An engine can execute only with a threshold chosen on
training data (`thresholds.ts`).

**History** (`historyV2.ts`). Each opportunity is recorded once, under the id engine | setup | side | timeframe |
confirmation time. V2 keeps its own daily risk book, apart from the existing engine's. Replays follow the same
stop, T1 → cost, target and time-exit rules as the backtest.

## 4. Replay method (`scripts/aibestV2/`)

- **Chronological split:** training 2023–24, validation 2025, holdout 2026 (to 24 Dec). Entries are at the next
  minute's open. There is no look-ahead: tests check that adding future candles changes nothing.
- **Predeclared threshold rule.** For each engine, use the highest score in {0, 50, 55, 60, 65, 70} that gives
  40+ trades, PF ≥ 1.0 and a profit in both 2023 and 2024. If none qualifies, the engine is detection only.
- **Predeclared gate.** All of these must hold:
  - validation: 30+ trades, PF ≥ 1.10, net > 0;
  - holdout: 20+ trades, PF ≥ 1.05, net > 0;
  - 2025–26 bootstrap 95% lower bound > 0;
  - stress test PF ≥ 1.0;
  - beats matched random timing;
  - more big moves confirmed before halfway than the existing engine.
- **Two training rounds, both on 2023–24 only:**
  - Round 1: run 51542530019, rules `4462ad2`.
  - Round 2: run 51544005490, rules `5ebabfa`. It only cut noise, after round 1 showed Engine B "confirmed" in
    about half of all session minutes. Changes: Engine B strong zones (60+), nearest zone only, 3m / 5m only;
    Engine A breaks need expansion **and** volume; stops at least 0.5 ATR5.
  - Thresholds were frozen after round 2 (`cbe3f4c`) and only then was 2025–26 replayed (run 51544551344). Nothing
    was changed after that.

## 5. Results

**Training: every engine × threshold book lost money** (round 2, profit factor):

| | Engine A | Engine B | Existing engine |
|---|---|---|---|
| Crude | 0.45–0.48 | 0.35–0.41 | 0.60 |
| NG | 0.30–0.32 | 0.37–0.41 | 0.65 |

No threshold qualified, so **every V2 engine is DETECTION ONLY** in both markets.

**Timing edge.** Engine entries did no better than a random entry minute on the same day, with the same distances
and exits (average net ₹ per trade, round 2):

| | Engine | Random |
|---|---|---|
| Crude A | −230 | −240 |
| Crude B | −280 | −245 |
| NG A | −383 | −349 |
| NG B | −326 | −334 |

**Out of sample, for information only.** These books are unfiltered (score ≥ 0) and are never used for the gate:

| Book | 2025 | 2026 |
|---|---|---|
| Crude, V2 all engines | PF 0.30 · 751 trades · −₹248 / trade | PF 0.34 · 749 trades · −₹452 / trade |
| Crude, existing engine | PF 0.63 · 148 trades | PF 0.36 · 103 trades |
| NG, V2 all engines | PF 0.34 · 623 trades · −₹458 / trade | PF 0.35 · 584 trades · −₹359 / trade |
| NG, existing engine | PF 0.40 · 34 trades | PF 0.83 · 32 trades |

**Gate verdict: NOT VALIDATED in both markets.** The V2 book has no trades (no engine qualified). The capture
check "passes", 85.5% vs 3.1% (Crude) and 85.8% vs 0.7% (NG), but see the next table.

**Detection: big moves confirmed before half their size**

| | V2 any engine | V2 on (share of minutes) | Random switch, same share | Existing engine's real signals |
|---|---|---|---|---|
| Crude 2025 | 85.4% | 24.9% | 96.9% | 3.4% |
| Crude 2026 | 85.6% | 25.0% | 97.3% | 2.7% |
| NG 2025 | 86.3% | 25.8% | 97.3% | 0.5% |
| NG 2026 | 85.2% | 25.3% | 96.8% | 0.8% |

V2 "sees" most moves early only because it is switched on about a quarter of the time. A random switch on the same
share of minutes would see more of them. **This is not an early-detection edge.**

Per event type (support reversal, resistance rejection, breakdown, breakout, failed breakdown / breakout, rally,
sell-off, EIA): V2 confirmed before halfway in 72–100% of moves; the existing engine in 0–14%.

For each 2026 holdout move, a dated row (no prices) is in the run logs (`LROW|…`). It gives the move's type and
size, when it was first detectable, when each engine first saw it (and in which quarter of the move), and why the
existing engine missed it.

**Why nothing works after costs.** A round trip in the ATM option costs about 0.4 ATR5 (Crude) to 1 ATR5 (NG) in
spread, slippage and charges. At 1–5 minute horizons neither the existing engine nor V2 shows a directional edge
over random timing. So every book's expectancy is roughly minus its costs, and no stop or target choice can change
that.

## 6. Live data audit (shown in the V2 panel; critical rows block execution, never the display)

- **Critical — these block execution when they fail:**
  - 1-minute candles finished before they were fetched (the forming candle is never used).
  - 1-minute data at most 3 minutes old.
  - At most one missing minute in the last 30 minutes.
  - 5-minute data at most 10 minutes old.
  - Option chain at most 2 minutes old, with bid / ask present and not inverted.
- **Shown for information:**
  - Lot size from the exchange instrument list.
  - Weather snapshot age (at most 8 h).
  - Whether news timestamps are known.
  - API errors.
- **Handled by the existing option pick:** expiry (at least one day left), spread, volume and OI rules.
- **Session timing:** MCX hours, no entry in the last 30 minutes, and none just before the EIA report.

## 7. Tests and checks

**New test files**

`aiBestV2Engines.test.ts` (17 tests) covers:
- support reversal and resistance rejection (WATCH → CONFIRMED);
- weak-zone filter;
- failed breakdown and false breakout sweeps;
- breakdown through support, and the low-volume zone break;
- breakout and breakdown of the previous high / low;
- low-volume false break staying WATCH;
- fast rally and sell-off (ignition);
- no-chase (EXTENDED);
- news and weather impulses, wrong side, and a rejected headline;
- B only on 3m / 5m;
- CE / PE independence.

`aiBestV2Exec.test.ts` (16 tests) covers:
- executable path, and detection-only without a threshold;
- stale candles, missing chain and wide spread;
- market closed, last 30 minutes, catalyst against, daily limits;
- WATCH and EXTENDED never executable;
- the forming-candle rule, stale and inverted quotes;
- DATA UNAVAILABLE and MCX CLOSED;
- no look-ahead;
- nothing executable with the frozen thresholds and no "BUY" headline;
- one record per opportunity (no duplicates);
- the stop → T1 cost-stop → target replay;
- separate risk books;
- the feature switch;
- no Ai Happy imports.

**Full checks**

- Frontend: 104 files / 1,144 tests pass.
- Worker: 30 / 129 pass.
- Both typechecks are clean.
- Lint shows 32 warnings, the same as before.
- Production build succeeds.

**Regression**

- Ai Happy: all 24 panels identical between current main and this build, with no page errors.
- All 45 routes load with no page errors and no tripped error guards.
- The AI-Best page at phone width (made-up data) has no horizontal scroll, no "BUY" wording and no errors.

## 8. Recommendation

1. **Do not enable V2 execution.** No engine passed training, and V2's entries are no better than random timing.
   The page labels V2 "DETECTION ONLY — NOT VALIDATED". With the frozen thresholds, V2 never records a paper
   signal.
2. **Safe to deploy as a detection-only panel plus the colour refresh** if wanted. The existing engine's behaviour
   is unchanged except for the finished-candle fix, and `FEATURES.AI_BEST_V2 = false` removes V2 entirely.
   Bear in mind that V2 shows a "CONFIRMED" setup about a quarter of the time. Read it as a map of where price
   action is, not as a trade list.
3. **Do not tune further on these fast setups.** Two honest rounds and a sealed 2025–26 test agree: at 1–5 minute
   horizons, option costs outweigh any timing edge these rules have. More tuning on the same history would only
   overfit.
