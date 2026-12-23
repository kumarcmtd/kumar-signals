# Ai Happy: Opportunity Radar 2.0 (23 Dec 2026)

**Built and tested on the development branch only, not deployed.** The radar is a separate market-structure engine. It finds and tracks support bases, breakouts, retests, breakdowns, failed breaks and momentum on MCX futures, and never makes a trade call. Its 10-year audit is blunt:

- It sees almost every major move, but only because it raises about 19 confirmed readings per session.
- Those readings are right **39% of the time — exactly the chance rate (39%)**.
- The "evidence" label (Strong / Moderate / Weak) does not separate better readings from worse ones.
- As option trades, no setup is significant once the search is counted.

The page says this where the readings appear. The radar is a display of market structure, not a predictor.

## 1. Root cause: why the existing page missed these moves

| Question | Answer | Evidence |
|---|---|---|
| Do patterns stay hidden because they are not in `VALIDATED`? | **Yes.** | `liveDecision` only evaluates `(input.configs ?? VALIDATED)` for the market (`strategy/live.ts`). Production has one setting (Crude EMA momentum 4h CALL; withdrawn on the development branch); Natural Gas has none. |
| Does the live engine only evaluate approved strategies? | **Yes.** | The `fire()` loop runs over `configs` only. There is no observation layer: anything not approved is invisible. |
| Are the breakout and retest functions reached live? | **No** (only in the audit harness). | `strategies.ts:65` `breakout`, `:78` `breakoutRetest` are in `STRATEGIES`, but live never calls them unless they are listed in `VALIDATED`. |
| Does a 20-candle channel miss real zones? | **Yes.** | `breakout` uses the Donchian channel of the last 20 candles (`context.ts:56`, `series.ts:134`). There are no tested zones, no test counting and no role flips. The S/R on MarketStructure is the same channel (`utils/happy/mtf.ts:3–4, 62–63`). |
| Are the entry filters late? | **Yes, by design.** | `breakout` needs ADX ≥ 18, body ≥ 50%, volume ≥ 1.3× average and the higher-timeframe trend, all at once. EMA momentum needs EMA20 > EMA50 plus an RSI cross (4h). Signals live 15 min after a 4h close. |
| Do volume / ADX / EMA / option checks suppress observations? | **Yes.** | They are trade gates with nothing behind them. The volume threshold is the same for every hour, although MCX volume differs hugely between the morning and the US session. |
| Does the UI show structure when no strategy qualifies? | **Partly.** | MarketStructure / TrendMap show trends and the 20-candle channel. The Ai Happy card shows only NO TRADE plus its checks. |
| Are the page and the server identical? | **Yes.** | Both call `liveDecision`. A parity test was added in the forensic round. |
| Are data sources and contracts right? | **Yes.** | Nearest MCX future via Upstox (`getNearestFuture`), its own candles (no stitching across rolls), the option chain of that underlying. Lots 100 bbl / 1,250 mmBtu; option ticks ₹0.10 / ₹0.05 (`costs.ts`). |

The XNGUSD / WTI screenshots are global prices and the "NATURALGAS 295 PE" card is a third-party recommendation. None of them is used as data.

## 2. New architecture

```
MCX futures candles (Upstox) ──► Opportunity Radar (utils/radar) ──► RADAR OBSERVATIONS (page box, server KV records)
                              └► Validated strategy (strategy/live.ts) ──► PAPER TRADE APPROVAL (unchanged)
```

**The two outputs never mix.** The radar does not read `VALIDATED` and does not call, push or record trades. The validated engine is untouched by the radar.

