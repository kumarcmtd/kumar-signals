# Ai Happy Pro — audit, changes and test report (22 Dec 2026)

Zero-disturbance upgrade: audit first, backup, verify on history, add independent
modules, test. Nothing existing was removed or renamed.

## 1. Read-only audit

Inspected: `pages/AiHappy.tsx`, `components/happy/*`, `hooks/happy/*`,
`utils/strategy/*`, `utils/happy/*`, `utils/audit/*`, `api/hooks.ts`, `types`,
`utils/tradeLogCore.ts`, `store/myPlanStore.ts`, `utils/twentyV3/riskPlan.ts`,
`utils/newsScoring.ts`, `src/happyCron.ts`, `src/optionsAnalytics.ts`,
`src/optionChain.ts`, `src/greeks.ts`, `src/upstox.ts`, `src/signals.ts`,
`src/tradeLogStore.ts`, `src/ledger.ts`, `scripts/audit/*`.

Existing bug found — **the shared option chain is priced at the previous close.**
`src/optionsAnalytics.ts` takes `spot` from the last *daily* candle
(`getHistoricalCandles`, cached per day; the daily endpoint ends at the previous
session). IV, Greeks and the "ATM" strike for every page are worked out at that
price; the chain's live `underlying_spot_price` is only a fallback. After a 1–2%
move the ATM strike is one or two strikes off and IV/delta drift.
Not changed here (other pages depend on that API). Ai Happy now re-reads the chain
at the live price (`utils/strategy/liveChain.ts`). Suggested fix, with its own
regression check across pages: use the live underlying for `refSpot`.

## 2. Backup

`backup/ai-happy-v3/` (14 files + restore README), taken at commit `4b2dda6`
(the last state before the upgrade).

## 3. Strategy verification (scripts/audit/pro.ts, workflow run 51117240595)

2017–2026 Dukascopy 5-minute data (450,894 Crude / 444,189 NG candles), modelled
option prices, spread both ways and every MCX charge. Win = money after costs.

### Why the old calls lost — every old engine pooled (coin flip left out)

| Group | Calls | Win % | Before costs ₹/call | Costs ₹/call | After ₹/call | PF | Right at close % | Ended at stop % | Stopped, then went our way % |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| A NG CALL | 37,320 | 29.5 | −10 | 422 | −432 | 0.57 | 48.9 | 51.1 | 57.9 |
| B NG PUT | 40,638 | 29.7 | −23 | 402 | −424 | 0.56 | 52.3 | 49.5 | 57.2 |
| C Crude CALL | 34,592 | 30.3 | −33 | 249 | −282 | 0.69 | 51.2 | 51.0 | 58.3 |
| D Crude PUT | 37,962 | 30.1 | +9 | 245 | −236 | 0.75 | 48.4 | 49.8 | 56.1 |

Causes, by the numbers:
- **No direction edge.** Right at the day's close 48–52% of the time (a coin flip). Before costs the average call was about break-even.
- **Costs.** ₹245–₹422 a call in spread and charges turns break-even into a steady loss.
- **Stops inside normal noise.** About half the calls ended at the stop, and 56–58% of those then moved 1 ATR the called way the same day. 12–17% were stopped within 15 minutes.
- **High volatility (top IV rank) hurt everywhere.** It cost ₹84–₹134 more a call in A–D.
- **Repeat entries after a stop** (same side again within an hour of a stop):
  - worse for NG CALLs: −₹516 vs −₹414;
  - small elsewhere: NG PUT ₹48 worse, Crude PUT ₹28 worse, Crude CALL ₹31 better.
- **Late entries were not the cause.** They did better than the rest in all four groups.
- **Sideways markets were not consistently worse.**
  - Better in A and C.
  - At most ₹38 worse in B and D.
- **Entry hour.**
  - 09:00 IST had the lowest win rate in all four groups (24–26%).
  - The costliest hour was 09:00 for A and D, 10:00 for C and 13:00 for B.
  - Evening entries were least bad, but still negative.
- **CALL vs PUT.**
  - Crude CALLs lost ₹46 a call more than PUTs.
  - On NG the two sides are about equal.

### Strategy arena

Settings were chosen on 2017–20. To pass, a strategy needed net > 0 and PF ≥ 1.1 in both later periods (2021–22 and 2023–26), and had to survive double the spread.

**None passed.**
- **Crude:** the momentum family made +₹93,827 (PF 1.6) in 2023–26, but only PF 1.04 in 2021–22, so it failed validation.
- **NG:** all five strategies lost money out of sample.

### Safety add-ons on the validated Crude strategy (EMA momentum 4h, stop 2 ATR, 3R)

