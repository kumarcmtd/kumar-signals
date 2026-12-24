# AI-BEST — Fast Energy Opportunity Intelligence (`/ai-best`)

**Verdict: NOT VALIDATED in either market — the page runs as a PAPER forward test.** The rule as specified lost money after every charge in the 2023–26 backtest (1-minute data, every minute replayed, modelled options). So AI-BEST never says "BUY". A triggered signal is shown as **"PAPER SIGNAL (not validated)"**, with the backtest loss printed on the card.

| 2023–26, live rule (score 75+, every check) | Crude Oil | Natural Gas |
|---|---|---|
| Paper trades | 527 (0.5 a session) | 122 (0.12 a session) |
| In profit | 33.4% | 34.4% |
| Profit factor after costs | **0.57** | **0.61** |
| Net per trade | **−₹302** | **−₹280** |
| ₹2,000 target reached | 13% of trades | 11% of trades |
| Years with a net loss | 4 of 4 | 3 of 4 |
| 2025 (validation) / 2026 (test) PF | 0.63 / 0.36 | 0.40 / 0.83 |
| Net per trade vs matched random timing, 2025–26 | −₹363 vs −₹319 (random better) | −₹330 vs −₹696 (engine better, still a loss) |
| Big moves caught before half their size | 3.1% | 0.5% |
| Predeclared gate lines passed | 0 of 6 | 1 of 6 |

Source: GitHub Actions workflow "AI-BEST backtest", run 51531487016. The rules were frozen at commit `35d5403` before the run, and nothing was tuned afterwards.

---

## A. Ai Happy is unchanged

- No Ai Happy file, engine, signal, store or route was changed.
- AI-BEST imports nothing from Ai Happy's engines or stores. A unit test fails if any AI-BEST engine file imports `happy`, `appStore`, `tradeLog`, `validated` or `costStore`.
- AI-BEST writes only to its own phone store, `ai-best-v1`, and never to the shared trade logs that Ai Happy's audit reads.
- **Page regression:**
  - The deployed build and the new build were run side by side on identical made-up data.
  - All **24 Ai Happy panels are identical**, in text and order.
  - No page errors.
- **All 45 routes with every API failing:** 0 page errors, 0 tripped guards.
- **Bottom bar:** still the same 7 tabs. AI-Best is the first item in the More menu and is added to the live (auto-updating) list next to Ai-Chart.
- **Tests:**
  - Frontend: 102 files / 1,111 tests (+21 new).
  - Worker: 30 / 129 (+3 new).
  - No old test was edited.

## B. What was built

**Engine** — `frontend/src/utils/aiBest/`. One shared implementation that the page and the backtest both run.

- **Fast setups** on finished 1-, 3- and 5-minute candles, both sides:
  - support reversal and resistance rejection (`reversal.ts`);
  - breakout or breakdown from a tight base, and the retest (`breakout.ts`);
  - VWAP reclaim or rejection, and momentum expansion (`momentum.ts`);
  - catalyst impulse continuation (`impulse.ts`).
- **Stages:** WATCH, then TRIGGERED, then EXTENDED. Extended means too late to chase.
- **Context:** the 15m, 30m, 60m and 4h trends add score only; they never block (`frames.ts`).
- **Crude news** (`news.ts`):
  - recycled copies are merged, keeping the first time;
  - each story gets freshness, source tier, confirmed / unverified / unconfirmed wording, and supply, demand or geopolitical tags;
  - a 7-level class, an impact score from 0 to 100, and an expected duration;
  - the MCX move since publication.
- **Natural Gas weather** (`weather.ts`):
  - GFS and ECMWF IFS 14-day gas-weighted degree days, compared with about 24 hours earlier and with the previous snapshot, over the same calendar days;
  - the two models must agree.
- **Scheduled event:** the EIA report is a catalyst with no direction (`session.ts`). There is no new entry in the 5 minutes before it.
- **Option** (`options.ts`):
  - real chain only: ATM, ITM 1 or ITM 2;
  - a real bid and ask are required, with spread ≤ 2% for Crude and ≤ 3% for NG, and volume and open interest ≥ 500;
  - delta comes from the live premium, using Black-76 implied volatility;
  - the pick has delta 0.45–0.75, nearest 0.6;
  - no chain means NO TRADE.
