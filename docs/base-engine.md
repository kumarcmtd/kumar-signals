# Ai Happy — base accumulation & early rally engine: build, audit and validation

**Live on Ai Happy since 24 Dec 2026 as an observation-only panel: NOT VALIDATED – OBSERVATION ONLY.** No strategy, panel, server file or validation rule changed.

**Verdict: NOT VALIDATED — OBSERVATION ONLY.** The engine was built as a separate module and tested on 10 years of history, judged only on 2023–26, which it had never seen. It finds rallies and sell-offs earlier than the live Structure Engine, but **no earlier than a detector that picks random moments** with the same number of readings, and its readings go the right way **no more often than chance**. It is **not connected to any CALL/PUT signal**, and it never will be because of this result: detection and profitable options trading are different tests, and it passed neither.

- **Earlier than the live Structure Engine.** Before half of each major move, on untouched 2023–26:
  - Crude Oil: **74.4%** against 63.0%.
  - Natural Gas: **74.3%** against 61.9%.
  - Move by move over 10 years, it caught early 326 (Crude) and 321 (NG) moves that the structure engine missed. It lost 239 in each market that the structure engine had caught.
- **Not better than random timing.** A detector that knows nothing, given the same number of readings each year, gets:
  - Crude: **76.4%** against the engine's 74.4%.
  - NG: **74.6%** against 74.3%.
  - Before a quarter of the move, random beats the engine by about 6–7 points.
- **No directional skill.** Confirmed readings that went 1.5 ATR their way before 1 ATR against, on 2023–26:
  - Crude: **38.8%** against **38.9%** chance.
  - NG: **38.7%** against **39.0%** chance.
- **Strong support bases do not work.** Detector A is the one built for "strong rallies from support". On untouched years it was **below** chance: 36.2% against 39.6% (Crude) and 35.0% against 40.2% (NG). The 46.8% it showed on Crude in 2017–22 did not survive.
- **Options test: 0 of 72 configurations pass the predeclared gate.**
  - Bought as at-the-money options after every cost, all bullish readings had a profit factor of 0.73 (Crude) and 0.51 (NG); all bearish readings 0.70 and 0.50.
  - The walk-forward selection picked nothing in any year.
- **The evidence score does not predict.** AUC on 2023–26 was 0.501 (Crude) and 0.515 (NG); the predeclared bar was 0.55. No score is shown on the page.
- **Timestamps are honest.** Across 1,42,031 EARLY/CONFIRMED readings, **0** showed a time earlier than the moment they first appeared.

## 0. How this was done

1. **Production was left alone.** Production stayed on `4d602a8` throughout; all work was on `claude/natural-gas-crude-oil-options-qkizj2`.
2. **The engine is a new module.** It lives in `frontend/src/utils/base/`. It reuses the radar's swing points, zones, ATR and the structure engine's zone grades, read-only, and changes none of them.
3. **The pass/fail criteria were written before any run** (`baseAudit.ts`, commit `f1ad2c6`). Judged on 2023–26 only:
   - before half the move at least **5 points above** a random detector with the same readings per year;
   - before half the move **more often than the live Structure Engine**;
   - confirmed hit rate at least **3 points above chance**, with its 95% low above chance;
   - **at least one** detector × timeframe passes the full options gate (the same gate as the structure audit).

   The score gate, also written beforehand: AUC ≥ 0.55, top third at least 5 points above the bottom third, and the top third's 95% low above chance.
4. **Sealed holdout.**
   1. The first run (51486560728) loaded 2017–22 only.
   2. I added one reporting column: detectors that read only one direction are now compared with the chance rate for that direction. In a trending stretch, one side wins more often by luck alone.
   3. The second sealed run (51487911693, commit `f8fe97a`) reproduced the first exactly. The rules were frozen there.
   4. **The 2023–26 holdout was opened once**, in run 51489345317 (commit `bc922ff`, data to 23 Dec 2026). No detector was changed after any real data was seen.
5. **Design faults found before any real data.** Hand-made candles and random-walk property tests found these, and all were fixed first:
   - The support-base detector graded the zone after the base's own quiet re-tests, which marked the zone down. It now uses the zone as known before the base.
   - The "base forming" watch stayed on after the breakout.
   - The early-breakdown detector was blocked by the drift range that brought price down to the support.
   - A sliding window let an older failed attempt hide a newer one, which would have shown that one with an earlier time.
   - "Already moved" was measured with the current ATR, so it could flip back.
   - A false breakout left a support-base reading on screen.
