# Ai Happy — quantitative re-audit, root causes and repair (23 Dec 2026)

Rollback point: commit `ad33011` (`backup/ai-happy-pro-v1/README.md` has the one-line restore and the behaviour
recorded before this work). Harness: `scripts/audit/quant.ts`, workflow "Ai Happy quant re-audit", run
51203776036. All numbers below are from that run, on 2017–2026 five-minute data (450,894 Crude and 444,189
Natural Gas candles, Dukascopy front-month CFDs cut to MCX hours, ₹ at the yearly average USDINR).

## 1. Problems found

1. **The live strategy did not survive an independent, side-by-side test.** Crude EMA momentum 4h (stop 2 ATR,
   3R, both sides) was approved on a two-way split.
   - The CALL side lost money on 2017–20: 82 calls, PF 0.99, −₹886.
   - The PUT side failed 2021–22 (PF 1.03), the bootstrap bound (−₹523) and the random-timing test (p = 0.169).
2. **Option targets used "premium + delta × futures move".** Measured on the live strategy's trades against
   Black-76, the shortcut was off:
   - stop: −24.5%;
   - T1: −6.2%;
   - T2: −14.5%;
   - T3: −21.3%.

   That is, it understated target premiums and overstated the loss at the stop.
3. **A failed trade-log write lost the signal for good.** `happyCron` saved its "already handled" marker first;
   if the write then failed, the call was never retried. Call ids also depended on the clock, so overlapping runs
   could record a call twice, and a push could go out without a confirmed record.
4. **A "reward ≥ 1 : 1.5 after costs" rule (from the Pro upgrade) was never tested itself.** It would have blocked
   every call of any strategy whose tested target is 1.5R.
5. **The shared option chain (all pages) prices IV and Greeks, and picks its ATM strike, at the previous close.**
   This was found in the Pro audit. Ai Happy re-reads the chain at the live price; other pages are left as they
   are.

## 2. Why CALL (and PUT) signals lost — root causes

From the old-engine autopsy (Pro audit, about 150,000 trades) and this run:

- **No direction edge.**
  - The call was right at the day's close only 48–52% of the time.
  - Before costs, the average call was about break-even (−₹33 to +₹9 Crude, −₹23 to −₹10 NG).
  - Costs of ₹245–₹422 a call turned that into a steady loss.
- **Stops inside normal noise.** About half of all calls ended at the stop, and 56–58% of those then moved
  1 ATR the called way the same day.
- **CALL setups rarely worked at all in 2017–20.**
  - Of 48 Crude CALL versions, only 2 made money on 2017–20; of 48 NG CALL versions, only 1.
  - For comparison, 15 of 48 Crude PUT versions made money in the same years, but all but one failed in 2021–26.
- **What hurt Crude CALLs most** (chosen settings, 2017–26: 449 trades, 59% lost):
  - "against the higher-timeframe trend": 41% of CALL trades, loss rate 66.7% vs 54%, −₹113 vs +₹334 a trade;
  - entries around the US open: 70% lost;
  - first-hour entries: 82% lost (small sample).
- **How the losses happened (Crude CALL):**
  - stopped without ever reaching 1R: 38%;
  - reached 1R, then reversed: 22%;
  - wrong way, held to the exit: 18%;
  - stopped within 15 minutes: 14%.
- **PUT losses were led by false breakouts:** 26% of Crude PUT losers and 26% of NG PUT losers.
- **High-volatility entries lost most in all four groups** (Pro audit), by ₹84–₹134 more a call.
- **Not the cause in this data:**
  - late entries and sideways markets (no worse, often better);
  - poor delta selection (always ATM);
  - gamma swings (exits follow the futures price).

  Liquidity could not be tested, because no MCX option book history exists.

## 3. The test (pre-registered gate, CALL and PUT separately)

Every strategy × timeframe × side × variant was tested:
- 8 strategies: EMA momentum, trend pullback, breakout, breakout retest, VWAP reversion, Supertrend flip,
  US-open range, exhaustion reversal;
- 6 timeframes: 5m, 10m, 15m, 30m, 1h and 4h;
- 2 variants: as designed, and with a regime filter.

That makes 192 versions per market.

To pass, a version had to clear every one of these:
- **2017–20 (chosen on):** 30+ trades and money made; the exit setting with the most money was chosen.
- **2021–22 (validation):** 15+ trades, money made, PF ≥ 1.1.
- **2023–26 (out of sample):** 30+ trades, positive expectancy, PF ≥ 1.2.
- **Drawdown:** 2023–26 net at least as large as its max drawdown.
- **One year:** still positive without its best 2023–26 year.
- **Regimes:** trend and sideways subsets with 10+ trades each have PF ≥ 0.9.
- **Rolling walk-forward 2020–26** (choose on the three years before, test the next): 20+ trades, money made,
  PF ≥ 1.1.
- **Stress:** money made on 2023–26 under each of:
  - poor liquidity (2× spread, 1 tick slippage);
  - high volatility (1.5× spread, 2 ticks);
  - 3× spread;
  - entry 5 minutes late;
  - exit 5 minutes late.
