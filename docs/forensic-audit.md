# Ai Happy: second-level forensic audit (23 Dec 2026)

**Verdict: NO TRADE.** The approved Crude CALL setting did **not** pass independent validation, and no strategy qualifies for Crude Oil or Natural Gas. The fix is a withdrawal mark on the setting, the new quality report and tests: commit `b6812ae` on the development branch. **It is not deployed; production still runs `002aabc` until you approve.** No look-ahead was found. Two data defects in the backtest made the strategy look better than it is.

- Evidence: GitHub run **51232007859** ("Ai Happy forensic audit", 6 of 6 jobs passed). It ran on commit `2d76a3d`, which contains only audit files: `scripts/audit/forensic.ts`, `forensicLib.ts`, `selection.ts`, `fx.ts`, and optional switches in `quant.ts`, `sim.ts` and `indep.ts`. With those switches off, the recorded results are reproduced exactly: 192 of 192 versions in each market, and Crude CALL 186/186 in the independent re-implementation.
- Every losing trade, one row each: [forensic-audit-losing-trades.md](forensic-audit-losing-trades.md).
- **Every option price below is MODELLED (Black-76).** No MCX option history exists, so nothing here is an exchange fill. All results are for one lot, after the spread and every MCX charge.

---

## 1. The approved strategy re-audited (section 2)

**Crude CALL setting:** EMA momentum, 4-hour candles, stop 1 ATR, target 1.5R, stop to cost at 1R, out 15 min before the close.

| | 2017–20 | 2021–22 | 2023–26 | All years |
|---|---|---|---|---|
| As recorded | 85 · PF 1.09 · ₹5,942 | 48 · 1.47 · ₹28,301 | 53 · 1.91 · ₹67,575 | 186 · 1.51 · ₹1,01,818 |
| Corrected data | 86 · 1.15 · ₹9,634 | 46 · 1.44 · ₹23,814 | 58 · 1.35 · ₹32,175 | 190 · 1.31 · ₹65,623 |
| Corrected, live timing | 86 · 1.17 · ₹10,439 | 46 · 1.41 · ₹21,157 | 58 · 1.39 · ₹35,682 | 190 · 1.33 · ₹67,278 |