| Module | What it does |
|---|---|
| `pivots.ts` | Swing points usable only **after** their 3 right-hand candles have closed (no repaint), plus range tables. |
| `zones.ts` | Pivots clustered within 0.35 ATR. Width is capped at 0.7 ATR (no chaining into wide bands). **Distinct tests** need price to leave by 1 ATR between them. Each zone records its reaction (ATRs moved away after a test), age, last test, status (active / weakened / broken / invalidated) and role flips (broken resistance becomes support and vice versa). At most 4 zones on each side. |
| `series.ts` | ATR 14 / 5 / 20. Volume against the **same time of day** on earlier sessions; missing volume = unavailable, never invented. |
| `momentum.ts` | Displacement, continuation, building, exhaustion, too-extended, all in ATRs. |
| `detectors.ts` | The six detectors, each with watch / confirmed / retest / extended stages:<br>1. support base (touch → rejection or failed breakdown → higher low → close above the minor high);<br>2. resistance pressure → breakout (strong candle or a second close);<br>3. breakout retest;<br>4. support weakening → breakdown;<br>5. breakdown retest;<br>6. failed breakout / breakdown (reversed within 8 candles, plus a fresh confirmation).<br>Also: trigger, invalidation, T1–T3 at the next zones, evidence, and **do-not-chase** (1 ATR past the confirming close, or a 2.5-ATR confirming candle). |
| `opportunityRadar.ts` | Scans 5m, 10m, 15m, 30m, 1h and 4h on **finished** candles only (a forming candle is never used). Adds higher-timeframe agreement (aligned / partially aligned / countertrend / conflicting; not all must agree), ranks, and keeps one item per setup. Stale data (over 12 min) pauses it. |
| `lifecycle.ts` | Stable ids. Append-only WATCH → CONFIRMED → RETEST/CONTINUATION → ACTIVE → TARGET / STOP / INVALIDATED / EXPIRED. Levels are frozen at confirmation; the first detection time is never rewritten. |
| `optionCheck.ts` | Only after an underlying confirmation: ATM CE/PE of the chain's expiry, live LTP, bid/ask spread ≤ 4%, volume/OI, quote ≤ 3 min old, not expiry day, within 0.5 ATR of the trigger, reward after every charge ≥ 1.2:1. Otherwise **"UNDERLYING SETUP CONFIRMED – OPTION EXECUTION NOT VERIFIED"**. Premium levels are labelled Black-76 estimates. |
| `eventAudit.ts`, `recent.ts` | Predeclared major moves, early / late / missed, miss reasons, precision. Used by the 10-year audit and by the page on recent MCX candles. |
| `src/radarCron.ts` | FAST tick (every 5 min). Same code; KV `radar:v1:<SYM>`, written only on change; `GET /api/radar`. No push, no call. |

## 3. Files changed

**New:**
- `frontend/src/utils/radar/` — `pivots`, `zones`, `series`, `momentum`, `detectors`, `opportunityRadar`, `lifecycle`, `optionCheck`, `eventAudit`, `recent`, `radarFacts`.
- `frontend/src/components/happy/` — `RadarBox.tsx`, `RadarCard.tsx`, `radarLook.ts`, `RadarMissed.tsx`.
- `frontend/src/hooks/happy/useRadar.ts`.
- `src/radarCron.ts`.
- `scripts/audit/radarAudit.ts` and `.github/workflows/radar-audit.yml`.
- Tests: `frontend/src/__tests__/radarDetect.test.ts`, `frontend/src/__tests__/radarLifecycle.test.ts`, `test/worker/radarCron.test.ts`.

**Changed (small additions only):**
- `pages/AiHappy.tsx` — the box and the missed panel added under the hero.
- `src/cron.ts` — the radar scan after Ai Happy on FAST.
- `src/routes.ts` — `/api/radar`.
- `api/client.ts`, `api/hooks.ts` — radar fetch.

**Untouched:** `VALIDATED` and the validated engine, every existing panel, trade logs, the ledger, notifications and the other pages.

## 4. The new UI

**⚡ MOMENTUM & BREAKOUT RADAR**, under the hero. Crude Oil and Natural Gas are shown apart, strongest fresh setup first:

- **Colours:** green bullish, red bearish, amber watch, blue retest, purple momentum, grey extended / none.
- **Each setup card:** MCX contract, state, CE/PE bias, futures price, zone (and tests), trigger, entry status, invalidation, T1–T3, timeframe, IST detection time, evidence ticks, higher-timeframe agreement, the do-not-chase flag, the option-layer verdict, the server record (first seen, state path), and the data source and time.
- **Audit bottom line:** "readings right 39% — same as random hours".

**🔎 Missed opportunities & radar audit** (a fold) shows the recent MCX misses with reasons, plus the 10-year study. Phone screenshots at 400 px: no sideways scroll.

## 5–6. Detection audit, Crude Oil and Natural Gas

GitHub run **51411648312** (commit `06e5dab`). Dukascopy NYMEX CFD candles 2017–2026 at a smooth USDINR stand in for MCX history, so this studies the radar's logic, not MCX fills. The same radar code is replayed candle by candle on 15m, 30m, 1h and 4h.

- **Major move** (predeclared): 3 one-hour ATRs within 12 hours from a swing point.
- **Early** = confirmed before half the move.

| | Crude rallies | Crude sell-offs | NG rallies | NG sell-offs |
|---|---:|---:|---:|---:|
| Major moves | 1,489 | 1,347 | 1,349 | 1,421 |
| Early / late / missed | 1,185 / 226 / 78 | 1,005 / 262 / 80 | 1,136 / 149 / 64 | 1,089 / 253 / 79 |
| Recall | 94.8% | 94.1% | 95.3% | 94.4% |
| Median lead (before the move ended) | 5 h | 4 h | 4¼ h | 3 h |

Recall is stable in train (2017–20), validation (2021–22) and test (2023–26): 93–96% in every period.

## 7. Missed-opportunity report