6. **Same candles, same moves, for every engine.**
   - The live Opportunity Radar, the live Structure Engine and the new engine are replayed candle by candle on the same Dukascopy 5-minute history (2017–26), on 5m, 10m, 15m, 30m, 1h and 4h.
   - A major move is 3 one-hour ATRs within 12 hours from a swing point: 2,834 in Crude and 2,768 in NG.
   - "Before 25 / 50 / 75%" is measured on 5-minute candles, so a reading inside the hour that already moved gets no credit.

## A. Weaknesses found in the existing engines (before building)

1. The structure engine's WATCH needs a 2-ATR move into a zone. A quiet base on support with no big prior fall never progresses: "too strict" was the reason for 82 Crude and 78 NG moves.
2. Its confirmation came too late on 303 Crude and 269 NG moves.
3. No detector covered sideways accumulation followed by a breakout from a short range.
4. No detector confirmed on the breakout candle itself when enough independent evidence already existed.
5. Its early rate came from the number of readings: 82.6% early, against 85.9% for random timing with the same count.
6. Readings went the right way at chance level, about 39%, for both the radar and the structure engine.
7. The structure score's weights were design choices, not fitted, and its score bands were flat (38.6–38.8%).
8. The time shown on a card was the pattern candle, which could be earlier than the moment the stage first became visible.
9. Duplicate candle timestamps were not removed, and missing 5-minute candles were not reported.
10. An opening gap straight through a confirmation level was not marked as too late to act on.

## B. New detectors

All six work in both directions and need **no big move before them**. They use finished candles only, measure sizes in ATRs, and their constants were fixed before any real data was seen.

| Detector | Side | WATCH (forming) | EARLY (first evidence) | CONFIRMED | Ends when |
|---|---|---|---|---|---|
| A. Strong support base (accumulation) | bullish | A tight 12-candle base (≤ 3 ATR) at a STRONG support tested twice. It never closes 0.25 ATR through the support and shows 2 of 4 signs: repeated rejection, narrowing ranges, higher lows, selling fading | A wide displacement candle up from the base | A decisive close above the base with 3 of 4 signs, on that candle | A close below the support or base low, or back inside the base |
| B. Early bullish rally | bullish | A tight 8-candle range (≤ 2.5 ATR), price in its upper third, with support holding and buying strengthening | A decisive close above the range | On the breakout candle if 4 of 5 independent pieces agree (support or higher lows, stronger candles, momentum, volume where it exists, room to resistance); otherwise on a close above the breakout candle's high within 3 candles | A close back inside the range by 0.25 ATR |
| C. Strong resistance rejection | bearish | Mirror of A at a STRONG resistance | Displacement down | Decisive close below the base, 3 of 4 signs | Mirror of A |
| D. Early bearish breakdown | bearish | Compression sitting on a support tested twice, with 2 of 3 signs: lower highs, repeated pressure, selling strengthening | A decisive close below it | On that candle if 4 of 5 agree; otherwise on follow-through or a failed retest | Back above the level by 0.25 ATR |
| E. Failed breakdown recovery | bullish | A weak break below a support, still under it | Back inside within 4 candles, closing in the candle's upper 40% | A close above everything since the break, with the break low intact | A new low under the break, or back under the swing |
| F. Failed resistance breakout | bearish | Mirror of E | Mirror of E | Mirror of E | Mirror of E |

**EXTENDED (do not chase)** applies when a confirmation:
- gapped straight through its level at the open;
- came on a sudden shock candle of 3 ATR or more;
- closed 1.5 ATR or more past its level; or
- ran 1.25 ATR past its confirming close.

It is measured with the ATR known at the confirming candle, so once a reading is extended it stays extended.

**Honest timing.**
- Every stage is judged at the candle that completes it, using the zones known **before** that candle.
- Each trigger is judged on its own, keyed by its own candle, and a zone gets at most one trigger every 9 candles.
- So the time shown is the time the stage could first be seen. Tests check this, and so does the 10-year replay, which found 0 violations.
- A WATCH shows "watching since", found by re-running the engine candle by candle, each run seeing only the data of its moment.

**Data checks.** The engine cleans its input before use:
- duplicate candles are dropped, keeping the last copy;
- malformed candles are ignored;
- gaps inside a session are counted as missing candles and reported, never filled;
- a stale feed pauses the panel;
- a sudden-volatility candle is flagged.

## C. Rally and sell-off improvement (all years; before 25% / before 50% of the move)