- **₹2,000 target** (`target.ts`):
  - solved exactly after brokerage, exchange fee, SEBI fee, CTT, stamp duty, GST and slippage;
  - net is the default; gross is optional;
  - lots and the lot size come from the exchange instrument list.
  - From there: the futures level needed, T1, the stop premium at the invalidation, the maximum loss, reward : risk, the time needed and the time exit.
- **Score** (`score.ts`):
  - parts: catalyst 25, price action 25, volume and momentum 20, levels and VWAP 15, option liquidity 15;
  - classes: 85+ Strong, 75–84 Good, 65–74 watch only, below 65 no trade;
  - it is a ranking rule, never shown as an accuracy.
- **Mandatory checks** (`decide.ts`):
  - session open, fresh 1-minute data, not in the last 30 minutes, not just before the EIA report, daily risk limits;
  - price trigger met, score 75+, a liquid option;
  - the target needs at most 4 five-minute ATRs, reward : risk at least 1.2 : 1, at least 10 minutes of time, no fresh catalyst against.
- **Risk manager** (`risk.ts`):
  - daily loss limit ₹4,000, 3 trades a day, a 15-minute cool-down after a stop;
  - one open signal per market, so no averaging down.
- **History** (`history.ts`): each TRIGGERED signal is recorded once and replayed on the 1-minute future. A stop and a target in the same candle count as a stop. Outcomes are paper, with modelled premiums.

**Server** — `src/aiBest.ts`. It reads data only; it sends no pushes.

- `GET /api/ai-best/bars`: AI-BEST's own light 1-minute feed.
  - The app's `/api/candles?tf=1` would rebuild 20 days of minutes (about 1.9 MB, plus an Upstox call) on every poll.
  - This feed sends the previous session (cached in KV once a day) plus today, then only the new minutes every 15 s.
- `GET /api/ai-best/weather`: GFS and ECMWF snapshots from Open-Meteo for a 9-city US gas basket.
  - The WARM cron adds one every 3 hours (two Open-Meteo calls, no Upstox).
  - The last 16 are kept.
- `GET /api/ai-best/contracts`: lot sizes for CRUDEOIL, CRUDEOILM, NATURALGAS and NATGASMINI from the Upstox instrument search, cached for a day.

**Page** — `pages/AiBest.tsx`, with its components in `components/aiBest/`.

- AI-Happy | AI-Best switch, and Crude / NG tabs.
- Sections:
  1. the live signal (most visible);
  2. live pulse: future, bid / ask, VWAP, day and previous high / low, ATR, context trends, WTI, Brent, Henry Hub, the session clock and windows;
  3. news or weather intelligence;
  4. fast scanner;
  5. why no trade and data health;
  6. profit calculator and risk settings;
  7. signal history and replay;
  8. backtest audit;
  9. how AI-BEST decides.
- Feature flag: `config/features.ts` (`AI_BEST`).

## C. Backtest method (`scripts/aibest/`, workflow `ai-best-audit.yml`)

- **Data:** Dukascopy 1-minute CFDs on the front NYMEX crude and gas contracts.
  - Cut to MCX hours, with the DST close.
  - Converted to rupees at a USDINR that moves smoothly between yearly averages, so there is no 1 January jump.
  - September 2022 to 24 December 2026 is loaded; trades from 1 January 2023.
- **Replay:** every finished minute, using the page's own code with the scan, levels, catalyst, option pick, plan, score, checks and risk manager.
- **The option chain is modelled:**
  - Black-76 at realized-volatility IV × 1.15;
  - the tested half-spread;
  - the real MCX expiry rule;
  - liquidity assumed.
- **Execution:**
  - entry at the next minute's open;
  - stop at the invalidation and target at the planned futures level, with gaps filled at the open;
  - the time exit, and 15 minutes before the close;
  - every charge.