- **Corrected data:** MCX's expiry rule, plus rupee prices without the yearly USDINR jump (section 2).
- **Live timing:** entry 5 min after the candle close (the server's check), and exits at the next candle's open (the tracker reads finished candles).

## 2. Data leakage, look-ahead and data construction (section 3)

| Stage | Finding | Evidence |
|---|---|---|
| Candles, resampling, 4-hour completion | **No look-ahead.** A 4-hour candle is built only from finished 5-minute candles. The 21:00 candle never trades: its close falls after the session. | Truncation test below |
| EMA, RSI, ATR, daily trend | **No look-ahead.** The daily trend uses only days that had ended. | Truncation test |
| Every decision recomputed from only the data known at that moment (independent code, from the 5-minute candles) | **Crude 1,436 of 1,436 identical**: all 473 signals plus every 10th close. **Natural Gas 1,409 of 1,409.** | Run 51232007859, section B1 |
| Entry candle | First 5-minute open after the close, same session, within 15 min: 322 of 322. Live enters about 5 min later; that is modelled in the live-timing row. | B3 |
| Stop / target | No candle touched both stop and target in the record; the stop would count if one did. A gap through the stop fills at the open (worse). | B3 |
| IV availability | Uses only earlier candles. One **minor** look-ahead: the annualizing constant is the average session length over the whole sample. Recomputed causally, IV differs by 0.16% on average (largest 1.07%; Natural Gas 0.39% / 1.68%). The effect is negligible. | B2 |
| **Rupee conversion — DEFECT** | The harness scales each year by that year's average USDINR, so prices **jump every 1 January**: 2018 +4.6%, 2019 +2.9%, 2020 +5.7%, 2021 0%, 2022 +6.8%, 2023 +3.8%, 2024 +1.2%, 2025 +3.6%, 2026 +2.3%. No MCX contract made those moves. | A1 |
| | Removing the jump changes **43 of 473 Crude signals (9%)**. CALL 2023–26 goes from PF 1.91 / ₹67,575 to **1.75 / ₹60,939**. Changes this small should not flip that many signals: the signal set is fragile, and real MCX prices differ from the CFD by similar amounts. | A2 |
| **Option expiry — DEFECT** (known) | The approximate 16th of the month vs MCX's rule (which matches 10 of 11 published dates): 2023–26 PF 1.91 → **1.45**. | Reality audit; C |
| **MCX calendar — DEFECT (small)** | Trades on days MCX shuts both sessions (26 Jan, 15 Aug, 2 Oct; also Good Friday and 25 Dec): Crude 2 CALL (−₹1,337) and 2 PUT; Natural Gas 1 CALL. Morning-only festival closures are not modelled (no reliable list). | A3 |
| EIA filter | Reports moved by a US holiday are not blocked (approximate rule): Crude 2 CALL (+₹980) and 1 PUT; Natural Gas 1 CALL. The live holiday table has one entry, so live has the same gap. | A4 |
| Contract rolls (risk) | Session-open gaps cluster before NYMEX expiry: Natural Gas averages 3.4% two days before vs about 1.1% typical; Crude 1.4% at 11 days before vs 0.8%. This is consistent with rolls inside the CFD series, which one live MCX contract does not have. Unverified. | A5 |
| Historical bid/ask | None exists: modelled as a 0.4% half-spread (Natural Gas 0.8%), at least one tick. | — |
| Survivorship | None by instrument (both markets traded throughout). | — |
| **Selection — the main risk** | 192 versions per market were searched. 2023–26 had been seen by earlier audits. See section 5. | — |

## 3. Execution reality (section 4) — modelled option prices

Lots: Crude 100 barrels, Natural Gas 1,250 mmBtu. Charges: ₹20 an order, exchange fee 0.05%, CTT 0.05% on the sell side, stamp duty 0.003% on the buy side, SEBI ₹10 per crore, GST 18%.

Crude CALL, corrected live, all years: average premium paid ₹16,232 a lot; spread + charges ₹208 a call; gross ₹1,06,749 → net ₹67,278.

| Crude CALL, corrected live + … | 2017–20 PF · net | 2023–26 PF · net | All years |
|---|---|---|---|
| nothing more | 1.17 · ₹10,439 | 1.39 · ₹35,682 | 1.33 · ₹67,278 |
| 2× spread, 1 tick slippage each side | 1.03 · ₹2,009 | 1.24 · ₹23,160 | 1.17 · ₹38,403 |
| 3× spread | **0.96 · −₹2,995** | 1.13 · ₹12,953 | 1.07 · ₹17,102 |
| 3 ticks slippage each side | 1.08 · ₹5,280 | 1.34 · ₹32,202 | 1.26 · ₹55,880 |
| entry 10 min late | 1.15 · ₹9,497 | 1.33 · ₹31,558 | 1.28 · ₹58,225 |
| **IV 10% lower at exit** | **0.38 · −₹69,319** | **0.42 · −₹99,355** | **0.41 · −₹2,29,887** |
| IV 10% higher at exit | 4.22 · ₹90,449 | 5.03 · ₹1,71,030 | 4.85 · ₹3,65,216 |
| IV level −20% / +20% | 1.32 / 1.05 | 1.54 / 1.27 | 1.48 / 1.20 |

**IV changes dominate.** The backtest holds IV fixed through each trade. A 10% change in IV during a trade (about 3–4 volatility points) moves the result by about **₹1,560 a trade** in the model (₹2,97,165 over 190 trades). That is more than four times the ₹354 average result. Real intraday IV moves are not in the data, so the after-cost edge cannot be established without real option prices.

## 4. Every losing trade (section 5)

Corrected live (as recorded in brackets). The full list is in the companion file.

| Main cause | CALL losers · ₹ | PUT losers · ₹ |
|---|---|---|
| False breakout | 42 · −₹1,16,729 (41 · −₹1,25,338) | 44 · −₹1,73,368 (37 · −₹1,53,122) |
| Trend reversal | 28 · −₹56,575 (24 · −₹35,609) | 20 · −₹41,592 (25 · −₹48,576) |
| Poor timing (under 3 h left) | 16 · −₹11,856 (18 · −₹15,694) | 5 · −₹2,745 (12 · −₹7,205) |
| Expiry (≤ 2 sessions) | 9 · −₹17,258 (10 · −₹21,918) | 7 · −₹18,002 (9 · −₹22,604) |
| Sideways · theta · volatility shock | 4 · 0 · 0 | 3 · 1 · 1 |
| **All losers** | **99 of 190 · −₹2,06,130** | **81 of 139 · −₹2,39,857** |

- **Present as tags, never the main cause:**
  - Excessive premium (IV rank ≥ 0.8): CALL 13, PUT 20.
  - Spread and costs ≥ half the loss: 9 and 8.
  - Theta day-end: 11 and 9.
  - Time decay inside the CALL losses: −₹25,417.
- **Only possible under stress:**
  - SL slippage (3 ticks a side): −₹2,700 on 45 CALL stops.
  - IV contraction (−10%): 37 CALL wins turn into losses (−₹2,97,165).
  - Late exit (next candle's open): 14 CALL trades lose ₹100 or more extra (−₹1,185 in total).
- **Gaps:** none in the record; 1 in Natural Gas.
- **Largest losses:**
  - The worst 10 make about 30% of all losses.
  - 6–7 of them are stopped-out false breakouts.
  - They bunch in 2022: 5 of 10 CALL and 8 of 10 PUT as recorded.
  - 6 of 10 entered with IV in the top third of its past year.
  - Entries near expiry lose ₹2,192 on average, against ₹872 for late-session entries.

## 5. Walk-forward, regimes, multiple testing (section 6)

**Crude CALL, corrected live.** Intervals are 95% bootstrap (10,000 runs); win rate uses Wilson.

| Period | Calls | Won % (CI) | PF (CI) | ₹/call (CI) | P(no edge) | Max DD | Losing run |
|---|---:|---|---|---|---:|---:|---:|
| 2017–20 train | 86 | 47.7 (37–58) | 1.17 (0.68–1.99) | ₹121 (−₹288 to ₹547) | 0.28 | ₹11,444 | 7 |
| 2021–22 validation | 46 | 47.8 (34–62) | 1.41 (0.61–3.01) | ₹460 (−₹569 to ₹1,587) | 0.20 | ₹8,676 | 3 |
| 2023–26 test | 58 | 48.3 (36–61) | 1.39 (0.59–2.98) | ₹615 (−₹807 to ₹2,275) | 0.22 | ₹22,319 | 4 |
| All years | 190 | 47.9 (41–55) | 1.33 (0.86–2.03) | ₹354 (−₹177 to ₹940) | 0.10 | ₹22,377 | 7 |

As recorded, for comparison: 2023–26 P(no edge) 0.059, all years 0.031. Every confidence interval for PF includes 1.

| By year (corrected live) | Calls · PF · net |
|---|---|
| 2017 · 2018 · 2019 | 23 · 0.66 · −₹5,205 · 17 · 1.37 · ₹4,519 · 23 · 1.21 · ₹4,322 |
| 2020 · 2021 · 2022 | 23 · 1.48 · ₹6,803 · 26 · 1.24 · ₹5,003 · 20 · 1.51 · ₹16,154 |
| 2023 · 2024 · 2025 · 2026 | 11 · 0.29 · −₹14,602 · 18 · 1.54 · ₹11,384 · 4 · 1.52 · ₹2,020 · 25 · 1.80 · ₹36,880 |

Rolling two-year windows: PF 0.98, 1.27, 1.32, 1.34, 1.41, 1.03, 0.92, 1.54, 1.78.

- **Volatility regime** (IV rank at entry):
  - Low: 81 calls, PF 0.89, −₹8,821 (2023–26: PF 0.56).
  - Normal: PF 1.24.
  - High: 41 calls, PF 2.05, ₹60,176.
- **Market regime** (60-session move against its own volatility):
  - Bull: 59 calls, PF 1.82.
  - Sideways: 126 calls, PF 1.13 (2023–26: PF 0.82, −₹12,858).
  - Bear: the CALL rule does not trade.
- **Half-year:** Jan–Jun PF 1.78 (₹86,621); Jul–Dec **PF 0.80** (−₹19,343).
- **Dependence on a few trades and years:**
  - All years, the net without the best 1 / 3 / 5 / 10 calls: ₹40,436 / ₹9,217 / **−₹9,465** / −₹47,315.
  - 2023–26 without the best 3: **−₹20,818**.
  - Without 2026, the other nine years make PF 1.19 (₹30,398).
- **Multiple testing (max-t, White's reality check).** Daily net, stationary bootstrap, every cell that passed training:
  - As recorded, 2021–26: single p 0.038, **adjusted for the search 0.54**.
  - As recorded, 2023–26: single 0.073, adjusted 0.67.
  - Corrected, 2021–26: single 0.13, **adjusted 0.95**.
- **Selection walk-forward.** The whole choice is repeated each year on earlier years only, then traded the next year:
  - Crude CALL as recorded, 2020–26: 58 calls, −₹9,121, PF 0.87.
  - Crude CALL corrected: +₹3,159, PF 1.04 (2023–26: −₹4,926, PF 0.88).
  - PUT as recorded: −₹1,21,019, PF 0.74.
  - The process that picked this strategy shows no edge out of sample.

## 6. Every strategy, both markets, CALL and PUT apart (section 7)

8 strategies × 6 timeframes × CALL/PUT × 2 variants = 192 cells per market, judged by the **unchanged gate**.

| Gate stage | Crude as recorded | Crude corrected | Natural Gas as recorded | Natural Gas corrected |
|---|---:|---:|---:|---:|
| Failed training | 158 | 152 | 184 | 183 |
| Failed validation | 29 | 32 | 6 | 6 |
| Failed out-of-sample | 4 | 7 | 2 | 3 |
| Failed "one year" | 0 | 1 (the approved setting) | 0 | 0 |
| **Approved** | 1 | **0** | 0 | **0** |

- On corrected data, the approved setting makes 2023–26 PF 1.35 (₹555 a call). That profit is gone without 2026.
- The same rule on Natural Gas loses in every period, CALL and PUT alike.
- **Nothing new was approved, and nothing was forced on Natural Gas.**

## 7. Live entry and exit (sections 8–9)

| # | Check | Status | Evidence |
|---|---|---|---|
| 1 | Same decision engine on the page and the server | ✅ | Both call `liveDecision` (live.ts). New check: the server's recorded call has the same signal time, side and futures stop as the page's decision on the same candles (happyCron.test). |
| 2–3 | Recorded once; no duplicates | ✅ | Fixed id per signal, claim by write-then-read-back, a "notified" marker. Tests cover overlapping runs. KV has no true lock, so a small race remains if a run lasts over 5 min. |
| 4 | Late signals not pushed | ✅ | Recorded as late, never pushed (test). |
| 5 | Tracked with the page closed | ✅ | The trade-log cron runs the futures tracker (happyTrack tests). |
| 6 | Stop and target on finished candles | ✅ | futuresExit skips forming candles (tests). |
| 7 | First real premium for exits | ✅ | The first LTP after the rule fires; with no LTP it waits (test). |
| 8 | Missing exits stay unknown | ✅ | Without a price an exit is unknown and left out of every number (tests). Edge case: a call still open at the bell takes the post-bell LTP, a real price but up to 15 min after the tested exit. |
| 9 | Live P&L includes costs | ⚠️ partly | The spread and charges are **modelled** on the LTP. The bid/ask captured since fix 8 is not yet used for live P&L. |
| 10 | Suspension cannot silently lift or switch | ⚠️ latent | Suspensions are sticky and never swapped (tests). **Latent defect:** the record is read from the last **200** log entries per market (`MAX_HISTORY`). Past 200 Ai Happy entries, an early crossing could drop out and the suspension could lift. At about 19 calls a year this is years away. Fix proposed, not applied. |
| — | Real-money execution | ✅ none | No order-placement code exists. Every Ai Happy call is a paper call. |

**Live paper results versus the backtest:** cannot be judged here. The production records are unreachable from this session, and the setting went live only today. The new panel shows the live paper record from the same function the server uses.

## 8. Changes made (development branch, commit `b6812ae`) — not deployed

1. **Withdrawn, not deleted:**
   - `validated.ts` marks the Crude setting `withdrawn`, with the reason. Its record stays.
   - `live.ts` gives NO TRADE ("No strategy is currently qualified for live trading — the last one was withdrawn …").
   - `happyCron.ts` makes no call, fetches no market data for it, and never substitutes another setting. A call already pending or running is still finished and tracked.
2. **Quality report** (new, read-only panel below the two market cards). It has three separate boxes: HISTORICAL BACKTEST, INDEPENDENT VALIDATION, and LIVE PAPER PERFORMANCE. They show:
   - validation status and historical sample size;
   - independent test status;
   - live sample, PF, net after costs and max drawdown;
   - unknown exits and suspension status;
   - the last successful audit (run and commit).
   Files: `components/happy/QualityReport.tsx`, `utils/audit/quality.ts`, `utils/audit/forensicFacts.ts`; one line in `pages/AiHappy.tsx`.
3. **Tests:**
   - `happyWithdrawn.test.ts`: server, no call / fetch / push.
   - `forensicAudit.test.ts`: page withdrawal, setting never replaced, quality data kept apart, 4-hour boundaries.
   - `auditCalendar.test.ts`: exact MCX expiry, 10 of 11 published dates.
   - The parity check in `happyCron.test.ts`, whose recording tests keep running on the setting as approved.

**Intentionally untouched:**
- Every other page and engine, routes and APIs.
- Notifications (`notify.ts`), the trade-log store and core, and the ledger.
- `happyRecord.ts`, `happyTrack.ts`, `tradeLogCron.ts`, `futuresExit.ts`, `quotes.ts`, `optionLevels.ts`, `liveMonitor.ts` and `costs.ts`.
- The market cards, the other Ai Happy panels, the monitor bounds, the gate, and the harness defaults.

## 9. Tests run (section 11)

| Run | Result |
|---|---|
| Worker tests | 27 files, **122 passed** |
| Frontend tests | 91 files, **955 passed** |
| Typechecks | Worker `tsc` 0 errors · frontend `tsc -b` 0 errors · audit scripts 0 errors |
| Lint | oxlint 0 errors (32 earlier warnings, none in the new files) |
| Build | `vite build` OK |
| Phone screenshot (400 px, made-up data) | Both cards show NO TRADE with the reason; the panel's three boxes are separate; no sideways scroll |
| Audit workflows on `2d76a3d` | Forensic 51232007859: 6/6 passed. Reality 51232007597: 5/5 passed (Crude CALL 186/186, PUT 136/136, Natural Gas 173/173 and 156/156; tracker 186/186). Quant 51232007616 and Tests 51232007559: passed. |

**Section 11 coverage, existing and new:**
- Candle boundaries: new.
- Daily-history minimum: reality fixes, cron.
- 4-hour completion.
- Duplicates.
- Late signals.
- Stop and target.
- Missing quotes: happyTrack.
- Spread and costs: liveMonitor, cost parity.
- Exact MCX expiry: new.
- Market close: timed exit at 23:40 in winter.
- Suspension thresholds.
- Frontend/server parity: new assertion.

## 10. Remaining limitations and missing data

- **No MCX option history.** Every premium, IV path, spread and slippage figure is modelled. The live bid/ask capture only started with `002aabc`.
- **The live paper record** cannot be read from this session.
- **Price data:**
  - The data is a Dukascopy CFD on NYMEX, not MCX contracts, so roll gaps and the basis are unverified.
  - The smooth USDINR still uses yearly averages, not daily rates.
  - Morning-only holidays are not modelled.
  - EIA holiday shifts are approximate.
- **Random-timing test:** not re-run on corrected data. The setting failed an earlier gate first.
- **Small samples:** 46–58 calls per period.

**Recommended next steps (each needs your approval):**
1. Deploy `b6812ae` (NO TRADE).
2. Keep Natural Gas on NO TRADE.
3. Fix the 200-entry record window: a sticky suspension marker, or read the permanent ledger.
4. Use the captured bid/ask in live P&L.
5. Use a daily USDINR series and MCX's holiday list in any future backtest.
6. Do not re-approve any strategy until it passes the gate on corrected data **and** on paper calls made after 23 Dec 2026.

## Commits

- **Audit harness:** `2d76a3d` (audit files only; app unchanged).
- **App changes:** `b6812ae` (withdrawal, panel and tests). Development branch only, NOT deployed.
- **This report:** the commit that adds it.
- **Production:** `main` = `002aabc`.