- **Bootstrap:** the 5th percentile of the 2023–26 mean trade is above zero.
- **Random timing:** the same calls at random 2023–26 candle closes, 200 runs; p ≤ 0.05 and Bonferroni ≤ 0.10.

## 4. Results

### Crude Oil — 1 of 192 passed

Where the versions stopped:

| Gate | Versions stopped |
|---|---:|
| Training | 158 |
| Validation | 29 |
| Out of sample | 4 |
| Passed | 1 |

**Passed: EMA momentum 4h, CALL only, stop 1 ATR, target 1.5R** (now the only live strategy):

| Period | Calls | Won | PF | ₹ a call | Net | Max DD |
|---|---:|---:|---:|---:|---:|---:|
| 2017–20 (chosen) | 85 | 45.9% | 1.09 | +70 | +5,940 | 13,246 |
| 2021–22 (validation) | 48 | 50% | 1.47 | +590 | +28,301 | 12,239 |
| 2023–26 (out of sample) | 53 | 50.9% | 1.91 | +1,275 | +67,572 | 17,712 |
| Walk-forward 2020–26 | 122 | — | 1.68 | — | +1,00,235 | — |

- **2023–26 detail:**
  - average win +₹5,259, average loss −₹2,862;
  - 5 losses in a row at worst;
  - costs ₹15,665 of ₹83,240 gross.
- **By year:**
  - 2017: −3,199
  - 2018: +4,778
  - 2019: −1
  - 2020: +4,362
  - 2021: +140
  - 2022: +28,161
  - 2023: −8,929
  - 2024: +12,392
  - 2025: +5,270 (2 calls)
  - 2026: +58,839
- **By market type:** trend PF 1.63 (20 calls), sideways PF 2.15 (33 calls).
- **Stress (2023–26 net):**
  - poor liquidity: +55,686
  - high volatility: +60,042
  - 3× spread: +45,921
  - entry 5 minutes late: +69,324
  - exit 5 minutes late: +64,387
- **Statistics:** bootstrap low +₹11; random-timing p = 0.005.
- **Weak spots:**
  - a thin edge on 2017–20 (₹70 a call);
  - most later profit came in 2022 and 2026;
  - the bootstrap bound is only just above zero.

  It stays a paper call until live results back it.

**The previous live setting**, re-judged per side, failed. Reproduction checks:
- 2017–21: 167 calls, PF 1.36, ₹55,123. That is one call fewer than first recorded, because of the shock skip
  added later.
- 2022–26: 152 calls, PF 1.38, ₹96,776, identical to the record.
- An independent re-simulation matched all 319 trades exactly.

### Natural Gas — 0 of 192 passed

| Gate | Versions stopped |
|---|---:|
| Training | 184 |
| Validation | 6 |
| Out of sample | 2 |
| Passed | 0 |

Ai Happy shows NO TRADE for Natural Gas.

### CALL vs PUT

**Crude:**
- CALL: 2 of 48 versions made money on 2017–20, 1 passed everything. The chosen settings together made +₹24,040
  over 175 calls in 2023–26.
- PUT: 15 of 48 made money on 2017–20, 1 passed validation, 0 passed everything. The chosen settings together lost
  −₹5,05,903 over 2,935 calls in 2023–26.

**NG:**
- CALL: 1 of 48 made money on 2017–20, 0 passed.
- PUT: 3 of 48 made money on 2017–20, 0 passed.

### By timeframe (as designed: versions that made money on 2017–20 / past validation)

| Timeframe | Crude | NG |
|---|---|---|
| 5m | 0 of 16 | 0 of 16 |
| 10m | 1 of 16 | 0 of 16 |
| 15m | 4 of 16, 1 past validation (exhaustion reversal CALL; failed 2023–26, PF 0.62) | 0 of 16 |
| 30m | 2 of 16 | 1 of 16 |
| 1h | 6 of 16, 1 past validation (Supertrend PUT; failed 2023–26, PF 0.71) | 2 of 16, 1 past validation (breakout PUT; failed 2023–26, PF 0.78) |
| 4h | 4 of 16, 1 passed (EMA momentum CALL) | 1 of 16 |

The regime-filter variant produced no pass in either market.

### Checks of the backtest itself

- **Look-ahead:** 480 strategy calls and 720 indicator values were recomputed with later candles cut off. There
  were 0 differences.
- **Data quality by year:**
  - incomplete sessions take no trades (one, in 2025);
  - missing candles in complete sessions: 5–657 a year, mostly in 2017;
  - no duplicate candles.
- **Survivorship:** not applicable (one continuous front-month series).
- **Rolls:** a single 5-minute move is capped at 4% in the volatility estimate.

## 5. Repairs

- `frontend/src/utils/strategy/validated.ts`: the live strategy is now the one that passed. It carries the
  three-period evidence, the period labels, `sides: ["CE"]` and its weak spots.