| Market · side | Base engine (EARLY or CONFIRMED) | Base engine (CONFIRMED only) | Live Structure Engine | Live Opportunity Radar |
|---|---|---|---|---|
| Crude rallies (1,487) | 52.5% / 84.0% | 19.7% / 58.3% | 32.9% / 63.7% | 47.5% / 80.6% |
| Crude sell-offs (1,347) | 44.3% / 67.0% | 15.2% / 40.8% | 35.9% / 65.1% | 29.4% / 72.5% |
| NG rallies (1,349) | 56.9% / 84.0% | 23.1% / 58.0% | 37.0% / 66.2% | 51.8% / 82.1% |
| NG sell-offs (1,419) | 44.1% / 65.8% | 13.1% / 36.3% | 34.1% / 61.8% | 30.9% / 70.4% |

The base engine sees rallies earliest of the three, which is what it was built for. It is weaker on sell-offs than the radar. Section D shows that random timing does as well overall.

## D. Early vs late

### All years (2017–26)

| Engine | Confirmations / session | Before 25% | Before 50% | Before 75% | Seen at all | Late | Watch only | Missed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Crude** · Base engine — EARLY or CONFIRMED | 28.1 | 48.6% | 75.9% | 87.1% | 94.5% | 252 | 153 | 2 |
| Crude · Base engine — CONFIRMED only | 10.6 | 17.6% | 50.0% | 69.7% | 84.1% | 503 | 449 | 2 |
| Crude · Live Structure Engine | 22.3 | 34.3% | 64.4% | 81.0% | 94.7% | 345 | 149 | 0 |
| Crude · Live Opportunity Radar | 68.1 | 38.9% | 76.8% | 91.5% | 99.3% | 75 | 13 | 0 |
| Crude · Random, same count as the base engine | 28.1 | 55.6% | 77.4% | 88.6% | | | | |
| **NG** · Base engine — EARLY or CONFIRMED | 27.0 | 50.3% | 74.6% | 84.8% | 93.1% | 204 | 187 | 4 |
| NG · Base engine — CONFIRMED only | 10.1 | 18.0% | 46.9% | 64.6% | 79.8% | 454 | 554 | 4 |
| NG · Live Structure Engine | 23.1 | 35.5% | 63.9% | 80.7% | 93.6% | 301 | 176 | 0 |
| NG · Live Opportunity Radar | 69.1 | 41.1% | 76.1% | 90.5% | 99.1% | 69 | 7 | 0 |
| NG · Random, same count as the base engine | 27.0 | 55.2% | 75.2% | 86.5% | | | | |

### The verdict period: untouched 2023–26 (before 25% · before 50% · hit rate)

| Market | Moves | Chance | Base (EARLY or CONFIRMED) | Base (CONFIRMED only) | Structure Engine | Radar | Random (base count) |
|---|---:|---:|---|---|---|---|---|
| Crude | 1,140 | 38.9% | 48.9% · 74.4% · 38.6% | 17.3% · 49.0% · 38.8% | 31.8% · 63.0% · 37.7% | 37.6% · 76.7% · 38.8% | 55.6% · 76.4% · 39.0% |
| NG | 1,125 | 39.0% | 50.8% · 74.3% · 39.2% | 18.4% · 46.5% · 38.7% | 34.3% · 61.9% · 37.7% | 40.9% · 74.6% · 38.8% | 55.9% · 74.6% · 39.3% |

**Verdict against the predeclared criteria (both markets the same):**
- ❌ before half the move ≥ random + 5 points;
- ✅ more often than the live Structure Engine;
- ❌ hit rate ≥ chance + 3;
- ❌ any options cell passes.

**NOT VALIDATED.**

## E. False positives

- **Hit rate is chance, so about 61% of confirmations are false.** Every engine's confirmations go 1.5 ATR their way before 1 ATR against 38–39% of the time; chance is 38.9% (Crude) and 39.1% (NG). For the base engine, about 61% of confirmations go the wrong way first.
- **Readings per session.** The base engine gives about 27–28 EARLY or CONFIRMED readings a session across six timeframes, or about 10 that are CONFIRMED only. The structure engine gives 22–23 and the radar 68–69.
- **Movement after a reading** (12 hours, one-hour ATRs): average favourable 2.09 (Crude) and 2.20 (NG), average adverse 2.09 and 2.20. The same both ways, which is what no edge looks like.
- **By market condition** (base engine hit rate, Crude / NG):

| Condition | Crude | NG |
|---|---:|---:|
| Volatile | 37.6% | 37.4% |
| Calm | 40.4% | 40.6% |
| Sideways (1h ADX < 18) | 40.5% | 40.6% |
| Trending (1h ADX ≥ 25) | 38.2% | 38.5% |
| 60-day bull / bear / sideways | 38.6% / 38.7% / 39.2% | 41.4% / 39.0% / 38.5% |

All four engines show the same pattern (calm and sideways a little better, volatile a little worse), so it is the market, not the detector.

## F. Crude Oil and Natural Gas separately

