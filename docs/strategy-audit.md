# AI strategy audit and rebuild — Crude Oil & Natural Gas options

Audited 21 Dec 2026. Every number below comes from the "Strategy audit"
GitHub workflow (`.github/workflows/strategy-audit.yml`, code in
`scripts/audit/`) on 2 Jan 2017 – 18 Dec 2026 history. Re-run it from the
Actions tab to check them. **These are backtests with modelled option
prices, not live results, and not a promise of future profit.**

## How it was tested

- **Data:** 5-minute candles, Dukascopy CFDs on the front NYMEX contract (Crude
  `lightcmdusd`, NG `gascmdusd`), cut to MCX hours (9:00 AM IST to 11:30 / 11:55 PM)
  and turned into rupees at each year's average USDINR.
  - 4,50,715 Crude candles and 4,44,010 NG candles, 2,572 sessions.
  - Sessions with under 70% of their candles, or mostly flat candles, take no
    new trades: 1 for Crude, 8 for NG.
- **No look-ahead:** a signal exists only once its candle has CLOSED. Higher
  timeframes are read only from candles that had closed by then. Entry is at
  the NEXT 5-minute candle's open.
  - The live pages read the still-forming candle, which a replay cannot
    reproduce, so the replays are, if anything, kinder than live.
- **Option prices are MODELLED.** No MCX option history exists to test on.
  - Black-76 on the at-the-money strike.
  - Volatility = the last ~5 sessions' realized × 1.15.
  - Approximate monthly expiry (Crude ~16th, NG ~24th).
  - Time value runs out over trading hours. Spreading decay over 24 hours made
    intraday option buying look profitable even on random prices, which the
    harness's own random-price check caught; that kinder model is still
    reported as a sensitivity check.
- **Costs on every trade:**
  - bid-ask spread paid both ways (Crude 0.4%, NG 0.8% of premium each side, at least one tick);
  - brokerage ₹20 an order;
  - exchange fee 0.05% of turnover;
  - CTT 0.05% of the sell;
  - stamp duty, SEBI fee, and GST.
  - Stress test: twice the spread.
- **Trading rules in the test:**
  - one lot, one trade at a time per strategy;
  - no new trade in the last hour, on expiry day, or from 30 min before to
    15 min after an EIA report;
  - every trade closed 15 min before the bell, with no overnight holds.
  - Conservative fills: if a candle touches the stop and a target, the stop
    counts; a candle that opens through the stop fills at that open.
- **A win = money made after costs.** Day-end and at-cost exits count with
  what they made; nothing is dropped.
- **Validation:**
  - in-sample (IS) 2017–2021, used to choose;
  - out-of-sample (OOS) 2022–2026, never used to choose;
  - a yearly walk-forward (choose on the two years before, test on the next);
  - a coin-flip baseline: random CE/PE with the same exits.
- **Harness check:** on four seeded random-walk price series, every engine and
  all 432 candidate versions lost after costs and none qualified. The harness
  does not manufacture edge.

---

## A. Existing strategies audited

| Engine | Where it is used | What it does |
|---|---|---|
| Timeframe engine (`analyzeTimeframe`) | AI-Test V2, Ai-Today, AI-Shoot, AI Elite → Best Call | Hand-weighted score: trend 25%, momentum 20%, price action 20%, volume 15%, S/R 10%, volatility 10%. Bands 90+ STRONG BUY … <25 STRONG SELL; every non-WAIT reading becomes a call. Premium ladder from delta 0.5; stop up to 65% below entry. |
| AI-Shoot hit score | AI-Shoot | Hand-set points must reach 90+, on top of the timeframe engine. |
| Ai20-20 (`analyzeImmediate`) | Ai20-20 | Fast 5-min score plus the live option premium's last-minute momentum. |
| Best Call | Best Call | Picks the highest "probability" among Elite, Gate and Kimi. Kimi's are hard-coded playbook numbers. |
| Trade Card (`tradeVerdict` + `buyDecisionEngine`) | Ai-Trust, all Trade Cards, Ai Happy v2 | Six checks on closed candles: trend 15m/1h/4h, 5-min pulse, candle strength + volume, news, zone + room, OI. |
| Proven-setup tier | Trade Card server tracker | Six 30-min strategies × 3 targets, "proven" on the same 90 days they are then quoted on. |
| Ai Lite | Ai Lite | Three rules on closed 15-min candles, ₹ ladder, day rules. |
| Ai Happy v2 | Ai Happy | Votes of every page weighted by their records; BUY only on the Trade Card's TRADE. |