| | Crude | Natural Gas |
|---|---:|---:|
| Already extended when seen (the do-not-chase rule held it back) | 120 | 90 |
| Began between sessions (opening gap) | 21 | 25 |
| Confirmation rule too strict (seen as a watch, never confirmed) | 7 | 10 |
| Data missing during the move | 5 | 9 |
| Confirmation too late | 3 | 6 |
| No zone / fast move without structure | 2 | 3 |

**Biggest misses:**
- Crude:
  - rally 27 Feb 2026, 9.2 ATR (opening gap);
  - sell-off 10 Jun 2021, 6.4 ATR (already extended);
  - sell-off 25 Nov 2021, 5.5 ATR (data missing).
- Natural Gas:
  - rally 24 Oct 2025, 18.7 ATR (data missing; it began on expiry day);
  - rally 25 Oct 2019, 16.4 ATR (already extended);
  - sell-off 23 Dec 2025, 5.9 ATR (opening gap).

The full lists (200 rows each) are in the job logs (`MROW` lines).

## 8. False alerts

A reading counts as right when price goes 1.5 ATR its way before 1 ATR against within 12 hours.

| | Crude | Natural Gas |
|---|---:|---:|
| Confirmed readings (10 years) | 50,104 | 50,334 |
| Right | **39.0%** | **39.1%** |
| **Chance baseline** (every hourly close, both ways) | **39.0%** | **39.0%** |
| By evidence label: Strong / Moderate / Weak | 38.6 / 38.7 / 39.7% | 39.1 / 39.1 / 39.2% |
| Higher timeframes aligned | 39.2% | 39.3% |
| Confirmed readings per session | 19.5 | 19.6 |

Every family and timeframe lands between 35% and 43%. Recall is high because readings are many, not because they are informative. **Six in ten confirmed readings are false alerts, the same as random timing.**

## 9. Execution and option chain

Each confirmed reading was run as an ATM option trade:
- entry 5 min later;
- stop at the invalidation, target T2, stop to cost at 1R;
- MCX expiry rule;
- spread and every charge.

Premiums are modelled (Black-76).

| | Crude | Natural Gas |
|---|---|---|
| Family × timeframe × side cells tried | 36 | 36 |
| Most cells | lose after costs; 15m cells lose most | lose after costs |
| Best cell, adjusted for the search (max-t) | momentum 4h CE, p **0.96** | breakout 4h CE, p **1.0** |
| Profitable in train, validation and test | none | none |

**Live option layer:** it checks the real chain (LTP, bid/ask, spread, OI, volume, quote age, expiry, distance from the trigger, reward after charges). Anything missing gives "OPTION EXECUTION NOT VERIFIED". It never turns a reading into a call.

## 10–11. Tests and build

| Check | Result |
|---|---|
| Frontend tests | **all pass**: 30 new radar tests (detectors, lifecycle, options, event audit) |
| Worker tests | **all pass**, including server/page parity with no duplicates and no push |
| Typechecks (worker, frontend, audit scripts) | 0 errors |
| Lint | 0 errors; no new warnings |
| `vite build` | OK |
| GitHub "Tests" on the branch | Passed |
| Radar audit workflow | Passed (both markets) |

**Covered by tests:**
- repeated support defence, and a support touch without confirmation;
- a failed breakdown that reclaims;
- resistance compression, strong and weak breakouts, a breakout without volume;
- a successful retest, a false breakout;
- strong and weak breakdowns, a breakdown retest, a failed breakdown;
- an extended breakout (do not chase), missing volume, stale data, incomplete candles;
- pivot no-repaint, overlapping zones and the zone-width cap;
- expiry day and rollover (records carry the contract);
- MCX labelling; duplicate prevention;
- frontend/backend parity;
- option quote failure, spread, charges and slippage;
- the missed-event reasons.

## 12. Limitations

- **No MCX history:**
  - The audit uses global CFD candles (rolls and basis unverified) and modelled option premiums.
  - Live MCX results only start once this is deployed.
- **Small mismatches with live:**
  - The 5m and 10m timeframes are live-only (not audited).
  - The page's "recent misses" covers only the available MCX history (about 90 days of 30m candles).
  - MCX holidays (full closures and morning-only closures) are not modelled in the audit.
- **No predictive value shown:**
  - The predeclared radar shows no directional edge over chance.
  - Making it predictive would need new, predeclared rules tested out of sample, plus forward paper evidence. Tuning on these results would be overfitting.
- **One fix after the first run:**
  - Zones were capped at 0.7 ATR wide (a defect, not tuning).
  - The audit was re-run and changed by under 0.2 points.

## 13. Commits

- `35ab4e9` — radar core and audit.
- `260034e` — audit diagnostic.
- `06e5dab` — radar wired in, server scan, panel, tests, zone fix.
- The report and final facts are in the commit that adds this file.
- Production is still `002aabc`. The forensic-audit withdrawal (`b6812ae`) is also on this branch and also not deployed.