The two markets tell the same story (sections C–E). Per detector, on untouched 2023–26, against the chance for that detector's own direction:

| Detector | Crude readings · hit vs chance | NG readings · hit vs chance |
|---|---|---|
| A. Strong support base | 362 · **36.2%** vs 39.6% | 366 · **35.0%** vs 40.2% |
| B. Early bullish rally | 10,372 · 39.6% vs 39.6% | 8,709 · 39.9% vs 40.2% |
| C. Strong resistance rejection | 342 · 40.1% vs 38.1% | 329 · 31.6% vs 37.7% |
| D. Early bearish breakdown | 1,761 · 38.1% vs 38.1% | 1,918 · 36.4% vs 37.7% |
| E. Failed breakdown recovery | 8,417 · 39.3% vs 39.6% | 8,284 · 39.9% vs 40.2% |
| F. Failed resistance breakout | 8,125 · 37.0% vs 38.1% | 8,528 · 39.1% vs 37.7% |

## G. All six timeframes (all years; EARLY or CONFIRMED readings of that timeframe alone)

| Timeframe | Crude: readings/session · before 50% (random) · hit | NG: readings/session · before 50% (random) · hit |
|---|---|---|
| 5m | 13.48 · 59.0% (56.3%) · 39.4% | 13.00 · 57.5% (55.3%) · 38.9% |
| 10m | 6.60 · 41.8% (36.7%) · 38.4% | 6.35 · 43.6% (36.4%) · 38.8% |
| 15m | 4.38 · 33.8% (26.9%) · 39.4% | 4.23 · 36.5% (27.1%) · 39.4% |
| 30m | 2.26 · 18.8% (15.5%) · 39.3% | 2.15 · 20.0% (15.7%) · 39.1% |
| 1h | 1.11 · 7.4% (8.4%) · 39.9% | 1.08 · 7.2% (8.4%) · 38.5% |
| 4h | 0.29 · 0.4% (2.2%) · 38.3% | 0.23 · 0.6% (1.9%) · 40.6% |

- **10m and 15m.** Taken alone, these come before half the move 5–9 points more often than random readings of the same count. It is the only place the engine beats random timing. Their hit rate is still chance (38.4–39.4%).
- **1h and 4h.** They catch almost nothing early: a 3-ATR move within 12 hours is short for them.
- **Timeframes are judged independently and never forced to agree.** On the page each timeframe has its own row.

## H. Comparison: radar, structure engine, random timing, the validated strategy

**Move by move against the live Structure Engine (all years):**
- Crude: early by both 2,101; **only the base engine 326**; only the structure engine 239; neither 168. When both were early, the base engine was a median **10 minutes earlier**.
- NG: 2,052 / **321** / 239 / 156, also 10 minutes earlier.

**Against the live Opportunity Radar:**
- Crude: both 2,375; only the base engine 52; only the radar 371; neither 36. Same median time when both were early.
- NG: 2,329 / 44 / 363 / 32.
- The radar sees more because it reads 2.5 times as often.

**Random timing.** All three engines sit at or below a random detector with the same number of readings, every year. Early detection here comes from how many readings an engine gives, not from skill.

**The validated strategy.** The only strategy that ever reached paper testing was EMA momentum 4h CALL, now withdrawn. On corrected data it had:
- 190 calls, profit factor 1.33 (95% 0.86–2.03), out-of-sample PF 1.39;
- a search-adjusted p of 0.95, selection walk-forward PF 0.88, and PF 0.41 with exit IV 10% lower.

The same gate approves 0 of 192 configurations per market. The base engine does not change that picture.

**The evidence score.**
- Twelve facts known at each reading were combined by logistic regression fitted on 2017–20.
- AUC on 2023–24 / 2025–26: 0.498 / 0.503 (Crude) and 0.512 / 0.518 (NG). The bar was 0.55.
- **No score is shown.** The page states this.

**Options test** (detection ≠ profit). Every CONFIRMED reading was bought 5 minutes later as an at-the-money option: Black-76 *modelled* premiums, every MCX charge, spread both ways, 1 tick slippage, the MCX expiry rule.

| Pooled, all years | Trades · won · PF · ₹/trade · max drawdown |
|---|---|
| Crude bullish → calls | 14,460 · 33.0% · **0.73** · −₹273 · ₹39,75,046 |
| Crude bearish → puts | 6,509 · 28.6% · **0.70** · −₹287 · ₹18,67,980 |
| NG bullish → calls | 13,507 · 28.1% · **0.51** · −₹533 · ₹72,18,479 |
| NG bearish → puts | 6,267 · 27.8% · **0.50** · −₹511 · ₹32,02,984 |