## B. Why they performed poorly

1. **No edge before costs.** Replayed over 10 years, every engine makes about
   ₹0 per call before costs: from −₹215 to +₹12 a call, the same as a coin
   flip. They then lose exactly what costs take:
   - ₹210–300 per Crude call;
   - ₹330–560 per NG call.
2. **Far too many calls.** Each call pays those costs:
   - the 5-min timeframe engine signals 25–30 times a session;
   - Ai20-20 signals about 135 times.
3. **Option P&L assumed linear.** Delta 0.5, no time decay, no IV. Stops of up
   to 65% of the premium, targets set from futures moves.
4. **Repainting.** The timeframe engine, AI-Shoot and Ai20-20 read the candle
   still forming. A call opened mid-candle stays logged even if the candle
   closes the other way.
5. **Invented confidence:**
   - "hit probability" and "hit score" were never calibrated on outcomes;
   - Kimi's 73–76% win rates are hard-coded;
   - Best Call compares numbers that are not comparable.
6. **Fake agreement.** The engines are built from the same indicators (EMA
   stack, RSI, MACD, VWAP). Their "agreement" looks like confirmation but is
   not independent evidence.
7. **No regime filter.** Calls in sideways chop pay premium decay.
8. **A flattering success metric.** Page reports count only T2/T3 against the
   stop and leave out day-end exits, which are often losses.
9. **Results were forgotten.** Logs keep the last 200 calls a page (150 for
   the Trade Card). The browser recorded only while a page was open.
10. **Ai Happy v1/v2 were built on the above.** v1 bought against the chart
    and copied a 38% stop; v2 followed unvalidated pages. Its first three live
    calls all hit their stop.

## C. Rejected strategies and why

**Every existing engine is rejected on both markets.** Each loses after costs
in-sample, out-of-sample, at twice the spread, and under the kinder option
model. None beats the coin flip in a meaningful way. The Trade Card lost in
every one of the 10 years on NG.

Of the 432 new versions per market, these were rejected:

| Reason | Examples |
|---|---|
| Lost before costs (no edge) | Trend pullback, breakout-retest, EMA momentum and US-open breakouts on 5–15 min candles |
| Edge smaller than costs | NG Breakout 1h, NG Supertrend 30m and 1h (positive before costs, negative after) |
| Won in-sample, lost out-of-sample | Trend pullback 4h (IS PF 1.31 → OOS 0.95), Supertrend 1h (1.31 → 0.89), Breakout 4h (1.20 → 0.38) |
| Too few calls to judge | NG Supertrend 4h: 36 IS + 20 OOS calls. It looked good, but that is too small to tell from luck |
| Too rare to matter | VWAP reversion fired only 70–105 times in 10 years on 5-minute candles (a handful on slower ones), and lost |

## D. New strategies created

All eight live in `frontend/src/utils/strategy/strategies.ts`, one function
each, read only from finished candles:

| Strategy | Regime it is for |
|---|---|
| Trend pullback (ADX 22+, EMAs stacked, dip to EMA20 that turns) | Strong bull / bear trend |
| Breakout (20-candle close, strong body, volume 1.3×, ADX 18+) | Breakout |
| Breakout retest | Breakout |
| VWAP reversion (ADX < 18, calm volatility, 1.5 ATR stretch, RSI extreme) | Sideways / low volatility |
| Supertrend flip | Trend change |
| EMA momentum (EMA20 over EMA50, RSI crossing 55/45) | Trend |
| US-open range breakout (first 30 min after NYMEX opens) | Breakout / high volatility |
| Exhaustion reversal (3 ATR stretch or RSI 75/25, engulfing) | Reversal |

- Each ran on 5, 10, 15, 30, 60 and 240-minute candles.
- Each checks the trend of one higher timeframe:
  - 5m → 30m; 10m and 15m → 1h; 30m and 1h → 4h; 4h → daily.
- Nine exit settings were tested: stop at most 1 / 1.5 / 2 ATR × target
  1.5 / 2 / 3 R. The stop moves to cost at 1R; there is a time stop on 5–15
  min frames.
- That is 432 versions per market, with no fine-tuning.

## E. Historical backtest — the existing engines

