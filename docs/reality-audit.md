# Ai Happy: independent reality audit (23 Dec 2026)

**Findings only. Nothing in the app, server, alerts or validated settings was changed.** To re-run the backtests (price history can only be downloaded on GitHub's machines), four new audit-only files were added on the development branch (commit `03f0d7b`, not deployed): `scripts/audit/reality.ts`, `scripts/audit/indep.ts` (an independent re-implementation), `scripts/audit/reproCheck.ts` and `.github/workflows/reality-audit.yml`. Run 51216721192: all 4 jobs passed. Historical paper records were not touched (the production data cannot be reached from this session).

Every losing CALL, one row each: [reality-audit-losing-calls.md](reality-audit-losing-calls.md).

## Verdict in brief

1. **The backtest numbers are correct and reproducible.** An independent re-implementation matched the harness trade for trade (Crude CALL 186/186, PUT 136/136; Natural Gas 173/173 and 156/156). All 192 versions per market re-ran identically to the committed results.
2. **The evidence is weaker than the app presents it.** Random-timing p = **0.008** with 10,000 runs (the app shows 0.005, the floor of a 200-run test). It does not survive a correction for the whole 192-version search. The 2023–26 test window was already used to pick this same strategy family in the previous audit. The best 10 of 186 calls made more than all the profit.
3. **Live does not run exactly the tested strategy.** The paper tracker closes at the bell instead of 15 minutes before it and exits on premium levels instead of futures levels. The live daily trend is read from only about 62 days. Modelled together, the realistic live result for 2023–26 is PF 1.72 / ₹59,275 against the tested PF 1.91 / ₹67,572.
4. **The auto-suspension rule is unreliable.** It would wrongly suspend a strategy that performs exactly as tested 13% of the time at its first verdict, and 53% of the time within 100 calls. It catches a no-edge strategy only 42% of the time at the first verdict.
5. **Natural Gas and Crude PUT are correctly on NO TRADE.** The same rule loses money on Natural Gas in every period, CALL and PUT alike.

**Recommendation:** keep Crude CALL as a paper forward test only, not a validated real-money strategy. First fix the live-vs-backtest gaps so the paper record really tests the approved rules. Keep Natural Gas and PUT on NO TRADE. Change no thresholds.

---

## 1. Reproduction: Crude and Natural Gas, CALL and PUT separately (items 1, 2, 4)

**Crude, the approved setting** (EMA momentum, 4-hour candles, stop 1 ATR, target 1.5R). One lot, after the spread and all charges. Option prices are modelled.

| Side · period | Calls | Won | PF | ₹/call | Net ₹ | Max DD ₹ | vs record |
|---|---:|---:|---:|---:|---:|---:|---|
| CALL 2017–20 | 85 | 45.9% | 1.09 | 70 | 5,940 | 13,246 | identical |
| CALL 2021–22 | 48 | 50.0% | 1.47 | 590 | 28,301 | 12,239 | identical |
| CALL 2023–26 | 53 | 50.9% | 1.91 | 1,275 | 67,572 | 17,712 | identical |
| PUT 2017–20 | 48 | 39.6% | 1.37 | 342 | 16,410 | 18,281 | not approved |
| PUT 2021–22 | 26 | 23.1% | 0.42 | −2,006 | −52,153 | 72,775 | not approved |
| PUT 2023–26 | 62 | 38.7% | 0.99 | −17 | −1,043 | 18,191 | not approved |

These PUT rows use the CALL's exits. Tested with its own best setting (2 ATR / 2R), the PUT also failed the 2021–22 check in the re-audit.

**Natural Gas, the same rule (not approved):** CALL PF 0.65 / 0.67 / 0.81 (−₹22,378 / −₹51,184 / −₹19,360). PUT PF 0.59 / 0.41 / 0.53 (−₹21,293 / −₹34,798 / −₹45,656). It loses in every period on both sides.

**Independent check:** separately written code with its own 4-hour candles, indicators, rule, volatility, Black-76, trading-time clock, expiry, costs and replay.

| Check | Result |
|---|---|
| 4-hour candles and volatility per candle | identical (10,295 candles) |
| Signals | 473 = 473; none only on one side |
| Crude trades: entry, exit time, exit type, net within ₹1 | CALL 186/186 · PUT 136/136 |
| Natural Gas trades | CALL 173/173 · PUT 156/156 |
| Same replay run twice | identical |
| Whole re-audit re-run (192 versions per market) | Crude 192/192, NG 192/192 identical; same candle counts (4,51,073 · 4,44,368) |

**No calculation bug was found in the backtest.**

## 2. Every losing CALL (item 3)

96 of the 186 CALLs lost. Full list in the companion file. Summary:

| Precise failure | All years | 2023–26 | ₹ lost (all years) |
|---|---:|---:|---:|
| Day end: price drifted down, stop never hit | 44 | 9 | 75,112 |
| Never went 0.5R our way, then stopped | 28 | 7 | 96,148 |
| Went 0.5–1R our way, then reversed to the stop | 7 | 3 | 22,097 |
| Reached 1R, came back to cost (time decay + costs) | 7 | 2 | 4,204 |
| Day end: price flat or up, premium decayed | 7 | 3 | 3,166 |
| Small gain, costs made it a loss | 3 | 2 | 383 |

**What this means:** 51 of 96 losers (53%) never hit either the stop or the target; the forced same-day exit closed them. The signal comes from a 4-hour candle and the daily trend, but every trade must end the same day. The 21:00 signals have only 2h20–2h45 left, and they earned just ₹218 a call against ₹742 for the others. This is a design weakness, not a code bug. Testing a fix for it would need fresh data.

## 3. Do profits depend on particular years or regimes? (item 5)

| Year | 2017 | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Calls | 24 | 16 | 24 | 21 | 28 | 20 | 9 | 16 | 2 | 26 |
| Net ₹ | −3,199 | 4,778 | −1 | 4,364 | 140 | 28,161 | −8,929 | 12,393 | 5,270 | 58,841 |

- **Years:** yes, heavily. 2026 alone is 58% of the ₹1,01,818 ten-year net, and 2022 plus 2026 make 85%. The other eight years together made ₹14,816 from 140 calls (₹106 a call).
- **Trades:** extreme. The best 5 calls are 83% of the net and the best 10 are 123%; without those 10 the strategy loses ₹23,614. This is typical of trend-following, but it means a short live run can easily show a loss.
- **Regimes:** no dependence on the 1-hour regime (bull PF 1.52, sideways PF 1.50). By volatility: high IV rank PF 1.92, low 1.69, normal 1.33. By daily trend: up PF 1.61 (154 calls), flat PF 1.14 (32 calls). By half-year: Jan–Jun PF 1.82, Jul–Dec PF 1.07. All of these are descriptive and none was tested as a rule.

## 4. Modelled Black-76 premiums vs the live option chain (item 6): UNVERIFIED

This cannot be checked from here. No MCX option history exists, and the live chain is not reachable from this session. The server also discards the chain's bid, ask and Greeks; it keeps only LTP, close, OI and volume. **Proposed method:**

1. At each signal and each 5-minute tracker check of an Ai Happy call, save the ATM CE/PE LTP, bid, ask and IV, plus the futures price and time to expiry.
2. Price the same option with the backtest's model (realized volatility × 1.15).
3. Report the model error, the real spread against the assumed 0.4%, and slippage.

Each live call already records `premiumRatio`, the live IV against the tested IV, which checks the IV part as soon as calls exist.

## 5. Expiry, IV, spreads, slippage and charges (item 7)

| Assumption | Status | Evidence |
|---|---|---|
| Charges (₹20/order, exchange 0.05%, CTT 0.05% sell, stamp 0.003% buy, SEBI ₹10/cr, GST 18%) | **Verified** | Rates checked against published broker rates on 22 Dec. MCX's own exchange fee is 0.0418%, so 0.05% is slightly conservative. App = harness (cost parity test). |
| Expiry (backtest: Crude ~16th, NG ~24th, moved off weekends) | **Approximate** | Real rule: options expire 2 business days before the futures expiry. Crude Dec 2026: 16 Dec, model right. Crude Mar 2026: 17 Mar, model 1 day early. NG Feb 2026: 20 Feb, model 4 days late. Live uses the real chain expiry. |
| IV = 5-session realized volatility × 1.15 (Crude floor 22%, cap 100%) | **Unverified** | No option history. |
| Half-spread 0.4% of premium each side (Crude) | **Unverified** | The server discards bid/ask. |
| Slippage 0 (stress 1–3 ticks) | **Unverified** | Small effect in tests. |
| Futures = Dukascopy NYMEX CFD × yearly-average USDINR | **Unverified** | Live uses MCX candles of one contract, not stitched across rolls. |

**Sensitivity**, using the independent replay with one change at a time (2023–26 PF and net; ten-year net):

| Change | 2023–26 | All years |
|---|---|---:|
| As tested | PF 1.91 · ₹67,575 | ₹1,01,818 |
| Expiry 1 day earlier | PF 1.54 · ₹45,180 | ₹87,359 |
| Expiry 1 day later | PF 1.72 · ₹61,034 | ₹1,05,734 |
| Expiry 3 days earlier / later | PF 1.65 · ₹56,731 / PF 1.95 · ₹65,223 | ₹89,236 / ₹1,10,289 |
| IV 20% lower / higher | PF 2.12 · ₹78,451 / PF 1.74 · ₹58,235 | ₹1,29,957 / ₹77,467 |
| IV fixed 30% / 45% | PF 2.25 · ₹86,655 / PF 1.85 · ₹65,497 | ₹1,37,680 / ₹83,352 |
| 2× / 3× spread | PF 1.72 · ₹56,747 / PF 1.55 · ₹45,921 | ₹76,612 / ₹51,408 |
| 1 / 3 ticks slippage each side | PF 1.89 · ₹66,515 / PF 1.85 · ₹64,395 | ₹98,098 / ₹90,659 |
| Entry 5 / 10 min late | PF 1.95 · ₹69,326 / PF 1.84 · ₹63,429 | ₹1,00,297 / ₹91,913 |
| Exit at the bell (as the live tracker) | PF 1.74 · ₹58,836 | ₹1,07,007 |
| 5 min late + bell + 2× spread | PF 1.61 · ₹49,529 | ₹80,316 |

2023–26 stays positive under every change. **2017–20 turns negative** with IV +20% (−₹1,068), IV 45% (−₹9,013), 2× spread (−₹865) or 3× spread (−₹7,672). A one-day expiry error moves the 2023–26 net by up to a third, so the result hangs on a few trades.

## 6. Backtest vs live paper recording (item 8)

| | Backtest | Live paper call | Effect (modelled on history) |
|---|---|---|---|
| Entry | Next 5-min open after the 4-hour close, + half spread | Chain LTP at the server's check about 5 min after the close (the 10-min check if the first fails) | Neutral (5 min late: PF 1.95) |
| Exits | Futures levels, touched within a candle; stop to the futures entry at 1R | **Premium** levels (Black-76 at mid-horizon), sampled every 5 min; stop to the entry premium at T1 | 13 of 186 exit types differ; target hits 18 vs 26 |
| Day end | 15 min before the close | **After the bell**, at the last premium | 2023–26 −13% |
| Daily trend | Full history | **≈ 62 days** (90-day 30-min history) | 11 of 197 tested CALL signals missed, 3 extra; 9.2% of closes read a different trend |
| Extra live checks | none | reward:risk ≥ 1.16 after costs, price within 0.3 ATR, liquidity, IV ≤ 1.6× tested, data quality, 2 stops a day | Reward and chase checks block 3 of 186 (−₹2,204); the others cannot be tested on history |
| Expiry · premium | Approximate · modelled | Real chain · real LTP | See section 5 |

**All of it together** (only calls the live checks pass, entered at the server's check, tracked the live way):

| Period | Live-equivalent | As tested |
|---|---|---|
| 2017–20 | 82 calls, PF 1.15, ₹8,994 | PF 1.09, ₹5,940 |
| 2021–22 | 48 calls, PF 1.44, ₹28,575 | PF 1.47, ₹28,301 |
| 2023–26 | 53 calls, PF 1.72, ₹59,275, DD ₹20,524 | PF 1.91, ₹67,572, DD ₹17,712 |

With only the live tracker changed (same entries), 2017–20 becomes PF 0.99 (−₹985).

Of the 11 missed signals, 9 were losing trades in the backtest. That is luck on past data, **not** a reason to keep the gap: the live rule is simply not the tested rule there.

## 7. Timestamps, candle completion, duplicates and retries (item 9)

- **Timestamps:** consistent. The signal time is the 4-hour candle close (13:00, 17:00, 21:00 IST). The server acts from 60 s to 15 min after it, which in practice means its 5- and 10-minute checks. `openedAt` is the check time and `dataAt` is the last 5-minute candle.
- **Candle completion: latent defect.** A 4-hour candle counts as finished by the clock alone. The freshness check allows a feed up to 12 minutes old, and the quality check looks only for gaps between candles, not a missing tail. So if the feed lags 5–12 minutes, a signal can be read from an incomplete candle.
- **Duplicates: sound.** Every signal gets a fixed id (`happy-<SYM>-<signal time>`). A pending record is claimed by write-then-read-back, there is a "notified" marker, and the merge keeps one entry per id. Worker tests cover overlapping runs. KV has no true lock, so a small race window remains if two runs overlap, which needs a run longer than 5 minutes.
- **Retries: one defect.** A failed write is retried for up to 3 hours in the same session, and the push is saved before sending. But a call confirmed late is still pushed as a fresh "BUY … @ Rs <signal-time premium>", up to 3 hours after the signal, with no "late" warning.
- **Other confirmed issues:**
  - A day-end close without a post-close price, or an expired-strike sweep, is booked at the entry premium. That hides the real time decay in the live record.
  - The EIA holiday table holds one entry (24 Dec 2026, gas), so 2027's shifted weeks are missing. The backtest models no shifts at all.
  - The page's "net" uses a flat ₹150/₹200, while the suspension rule uses the cost model.

## 8. The live suspension rules (item 10)

Rule: at 20+ closed calls, suspend if PF < 0.8 or drawdown > 1.5 × ₹17,712 (= ₹26,568). Tested by 20,000 bootstrap runs per row:

| If live calls behave like | Suspended at call 20 | by 50 | by 100 | Never by 100 | Share caused by the drawdown rule |
|---|---:|---:|---:|---:|---:|
| 2023–26 as tested | 13.4% | 31.9% | **53.1%** | 46.9% | 73% |
| All years 2017–26 | 19.6% | 35.6% | 50.9% | 49.1% | 41% |
| 2017–20 (thin edge) | 30.3% | 48.9% | 56.0% | 44.0% | 7% |
| No edge | **42.3%** | 69.9% | 89.2% | 10.8% | 35% |
| Losing ₹500 a call | 63.6% | 91.0% | 99.1% | 0.9% | 22% |

The drawdown limit comes from a 53-call test, but drawdowns grow with more calls, so a strategy that performs exactly as tested is likely to be suspended eventually. At 20 calls, PF is too noisy to separate good from useless. At the tested pace of about 19 calls a year (between 2 and 28 in different years), the first verdict takes about a year. A suspension is also permanent by construction, because no new calls are made.

---

## Deliverable

### A. Confirmed bugs (code does not do what its own description says)

1. **The paper record closes after the bell, not 15 min before it.** This contradicts the tested exit and the on-screen instruction ("Close it 15 min before the MCX bell"). Evidence: `tradeLogCron.ts` → `closeRunningAtSessionEnd`, and `ValidatedCard.tsx`.
2. **The paper record exits on premium levels sampled every 5 minutes, not the tested futures levels.** `liveMonitor` claims the live record is comparable with the backtest; on history the two differ (section 6).
3. **The live daily trend is read from ≤ 90 days**, so the live signal is not the tested rule on about 6% of CALL signals. The server already downloads 270 days of daily candles for other features (gap study, alerts), but Ai Happy does not use them.
4. **A 4-hour candle can be treated as finished while its last 5-minute candles are still missing** (12-minute freshness allowance, no check of the final candle).
5. **A late-confirmed call is pushed as a fresh BUY** at the old premium, up to 3 hours late.
6. **Exits without a real price are booked at the entry premium** (`exitPriceFor` default), which flatters the live record.
7. **The random-timing p is shown as 0.005**, the floor of a 200-run test; 10,000 runs give 0.008.
8. **Two different "net" figures for the same calls** (flat ₹150/₹200 vs the cost model).
9. **The EIA holiday table has a single entry**, so shifted 2027 weeks protect the wrong hour.
10. **Days to expiry assume a 23:30 close** even when the session closes at 23:55 (trivial).

No bug was found in the backtest calculations, costs, look-ahead protection, duplicate prevention or the reward and chase checks.

### B. Statistical weaknesses

1. **Significance against the size of the search.** p = 0.008 passes as a single test, and only just passes a correction over the 5 Crude versions that reached 2023–26 (≤ 0.010). It fails a correction over the 34 that passed training and were judged on 2021–22 (≤ 0.0015), and over the full search (≤ 0.00026 per market, 0.00013 for both).
2. **2023–26 is not clean out-of-sample data.** The same EMA-momentum 4-hour family (previously 2 ATR / 3R) was chosen on 2022–26 in the last audit. The only clean test data starts on 23 Dec 2026.
3. **Profit concentration:** the best 10 calls make 123% of the net; 2022 + 2026 make 85%; 2023 lost money; 2025 had only 2 calls.
4. **Thin training edge:** 2017–20 PF 1.09 (₹70 a call), which turns negative under modest cost or IV changes.
5. **The bootstrap 5% bound of the 2023–26 mean is ₹11 a call**, barely above zero.
6. **Small samples:** 53 out-of-sample calls; subsets of 20–70.
7. **Sensitivity to the expiry approximation:** one day changes the 2023–26 net by up to 33%.
8. **The suspension rule has low power and high false alarms** (section 8).

### C. Backtest/live mismatches

Six, set out in section 6: exit timing, exit mechanics, the daily-trend window, entry timing and price, expiry and premium source, and the live-only checks. Two more: the data source (one MCX contract vs a continuous CFD) and EIA holiday weeks. The modelled combined effect on 2023–26 is −12% net (PF 1.91 → 1.72).

### D. Losing-trade classifications

Section 2, and all 96 rows in [reality-audit-losing-calls.md](reality-audit-losing-calls.md).

### E. Verified vs unverified

- **Verified:** backtest arithmetic and trade logic (independent re-implementation); reproducibility (all 384 versions); no look-ahead (480 calls, 720 indicator values, earlier run); cost formula and rates; live signal code = tested rule on the same candles, except for the daily window; live reward and chase checks consistent with the tests; duplicate and retry logic (worker tests); the expiry rule (broker sources, partly dated).
- **Unverified:** real option premiums vs Black-76; IV level; bid-ask spread; slippage; Dukascopy CFD vs MCX contract prices and rolls; exact historical expiry dates; EIA holiday weeks; exchange holidays; feed timeliness; and any live paper result, since none exists yet for this setting and the production records are unreachable from here.

### F. Recommended fixes, ranked by severity

| # | Severity | Fix (Ai Happy only; other pages untouched; old records kept as they are) |
|---|---|---|
| 1 | High | **Make the paper tracker follow the tested exits** for new Ai Happy calls: futures-level stop and target, stop to cost at 1R, close 15 min before the bell. Calls already recorded keep their rules. |
| 2 | High | **Feed the daily trend from the 270-day daily candles** the server already loads. They cover one contract only, so check the history length after each roll. Prove it with the live-window replay (target: 0 signals differ). |
| 3 | High | **Replace the suspension rule with a calibrated one:** a sequential/bootstrap test with a stated false-alarm rate, and a drawdown limit that scales with the number of calls. |
| 4 | High | **Label Crude CALL as a "paper forward test"**, not "validated", and show p = 0.008 with the search-size context. No real-money wording. Natural Gas and PUT stay NO TRADE. |
| 5 | Medium | **Treat a 4-hour candle as finished only when its last 5-minute candle has arrived.** |
| 6 | Medium | **Don't push a call confirmed after its 15-minute life as a fresh BUY**; record it, marked late. |
| 7 | Medium | **Leave exits with no real price out of live statistics** (shown as "unknown") instead of booking them at entry. |
| 8 | Medium | **Save bid, ask and IV at signals and tracker checks**, so the premium model, spread and slippage can be verified (section 4). |
| 9 | Medium | **Backtest with the real MCX expiry rule** (2 business days before the futures expiry). Robustness check only; no re-selection on 2023–26. |
| 10 | Low | **Add the 2027 EIA holiday schedule** for crude and gas, with tests. |
| 11 | Low | **One cost model for every "net" figure.** |
| 12 | Low | **Use the real 23:55 close in days-to-expiry.** |
| 13 | Low | **Add a KV lock (Durable Object) only if overlapping runs are ever seen.** |

### G. Tests required before deployment

1. **Tracker parity:** a new Ai Happy call exits on futures levels (stop, 1R → cost, target) and closes 15 min before the bell. Calls already recorded and other pages' calls behave exactly as before (snapshot tests).
2. **Daily-trend parity:** a unit test that the daily trend comes from the long daily series. The reality-audit workflow, re-run, must show 0 missed or extra signals in section C, with sections A and B unchanged.
3. **Candle completeness:** no signal from a 4-hour candle missing its final 5-minute candle, and a signal once it arrives within the 15-minute life.
4. **Late push:** a pending call confirmed after 15 minutes is recorded but not pushed as a fresh BUY. Push-once behaviour stays as tested.
5. **Unpriced exits** are excluded from `liveMonitor` and the page's statistics.
6. **Suspension:** unit tests for the new thresholds, plus a Monte Carlo test that the false-alarm rate stays within the stated level (for example ≤ 5% within 100 calls for the as-tested distribution) and that a no-edge strategy is caught at the stated rate.
7. **EIA:** tests for 2027 holiday-shifted weeks (crude Wednesday → Thursday, gas Thursday → Wednesday or Friday).
8. **Regression:** all frontend and worker tests, typecheck, build, phone-width screenshots of Ai Happy, the cost parity test, and the reality-audit and quant workflows re-run with the backtest numbers unchanged.

### H. Waiting for your approval

Nothing will be implemented until you choose which of fixes 1–13 to apply. Please also say whether to keep the four audit-only files on the development branch (they never reach the live app) or remove them.

---

## Fixes applied (approved 23 Dec 2026: all High and Medium fixes; Low fixes 10–13 not applied)

Evidence comes from the "Ai Happy reality audit" workflow, job `fixes` (`scripts/audit/fixcheck.ts`), runs 51222261303 and 51223704632.

| # | Fix | Evidence |
|---|---|---|
| 1 | **New paper calls follow the tested exits on the futures**: stop, stop to cost at 1R, target 1.5R, out 15 min before the close. The server replays the finished 5-minute futures candles from entry (`strategy/futuresExit.ts`, `src/happyTrack.ts`) and closes at the first live premium after the rule fires. Calls already recorded keep their old rules, and other pages are untouched. | Same entries replayed with the live function end the same way, on the same candle, as the backtest for **186 of 186** CALLs. Live-equivalent 2023–26 is now PF 1.95 / ₹70,836 (old tracker: PF 1.72). |
| 2 | **Daily trend from the server's daily history** (`strategy/dailyTrend.ts`), with NO TRADE under 90 daily candles. One MCX contract carries about 105–125 sessions, because contracts are listed about 6 months ahead. | Of 7,014 four-hour closes, the signals that differ from full history: before **25**; with 90 candles **14**; with a typical 110 **5**; with 270 days **0** (not available from one contract). |
| 3 | **Calibrated suspension rule** (`validated.ts` `monitor`, `liveMonitor.ts`), from bootstrap bounds on net and drawdown at each call count. | A strategy as good as its test is wrongly suspended within 200 calls **4.4%** of the time (old rule: 53% within 100). A no-edge strategy is caught 35% by 50 calls and 59% by 100. |
| 4 | **"Paper forward test" wording** everywhere Ai Happy calls appear (card, push, alerts, panels), random-timing p = 0.008 (10,000 runs) with the search-size context, and the exact-expiry result shown. | Screenshots at 400 px; frontend tests. |
| 5 | **A candle is read only once its last 5-minute candle has arrived.** | Frontend test. |
| 6 | **A call confirmed after its 15-minute life is recorded as late and never pushed** as a fresh call. | Worker test. |
| 7 | **Exits with no real price are left out of Ai Happy's statistics** and counted as unknown. | Frontend tests. |
| 8 | **Best bid and ask** are carried from the existing quote call (no extra API calls). Each call keeps the quote and the backtest model's premium at entry and exit, plus spread statistics. | Worker and frontend tests. This allows the section 4 comparison once live calls accumulate. |
| 9 | **Backtest with MCX's expiry rule** (`scripts/audit/expiry.ts`, audit only). The rule matches 10 of 11 published dates. | 2023–26 falls from PF 1.91 / ₹67,575 to **PF 1.45 / ₹38,630** (54 calls). 2017–20: PF 1.12. 2021–22: PF 1.46. Nothing was re-chosen; the strategy stays a paper forward test. |

**Still open:**
- **Daily trend:** the single-contract daily history leaves a small mismatch (above).
- **Premium model:** real premiums, spread and slippage remain unverified until paper calls with saved quotes accumulate.
- **Expiry result:** the exact-expiry figure shows the backtest's headline depends on its expiry approximation.