- **0 of 72** detector × timeframe cells passed.
- Best search-corrected p: 0.906 (Crude, support base 30m) and 1.0 (NG).
- The walk-forward selection picked nothing in any year.
- Every period lost: Crude calls had PF 0.70 / 0.73 / 0.76 / 0.74 in train, validation, out-of-sample and test.

## I. Missed-rally autopsy

These are the moves the **live Structure Engine did not catch early**, one row each.
- **All years:** the base engine caught 326 of 494 (Crude) and 321 of 477 (NG) early.
- **Untouched 2023–26 alone:** 128 of 200 (Crude, 116 inside entry hours) and 134 of 207 (NG, 112 inside entry hours).

**Which base detector caught them** (all years):
- Crude: early bullish rally 139, failed breakdown recovery 90, failed resistance breakout 73, early bearish breakdown 22, strong support base **2**.
- NG: failed resistance breakout 113, early bullish rally 100, failed breakdown recovery 83, early bearish breakdown 18, strong resistance rejection 6, strong support base **1**.

**What was at the start of these moves** (Crude / NG):
- a support or resistance within 1 ATR (A, C, E or F should fit): 190 / 207;
- a tight range just before (B or D): 124 / 107;
- **no structure at all: 180 / 163**.

That last group is the hard limit: about a third of these big moves start from no recognisable level or range, so no structure detector can see them coming. And every move the base engine newly caught came with readings that were right only at chance rate overall (section E), so "caught early" did not mean "tradable with an edge".

*Every move is listed in run 51489345317 (lines `MROW|…`, public log, no prices). The tables below are generated from those rows, not typed by hand.*

#### Crude Oil: the 12 biggest moves the live Structure Engine did not catch early

| Start (IST) | Move | Size | Nearest level at the start | Grade | Recognised | Live Structure Engine | Why it missed | Detector that fits | Base engine | First base detector | Base min after start | Base lead (min) | Tradable |
|---|---|---:|---|---|---|---|---|---|---|---|---:|---:|---|
| 2019-09-13 14:00 | rally | 11.3 ATR | support 2.4 ATR | STRONG | no | late | Confirmation too late | B (tight range) | early | Failed breakdown recovery | 0 | 260 | yes |
| 2019-04-18 21:00 | rally | 8.8 ATR | support 0.2 ATR | MODERATE | yes | late | Confirmation too late | A or E (at support) | early | Failed breakdown recovery | 60 | 5020 | yes |
| 2017-06-20 13:00 | selloff | 7.7 ATR | resistance 1.4 ATR | MODERATE | no | watch only | Entry price too extended | none fits (no structure at the start) | early | Failed resistance breakout | 30 | — | yes |
| 2024-10-25 20:00 | selloff | 7.5 ATR | resistance 2.9 ATR | MODERATE | no | late | Confirmation too late | none fits (no structure at the start) | early | Failed resistance breakout | 90 | 3600 | yes |
| 2019-08-13 12:00 | rally | 7.3 ATR | support 2.2 ATR | MODERATE | no | late | Confirmation too late | B (tight range) | early | Early bullish rally | 65 | 415 | yes |
| 2023-11-30 16:00 | selloff | 7 ATR | resistance 0.1 ATR | MODERATE | yes | late | Confirmation too late | C or F (at resistance) | early | Failed resistance breakout | 60 | 120 | yes |
| 2019-04-25 15:00 | selloff | 6.6 ATR | resistance 0.6 ATR | MODERATE | yes | watch only | Reversal confirmation too strict | C or F (at resistance) | watch only | Early bearish breakdown | — | — | no |
| 2022-01-20 22:00 | selloff | 6.2 ATR | resistance 0.7 ATR | MODERATE | yes | watch only | Reversal confirmation too strict | C or F (at resistance) | early | Failed resistance breakout | 120 | — | yes |
| 2024-04-17 14:00 | selloff | 6 ATR | resistance 1 ATR | MODERATE | yes | late | Confirmation too late | C or F (at resistance) | watch only | Failed resistance breakout | — | — | no |
| 2019-11-28 23:00 | selloff | 5.7 ATR | resistance 0.5 ATR | MODERATE | yes | late | Session restriction | C or F (at resistance) | late | Early bearish breakdown | 1260 | -365 | no |
| 2020-12-31 17:00 | rally | 5.5 ATR | support 0.5 ATR | STRONG | yes | late | Confirmation too late | A or E (at support) | early | Early bullish rally | 140 | 215 | yes |
| 2021-11-25 23:00 | selloff | 5.5 ATR | resistance 2.7 ATR | MODERATE | no | watch only | Data unavailable | D (tight range) | watch only | Failed resistance breakout | — | — | no |