One lot a call, after all costs, 2017–2026. "TF engine" is the timeframe
engine at that timeframe.

| Engine | Crude calls | Crude win % | Crude net ₹ | Crude PF | NG calls | NG win % | NG net ₹ | NG PF |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| TF engine 5m | 15,349 | 30.1 | −36,54,782 | 0.65 | 18,949 | 28.8 | −70,34,842 | 0.48 |
| TF engine 15m | 8,040 | 31.8 | −18,04,546 | 0.77 | 9,487 | 30.8 | −37,77,675 | 0.60 |
| TF engine 1h | 3,358 | 36.4 | −7,14,208 | 0.86 | 3,532 | 33.7 | −14,58,310 | 0.73 |
| TF engine 4h | 1,666 | 41.0 | −3,85,933 | 0.88 | 1,719 | 39.1 | −9,88,038 | 0.70 |
| Trade Card | 746 | 29.0 | −2,62,567 | 0.56 | 736 | 30.2 | −2,77,063 | 0.52 |
| Proven-setup tier | 1,606 | 38.2 | −5,71,352 | 0.68 | 1,754 | 38.1 | −6,98,859 | 0.57 |
| Ai Lite | 6,293 | 32.4 | −15,35,927 | 0.63 | 5,680 | 31.7 | −23,69,637 | 0.45 |
| Ai20-20 (no premium check) | 20,126 | 25.7 | −59,53,613 | 0.69 | 17,901 | 25.8 | −98,61,959 | 0.52 |
| **Coin flip (baseline)** | 7,739 | 29.5 | −17,35,618 | 0.75 | 7,552 | 27.3 | −31,94,110 | 0.53 |

The 10m and 30m rows, and per-year, CE/PE and market-state breakdowns, are in
the workflow's run summary. Losses hold on both sides:

- the CE side lost on every engine and both markets;
- so did the PE side;
- they lost in calm, normal and wild volatility, and in trending, mixed and sideways markets.

## F. Out-of-sample validation

**Natural Gas**
- 0 of 432 versions passed even the in-sample gate.
- Only 2 of 342 made money out of sample, which is chance level.
- Walk-forward selection lost ₹3,15,121 (PF 0.62).

**Crude Oil**
- 21 of 432 passed in-sample.
- 8 of those 21 (38%) made money out of sample, against 5% of all versions.
  So choosing on in-sample did carry some information on Crude.
- Walk-forward top-3 selection still lost ₹2,08,346 (PF 0.73): picking last
  year's winners does not work.
- **3 versions passed all six gates**, all the same signal (EMA momentum on
  4-hour candles) with different exits. The six gates:
  1. in-sample: 40+ calls, money made, PF 1.15+;
  2. out-of-sample: 30+ calls, money made, PF 1.1+;
  3. still makes money at twice the spread;
  4. 60%+ of years make money;
  5. 5 of the 9 exit settings make money out of sample;
  6. drawdown no bigger than the profit.

## G. Strategy-wise statistics — the one that passed

**Crude · EMA momentum on 4-hour candles.** EMA20 above EMA50, close above
EMA20, RSI crosses 55 (mirror for PE), daily trend not against. Stop at most
2 ATR, target 3R, stop to cost at 1R.

| | Calls | Win % | Net ₹ | ₹/call | PF | Max DD | Loss streak |
|---|---:|---:|---:|---:|---:|---:|---:|
| In-sample 2017–21 | 168 | 47.0 | +53,884 | +321 | 1.35 | 25,776 | 6 |
| Out-of-sample 2022–26 | 152 | 45.4 | +96,777 | +637 | 1.38 | 59,496 | 6 |
| OOS at 2× spread | 152 | 42.8 | +68,485 | +451 | 1.25 | 63,032 | 9 |
| OOS, kinder option model | 152 | 48.0 | +1,47,723 | +972 | 1.63 | 52,303 | 6 |

**By year (net ₹):**

| Year | Net ₹ |
|---|---:|
| 2017 | −153 |
| 2018 | −12,977 |
| 2019 | −2,007 |
| 2020 | +52,863 |
| 2021 | +16,158 |
| 2022 | +2,950 |
| 2023 | +8,090 |
| 2024 | +8,756 |
| 2025 | −2,066 |
| 2026 | +79,047 |