- `frontend/src/utils/strategy/live.ts`:
  - CALL and PUT are approved separately (a setup on an unapproved side is NO TRADE, with the reason);
  - premium levels come from Black-76 (`optionLevels.ts`): strike, live IV, sessions left and basis. The base case
    is the level reached halfway to the exit; the range is IV ±15%, reached now to reached at the exit;
  - the reward rule now follows the tested win rate: w × RR − (1 − w) ≥ 0.1, and never under 1;
  - live-record suspension: no calls when the live paper record of a setting is suspended;
  - the entry snapshot (indicators, IV and Greeks) is recorded with the call.
- `frontend/src/utils/strategy/liveMonitor.ts` (new), live paper validation, used by both server and app:
  - under 20 closed calls: proving;
  - 20+ calls with PF < 0.8, or a drawdown over 1.5× the tested worst: suspended;
  - 30+ calls in profit: holding up.
- `frontend/src/utils/strategy/costs.ts`: a configurable cost model (`CostModel`, `DEFAULT_COSTS`,
  `sanitizeCosts`); `store/costStore.ts` and `components/happy/CostSettings.tsx` let the trader edit it for the
  plan money.
- `src/happyRecord.ts` (new) and `src/happyCron.ts`:
  - a pending record is saved first;
  - each signal gets a deterministic id (`happy-<symbol>-<signal close>`);
  - the write is read back before the call counts as confirmed;
  - unconfirmed writes are retried within the session;
  - a write-then-read-back claim guards against overlapping runs;
  - the push is sent once, only after a confirmed write.
- **Strategy Autopsy** (`utils/audit/autopsy.ts`, `components/happy/StrategyAutopsy.tsx`):
  - every closed call with its entry conditions, IV and Greeks, how it ended, the conditions present and a
    comparison with the test;
  - a 7-day report of the most damaging conditions;
  - it never changes a setting.
- **Performance dashboard:**
  - CALL and PUT win rates;
  - gross P&L, estimated costs and net, kept apart;
  - results by strategy/setting and by timeframe;
  - live results labelled apart from the backtest.
- **Quant re-audit tab** (`components/happy/QuantReport.tsx`, data in `utils/audit/quantFacts.ts`, generated from
  the run).
- **Regime:** false-breakout detection, shown as a warning and never used as a gate (not yet tested as one).
- **News:** a disclosure of which events have a known time:
  - EIA crude and EIA natural gas storage: scheduled;
  - US data: from the calendar feed;
  - OPEC, weather, geopolitics and supply: DATA UNAVAILABLE.
- **Feed links:** only http(s) links are made clickable.

## 6. Transaction costs (checked 22 Dec 2026)

- Brokerage ₹20 per executed order (Upstox).
- Exchange fee 0.05% of premium turnover, as Upstox lists it. MCX's own rate is 0.0418% since 1 Oct 2024.
- CTT 0.05% on the sell side; stamp duty 0.003% on the buy side.
- SEBI fee ₹10 a crore; GST 18% on brokerage, exchange and SEBI fees.
- Half the bid-ask spread on each side: 0.4% Crude, 0.8% NG, at least one tick.
- Lots: Crude 100, NG 1,250. Ticks: ₹0.10 and ₹0.05.
- Slippage is tested as a stress case; it is 0 in the base case.

The app's model and the backtest's charge identical rupees (`test/worker/costsParity.test.ts`).

## 7. Security review

- No keys or tokens in frontend code (only secret names in help text).
- Writes and private reads (trade logs, ledger, portfolio, push topic, trade-card log) require the owner key,
  compared in constant time.
- Upstox-spending routes are rate-limited per IP.
- No third-party trackers; no token values logged.
- **Caveat:** when `APP_ACCESS_KEY` is not set, every route is open. This is by design and was not changed; keep
  the key set.
- KV has no transactions, so a very small race window remains for overlapping cron runs. A Durable Object would
  close it.

## 8. Tests

- Frontend: 89 files, 936 tests passed, 0 failed.
- Worker: 24 files, 113 tests passed, 0 failed.

New and updated tests cover:
- the Black-76 levels and their ranges;
- side approval;
- the reward rule;
- the live monitor's thresholds and suspension;
- the trade-plan costs;
- the app-vs-backtest cost parity;
- failed writes retried, overlapping runs and failed pushes in `happyCron`.

Two existing test setups were changed deliberately:
- the live-engine setup's target went from 2R to 3R, because the reward rule rejects 2R on a tight stop;
- the server test uses walk seed 11, because the new CALL-only strategy fires there.

Type checks (app, worker, audit scripts) and the production build pass. Phone-width screenshots with test data
show every existing section intact.

## 9. Limitations

- Option prices in every backtest are modelled; no MCX option history exists.
- 2023–26 had been seen by earlier audits. It is out-of-sample for this procedure's choice, but not pristine.
  Live paper trading is the only untouched test.
- The approved strategy's edge is thin and uneven across years.
- Live fills are the LTP: there is no bid/ask, so live spread and slippage are DATA UNAVAILABLE.
- The 1.6× option-price limit and the data-quality limits could not be backtested. They only remove calls.
- The shared option-chain staleness remains for the other pages.
- No new filter (for example, skipping calls against the higher trend) is used until it passes the full audit.