| Add-on | 2017–21 | 2022–26 | Decision |
|---|---|---|---|
| As validated | 168 calls · ₹53,884 · PF 1.35 | 152 · 45.4% · ₹96,777 · PF 1.38 · DD ₹59,496 | live |
| Skip 1h sideways | 73 · ₹65,904 · PF 1.99 | 70 · 42.9% · ₹45,429 · PF 1.39 · DD ₹23,128 | **not used** — 2022–26 profit halved |
| T2 (2R) lifts stop to +1R | identical | identical | **adopted** — no worse in either |
| Skip after a volatility shock | 167 · ₹55,124 · PF 1.36 | identical | **adopted** — no worse in either |

On NG the same strategy loses in both periods (PF 0.85 / 0.66) — NG stays at
"No strategy is currently qualified for live trading".

## 4. What was built (all on Ai Happy; new panels collapsed by default)

New modules:
- `utils/strategy/black76.ts`: Black-76, IV, Greeks, trading-session time and the option-implied (put-call parity) price.
- `utils/strategy/liveChain.ts`: re-reads the chain at the live price, picks the real ATM strike and flags a stale chain price.
- `utils/strategy/guards.ts`: candle health checks (missing, impossible, duplicate and missing candles, stale feed), the option's IV against the IV the backtest priced it at, and a volatility-shock check.
- `utils/strategy/costs.ts`: spread and MCX charges, matching the backtest model, and reward after costs.
- `utils/happy/mtf.ts`: reads 5m, 10m, 15m, 30m, 1h and 4h: trend, RSI, ADX, ATR %, support/resistance, regime, agreement and conflict warnings.
- `utils/happy/optionsIntel.ts`: ATM ±2 strikes, liquidity, decay and vega in ₹ a lot, the OI picture, and DATA UNAVAILABLE for change in OI, bid-ask spread and IV percentile.
- `utils/happy/tradePlan.ts`: the full trade plan, sized with the existing `useMyPlan` / `lotsFor`.
- `utils/happy/newsPro.ts`: news categories, freshness and lean, plus upcoming events.
- `utils/audit/signals.ts`: the read-only signal audit, with CALL and PUT scored separately.
- `utils/audit/perfPro.ts`: profit factor, equity curve, drawdown, and results by hour, day, week and month.
- `utils/audit/proFacts.ts`: the audit facts, generated from the run output.
- Components: `MarketStructure`, `OptionsPanel`, `RiskPlanBox`, `DataHealth`, `SignalAudit`, `PerformancePro`, `StrategyLab`, `NewsEvents`, `Fold`. "My money rules" reuses Ai20-20's `MyPlanPanel`.

Modified (additive):
- **`live.ts`:** new NO TRADE checks:
  - data quality;
  - option price vs tested (blocks above 1.6×);
  - reward after costs (minimum 1 : 1.5);
  - shock, and regime only where a config enables it.
  
  It also adds optional fields on the signal: T1/T2/T3, reward, premium check, 1h regime and data time.
- **`record.ts`:** `atmLegs(o, live?)` picks the live ATM strike. Called without the new argument, it behaves exactly as before.
- **`happyEntry`:** records the signal metadata and the targets [T1, T2, T3] (T2 lock).
- **`validated.ts`:** `lockR: 2` and `skipShock: true`, with the evidence in comments.
- **`tradeLogCore.ts`:** optional `signal` field on entries.
- **`happyCron.ts`:** passes the live price to `atmLegs`.
- **`useValidatedMarket.ts`:** same live-price change.
- **`ValidatedCard.tsx`:** adds the trade-plan box and a "Main reason" line.
- **`HappyPanels.tsx`:** "How Ai Happy decides" text updated to match.
- **`AiHappy.tsx`:** renders the new panels.

API changes: none (no endpoint, secret or environment variable changed). No new dependencies and no extra API calls: the new panels reuse the page's existing React Query caches.

## 5–6. Tests and regression

- Frontend: 88 files / 926 tests pass (was 86 / 907).
  - One existing test setup changed its target from 2R to 3R. The reason: a 2R target on that tight 15-minute stop nets only about 1 : 1.4 after costs, which the new rule rejects. That rejection is now tested on its own.
- Worker: 23 files / 109 tests pass.
- Type checks (app, worker, audit scripts) and production build pass.
- Phone-width screenshots (400 px, made-up data):
  - every existing section is present, in the same order;
  - the new panels open and close.
- Not tested here:
  - live production data (this session cannot reach the production worker);
  - a real SIGNAL card with the trade plan (covered by unit tests only).

## 7. Known limitations

- Backtest option prices are modelled; no MCX option history exists.
- The 1.6× premium gate and the data-quality thresholds could not be backtested or checked on the live feed. They can only remove calls, and the reason is always shown.
- The feed has no change in OI, bid/ask or IV history, so those fields show DATA UNAVAILABLE.
- Natural Gas has no qualified strategy.
- Crude's edge is uneven across years (2021–22 was weak). It stays a PAPER call.
- The shared option-chain staleness (section 1) remains for the other pages.