#### Crude Oil: the 8 biggest moves the base engine also did not catch early

| Start (IST) | Move | Size | Nearest level at the start | Grade | Recognised | Live structure engine | Why it missed | Detector that fits | Base engine | First base detector | Base min after start | Base lead (min) | Tradable |
|---|---|---:|---|---|---|---|---|---|---|---|---:|---:|---|
| 2019-04-25 15:00 | selloff | 6.6 ATR | resistance 0.6 ATR | MODERATE | yes | watch only | Reversal confirmation too strict | C or F (at resistance) | watch only | Early bearish breakdown | — | — | no |
| 2024-04-17 14:00 | selloff | 6 ATR | resistance 1 ATR | MODERATE | yes | late | Confirmation too late | C or F (at resistance) | watch only | Failed resistance breakout | — | — | no |
| 2019-11-28 23:00 | selloff | 5.7 ATR | resistance 0.5 ATR | MODERATE | yes | late | Session restriction | C or F (at resistance) | late | Early bearish breakdown | 1260 | -365 | no |
| 2021-11-25 23:00 | selloff | 5.5 ATR | resistance 2.7 ATR | MODERATE | no | watch only | Data unavailable | D (tight range) | watch only | Failed resistance breakout | — | — | no |
| 2019-02-20 19:00 | rally | 5.4 ATR | support 2.2 ATR | STRONG | no | watch only | Reversal confirmation too strict | B (tight range) | watch only | Early bullish rally | — | — | no |
| 2019-09-16 23:00 | selloff | 5.4 ATR | resistance none | — | no | late | Session restriction | none fits (no structure at the start) | late | Early bearish breakdown | 885 | -95 | no |
| 2024-08-02 13:00 | selloff | 5.2 ATR | resistance 3.1 ATR | STRONG | no | late | Confirmation too late | none fits (no structure at the start) | late | Early bearish breakdown | 155 | 25 | no |
| 2018-01-11 20:00 | selloff | 5.1 ATR | resistance none | — | no | late | Confirmation too late | none fits (no structure at the start) | watch only | Early bearish breakdown | — | — | no |

#### Natural Gas: the 12 biggest moves the live structure engine did not catch early

| Start (IST) | Move | Size | Nearest level at the start | Grade | Recognised | Live structure engine | Why it missed | Detector that fits | Base engine | First base detector | Base min after start | Base lead (min) | Tradable |
|---|---|---:|---|---|---|---|---|---|---|---|---:|---:|---|
| 2025-10-24 23:00 | rally | 18.7 ATR | support 0.7 ATR | STRONG | yes | watch only | Data unavailable | A or E (at support) | early | Early bullish rally | 25 | — | no |
| 2019-10-25 18:00 | rally | 16.4 ATR | support 3.8 ATR | STRONG | no | late | Confirmation too late | B (tight range) | early | Failed breakdown recovery | 0 | 3840 | yes |
| 2023-10-24 21:00 | rally | 12.9 ATR | support 2.5 ATR | MODERATE | no | watch only | Reversal confirmation too strict | none fits (no structure at the start) | early | Early bullish rally | 75 | — | no |
| 2019-01-11 19:00 | rally | 10.7 ATR | support 2.4 ATR | MODERATE | no | late | Confirmation too late | B (tight range) | early | Early bullish rally | 135 | 115 | yes |
| 2024-01-24 21:00 | selloff | 8.9 ATR | resistance 0.2 ATR | STRONG | yes | late | Confirmation too late | C or F (at resistance) | late | Early bearish breakdown | 155 | -20 | no |
| 2020-05-25 11:00 | rally | 8.4 ATR | support 1.1 ATR | MODERATE | no | watch only | Session restriction | none fits (no structure at the start) | early | Early bullish rally | 105 | — | yes |
| 2026-01-16 22:00 | rally | 8.2 ATR | support 0.1 ATR | MODERATE | yes | watch only | Entry price too extended | A or E (at support) | early | Failed breakdown recovery | 0 | — | yes |
| 2017-09-26 22:00 | rally | 7.9 ATR | support 0 ATR | MODERATE | yes | watch only | Data unavailable | A or E (at support) | early | Failed breakdown recovery | 60 | — | no |
| 2024-12-27 23:00 | rally | 7.9 ATR | support 4.3 ATR | MODERATE | no | watch only | Session restriction | none fits (no structure at the start) | early | Failed breakdown recovery | 10 | — | no |
| 2026-01-30 22:00 | selloff | 7.9 ATR | resistance 1 ATR | WEAK | no | late | Confirmation too late | C or F (at resistance) | watch only | Strong resistance rejection | — | — | no |
| 2023-03-03 23:00 | selloff | 6.9 ATR | resistance none | — | no | watch only | Session restriction | none fits (no structure at the start) | watch only | Strong resistance rejection | — | — | no |
| 2017-05-25 22:00 | rally | 6.7 ATR | support 0 ATR | MODERATE | yes | watch only | Data unavailable | A or E (at support) | early | Early bullish rally | 80 | — | no |