- **By side, all years:**
  - CE 184 calls, +₹79,173 (PF 1.41);
  - PE 136 calls, +₹71,488 (PF 1.33).
  - Out of sample: CE PF 1.83, but PE only 1.07.
- **By market state, all years (PF):**
  - volatility: calm 1.82, normal 1.11, wild 1.25;
  - trend: trending 2.33, sideways 1.33, mixed 1.02.
- **How trades ended:** 97% at the day's close, 3% at the stop, none at the
  target. In practice it is "enter on the 4-hour signal, hold to the close",
  with a wide safety stop.

## H. Recommended for paper trading

- **Crude Oil: EMA momentum, 4-hour candles — PAPER TRADE ONLY.**
  - Ai Happy now makes only this call, marked PAPER, recorded by the server
    with the app closed too.
  - About 2–3 calls a month, in the 15 minutes after 1:00 PM, 5:00 PM or
    9:00 PM IST.
  - It should earn real money only after a live paper record of 30+ calls
    that holds up after costs.
- **Natural Gas: none. No strategy is currently qualified for live trading.**
  Ai Happy shows NO TRADE – CONDITIONS NOT FAVOURABLE there.

## I. Remaining issues and risks

- Option prices in every test were modelled, not real MCX quotes. Real
  spreads, IV moves (e.g. a crush after the EIA report) and fills can be worse.
- The history is a CFD on the front NYMEX contract, not MCX futures. MCX
  tracks it closely; rolls, rupee moves and MCX-only gaps are not modelled
  exactly.
- **The Crude strategy's profit is concentrated.** 2020 and 2026 made most of
  it; the other eight years together were only slightly positive (about +₹74
  a call). A flat year is likely; a losing year is possible.
- Exchange holidays and the EIA's holiday shifts are not modelled in the test
  (the live calendar does handle them).
- Live data has 20 days of 5-minute and 90 days of 30-minute candles. The
  slow averages are close to, but not identical with, the 10-year test's.
- The page reports' win rates still count the old way (T2/T3 against stop).
  The performance audit on Ai Happy counts every closed call after charges.
- The other pages still show their calls. They are kept because nothing was
  to be removed, but the audit shows they have no tested edge. Treat them as
  information, not as trades.

## J. Files modified

**Audit harness (new)**
- `scripts/audit/`:
  - `model.ts`, `sim.ts`, `metrics.ts`;
  - `existing.ts` (old engines' replays), `candidates.ts`, `validate.ts`;
  - `market.ts`, `data.ts`, `synth.ts`, `run.ts`.
- `.github/workflows/strategy-audit.yml`.

**Strategy engine (new, separate modules)**
- `frontend/src/utils/strategy/`:
  - `series.ts`, `context.ts`, `strategies.ts`;
  - `validated.ts` (what passed, with its evidence);
  - `live.ts` (the signal filter → SIGNAL or NO TRADE);
  - `record.ts`.

**Server**
- `src/happyCron.ts` (new): records validated calls with the app closed.
- `src/ledger.ts`, `src/ledgerCron.ts` (new): the permanent, write-once call
  ledger and its one-time backfill.
- Changed:
  - `src/tradeLogStore.ts`, `src/tradeCardTracker.ts`: closed calls → ledger;
  - `src/cron.ts`, `src/routes.ts`: `GET /api/ledger`;
  - `frontend/src/utils/apiGuard.ts`: the ledger needs the app key.

**Ai Happy page**
- New:
  - `pages/AiHappy.tsx` (rewired);
  - `hooks/happy/useValidatedMarket.ts`, `useNewsMood.ts`;
  - `components/happy/ValidatedCard.tsx`, `HappyAudit.tsx`;
  - `utils/audit/performance.ts`, `backtestFacts.ts`;
  - `api/client.ts` and `api/hooks.ts` (ledger).
- Changed: `HappyHero.tsx`, `HappyPanels.tsx`, `happyStyle.ts`, `useHappyAlerts.ts`.
- Removed: Ai Happy v2's `decide.ts`, `votes.ts`, `useHappyMarket.ts`,
  `HappyCard.tsx` and their test. They are backed up in `backup/ai-happy-v2/`,
  and the full version is in git at `d284328`.

**Tests (new)**
- `frontend/src/__tests__/strategyLive.test.ts`, `auditPerformance.test.ts`.
- `test/worker/ledger.test.ts`, `happyCron.test.ts`.