- **No look-ahead:** a unit test proves that scanning candle *t* of the full series equals scanning a series cut at *t*. An engine test proves that candles after `now` change nothing.
- **Predeclared gate:**
  - validation 2025: 30+ trades, PF ≥ 1.10, net > 0;
  - test 2026: 20+ trades, PF ≥ 1.05, net > 0;
  - 2023–26 day-bootstrap 95% lower bound of net per trade > 0;
  - stress test PF ≥ 1.0 (2× spread, 1 minute later, exit IV −10%);
  - beats matched random timing in 2025–26;
  - at least 3 of 4 years with net > 0.

## D. Results in detail

**Crude Oil**

- **Exits:** stop 247, time exit 203, target 70, close 7. Average hold 22 minutes.
- **By year (net):** 2023 −₹19,859, 2024 −₹48,672, 2025 −₹35,198, 2026 −₹55,653.
- **By setup:** VWAP reclaims and rejections made most of the trades (449 of 527), and every setup lost.
- **Bootstrap lower bound:** −₹395 a trade.
- **Stress:** PF 0.02.

**Natural Gas**

- **Exits:** stop 52, time exit 51, target 14, close 5. Average hold 25 minutes.
- **By year (net):** 2023 +₹3,683, 2024 −₹16,011, 2025 −₹18,091, 2026 −₹3,682.
- **By setup:** momentum expansion was the only positive group, with 14 trades. That is too few to mean anything, and it was not selected afterwards.
- **Bootstrap lower bound:** −₹478 a trade.

**Reproducibility.** The re-run at the next commit (run 51534289204, wording-only engine changes) loaded about 17 more minutes of 24 December.

- Natural Gas was identical.
- Crude gave 526 trades, PF 0.57, −₹299 a trade.
- The cause: the backtest's volatility model annualises with the whole sample's average candles per session, so every modelled IV moved by a hair and one knife-edge 2023 trade flipped.
- No conclusion changes. The facts above are from run 51531487016.

**Descriptive only** (never used to validate): the same checks with a 65+ score floor. Crude made 2,285 trades at PF 0.47; NG made 1,583 trades at PF 0.41. Both also lost. The price-action layer has no edge after costs, with or without the catalyst part.

**Why:**

- The ₹2,000-per-lot target (allowed to need up to 4 five-minute ATRs) was reached within the time exit in only 11–13% of trades.
- Stops hit in 43–47% of trades.
- Average wins (about ₹1,200) were barely larger than average losses (about ₹1,050) at a 33–34% win rate.

## E. What the test could not check (stated on the page)

- **No MCX option quote history.** Premiums are modelled, not real fills.
- **No history of headlines or weather-model runs.** In the backtest the catalyst part sat at its neutral 8 of 25, except after EIA reports. Live signals with a fresh agreeing catalyst can score higher and were not tested.
- **Dukascopy CFDs track NYMEX, not MCX tick for tick.**
- **The stress test is harsh.** Both markets collapse under it.

## F. Live behaviour

- **The engine runs in the browser, on the open tab only.** It uses the shared queries (5-minute candles, 30-minute history, option chain, news), so nothing is polled twice, plus AI-BEST's own 1-minute feed.
- **About 27 ms per refresh,** measured on synthetic data.
- **Signal history is on this phone only.** An open signal resolves when its market's tab is opened.
- **Not in the app:**
  - USDINR quotes (shown as not available);
  - the exchange holiday calendar: a holiday shows as no fresh candles, which means no signal;
  - mini-contract option chains, so no mini option is ever suggested.

## G. What would change the verdict

- A live paper record on this page that shows a positive expectancy after costs over a meaningful number of signals.
- A rule redesigned only on 2023–24 and then checked on 2025–26 and on the live record.

Until then, AI-BEST is a paper forward test and an intelligence dashboard, not trade advice.

## H. Deployment

- **24 Dec 2026:** main went from `f9ac0b6` to `1b63f6f`.
- **Runs:** Deploy Worker 51535141385 (worker version `44cb76fd`), main Tests 51535141393 and branch Tests 51534902386 all succeeded.
- **Not checked live:** the production site cannot be reached from the build session.
- **The first day:**
  - The weather panel shows its first GFS / ECMWF snapshot within about 5 minutes.
  - "Revisions vs ~24 h" appear after a day of snapshots.