#### Natural Gas: the 8 biggest moves the base engine also did not catch early

| Start (IST) | Move | Size | Nearest level at the start | Grade | Recognised | Live structure engine | Why it missed | Detector that fits | Base engine | First base detector | Base min after start | Base lead (min) | Tradable |
|---|---|---:|---|---|---|---|---|---|---|---|---:|---:|---|
| 2024-01-24 21:00 | selloff | 8.9 ATR | resistance 0.2 ATR | STRONG | yes | late | Confirmation too late | C or F (at resistance) | late | Early bearish breakdown | 155 | -20 | no |
| 2026-01-30 22:00 | selloff | 7.9 ATR | resistance 1 ATR | WEAK | no | late | Confirmation too late | C or F (at resistance) | watch only | Strong resistance rejection | — | — | no |
| 2023-03-03 23:00 | selloff | 6.9 ATR | resistance none | — | no | watch only | Session restriction | none fits (no structure at the start) | watch only | Strong resistance rejection | — | — | no |
| 2017-11-24 22:00 | rally | 6.6 ATR | support 1.7 ATR | MODERATE | no | late | Confirmation too late | none fits (no structure at the start) | watch only | Strong support base (accumulation) | — | — | no |
| 2020-03-11 19:00 | selloff | 6.5 ATR | resistance 0.6 ATR | MODERATE | yes | late | Confirmation too late | C or F (at resistance) | watch only | Strong resistance rejection | — | — | no |
| 2024-11-21 23:00 | rally | 6 ATR | support 3.1 ATR | STRONG | no | watch only | Session restriction | B (tight range) | watch only | Early bullish rally | — | — | no |
| 2020-02-26 20:00 | selloff | 5.9 ATR | resistance 1.9 ATR | STRONG | no | late | Confirmation too late | none fits (no structure at the start) | watch only | Strong resistance rejection | — | — | no |
| 2025-12-23 23:00 | selloff | 5.9 ATR | resistance 5.3 ATR | STRONG | no | watch only | Session restriction | none fits (no structure at the start) | watch only | Early bearish breakdown | — | — | no |

## J. Tests and build (section 12 checks)

1. **Full tests pass.**
   - Frontend: **97 files, 1,054 tests**. The two new files are `baseDetect.test.ts` (21) and `baseEngine.test.ts` (13).
   - Worker: **28 files, 123 tests**.
   - Branch "Tests" passed on GitHub for every push.
2. **Historical audit done** (sections C–I). Sealed runs 51486560728 and 51487911693; holdout run 51489345317.
3. **Production build** (`vite build`) succeeded.
4. **TypeScript** is clean for the frontend, the worker and the audit scripts.
5. **Existing panels are unchanged.**
   - The live build (`4d602a8`) and the new build were loaded with identical test data and a fixed clock.
   - All **22** existing Ai Happy panels appear in the same order, and their full text is **identical, word for word**. The only change is one new panel, directly under the Structure Engine.
   - Both builds show the same 4 NO TRADE readings, with no page errors, no error-boundary trips and no sideways scroll at phone width (400 px).
   - Lint warnings are the same 32 as production, all in files this round did not touch.
6. **API compatibility.** No server file changed (`src/`, `wrangler`, worker tests); no API route, response shape or schema changed.
7. **Worker and Cron.** Untouched: `cron.ts`, `happyCron.ts`, `radarCron.ts` and `routes.ts` are identical to production.
8. **No strategy changed.**
   - `frontend/src/utils/strategy`, `utils/radar` and `utils/structure` are identical to production.
   - The only shared file touched is the audit's `scripts/audit/structureTrade.ts`, which gained optional parameters. Its structure-audit output on the real 10-year data is **identical line for line** to the reference run (run 51486560498 against 51476026248, both markets: every table and the data block).
9. **Diff reviewed.** 21 files (all new except `AiHappy.tsx`, which gains 4 lines, and the audit helper above). The section 11 cases are all tests:
   - support reversal, resistance reversal, accumulation breakout, failed breakdown, failed breakout;
   - false support and false resistance breaks;
   - opening gap, missing candles, stale data, duplicate candles, sudden volatility;
   - late confirmation and already-extended moves;
   - repainting and look-ahead: a scan on candles cut at t equals the scan with every later candle present, and every EARLY/CONFIRMED stage is visible at its own candle;
   - isolation in both directions, and no CALL/PUT wording.

## K. Files

- **Engine** (`frontend/src/utils/base/`):
  - `kit.ts`: constants, stages, EXTENDED, point-in-time zones;
  - `zoneDefense.ts`: A and C;
  - `earlyMove.ts`: B and D;
  - `recovery.ts`: E and F;
  - `dataCheck.ts`: duplicates, malformed and missing candles;
  - `features.ts`: the 12 score facts; the rank is not shown;
  - `baseFacts.ts`: holdout facts per detector × timeframe;
  - `engine.ts`: six timeframes, dedupe, "watching since", warnings.
- **Panel:** `components/happy/BaseBox.tsx`, `BaseCard.tsx`, `baseLook.ts`, `hooks/happy/useBase.ts`; `pages/AiHappy.tsx` (+4 lines, inside its own `ModuleGuard`).
- **Tests:** `__tests__/baseDetect.test.ts`, `baseEngine.test.ts`.
- **Audit:** `scripts/audit/baseAudit.ts`, `baseLib.ts`, `baseMore.ts`, `base-holdout.txt`, `.github/workflows/base-audit.yml`; `structureTrade.ts` (optional detector families and entry stage; neutral).
- **Report:** this file.

## L. Deployment status

- **What is deployed:** only the observation module, as section 12 allows.
  - Panel title "🚀 BASE ACCUMULATION & EARLY RALLY INTELLIGENCE", labelled **NOT VALIDATED – OBSERVATION ONLY**, placed below the Structure Engine.
  - Crude Oil and Natural Gas are shown apart: bullish and bearish lists, timeframe, stage, zone, "confirms above/below", "fails below/above", reference levels, evidence, detection time in IST (with the date when it is an earlier session), data freshness and data warnings, each detector's untouched-years record beside chance, and a six-timeframe grid.
- **What it never does:** make a CALL or PUT signal, price an option, pass the approval gate, override NO TRADE or record a trade. Tests guard this.
- **Cost.** It uses the radar's candles, so there are no new requests. It takes about 50–80 ms per market and recomputes at most once a minute.
- **Deployed 24 Dec 2026.**
  - `main` moved from `4d602a8` to `348d2ee`.
  - Deploy Worker (run 51492860981) and main Tests (run 51492861007) passed. The worker version is `3ec1fd1b`.
  - The three crons are unchanged: `*/5`, `1-59/5` and `2-59/5`.
- **Live check.** The production page cannot be opened from the build session. The page check was therefore done on the identical production build served locally (section J.5).
- **Rollback.** Production before this deploy was `4d602a8`. If anything fails, `main` goes straight back to it; nothing has needed it.

## M. Limitations

- **Data.** The prices are Dukascopy NYMEX CFD 5-minute candles in MCX hours, a stand-in because no MCX history is available.
  - Rupees use a smooth USDINR rate.
  - Volume is CFD tick volume, not MCX volume; the volume evidence is marked "n/a" where none exists.
- **Option prices are modelled** (Black-76), not real MCX quotes.
- **The yardsticks are fixed choices.** "Major move" (3 ATR in 12 h) and "right way" (1.5 ATR before 1 ATR) were set before any run. A different yardstick could give different numbers, but the comparison with random timing and chance uses the same yardstick throughout.
- **The random baseline matches counts, not clustering.** It matches the number of readings per year and direction. Real readings cluster across timeframes, which partly explains why random timing covers more moves before 25%.
- **The holdout is 2023–26 for both markets.** The conclusion holds in 2023–24 and 2025–26 separately: before half the move, the base engine was between 3.1 points below and 1.1 points above random timing, and its hit rate was within 1 point of chance in every half.

## N. Does it deserve further development?

**Not as a signal engine.**
- **No version of these six price-structure ideas showed directional skill.** It was tested on two markets and six timeframes, over a 4-year holdout it had never seen.
- **"Detects earlier" here means "reads more often".** A detector with no information at all, given the same number of readings, does as well.
- **The idea closest to the request did worse than chance on untouched years.** That is the strong support base.

As an **observation tool** it is useful:
- It shows the trader, on one screen and in plain words, where bases are forming, where ranges are breaking and where breaks are failing, on every timeframe at once.
- It is honest about timing (no back-dated detections) and about its own record (shown beside chance on every card).

What could still be tried, only if the trader wants it, and only with the same sealed-holdout discipline:
- non-price information: real MCX volume and open-interest changes, option-chain flows, scheduled EIA and storage events;
- longer horizons, where structure may matter more than on a 12-hour move.

Nothing in this round justifies connecting any of it to CALL/PUT signals.
