# Rollback point — Ai Happy Pro v1 (before the quant re-audit)

Commit **ad33011** (22 Dec 2026) is the last version of Ai Happy deployed before
the quantitative re-audit. Every Ai Happy file can be put back exactly as it was
from git — no copies are needed:

```
git checkout ad33011 -- \
  frontend/src/pages/AiHappy.tsx \
  frontend/src/components/happy/happyStyle.ts \
  frontend/src/components/happy/HappyHero.tsx \
  frontend/src/components/happy/TrendMap.tsx \
  frontend/src/components/happy/MarketStructure.tsx \
  frontend/src/components/happy/ValidatedCard.tsx \
  frontend/src/components/happy/RiskPlanBox.tsx \
  frontend/src/components/happy/OptionsPanel.tsx \
  frontend/src/components/happy/DataHealth.tsx \
  frontend/src/components/happy/HappyPanels.tsx \
  frontend/src/components/happy/SignalAudit.tsx \
  frontend/src/components/happy/HappyAudit.tsx \
  frontend/src/components/happy/PerformancePro.tsx \
  frontend/src/components/happy/StrategyLab.tsx \
  frontend/src/components/happy/NewsEvents.tsx \
  frontend/src/components/happy/Fold.tsx \
  frontend/src/hooks/happy/useValidatedMarket.ts \
  frontend/src/hooks/happy/useHappyEngines.ts \
  frontend/src/hooks/happy/useHappyAlerts.ts \
  frontend/src/hooks/happy/useNewsMood.ts \
  frontend/src/utils/strategy/validated.ts \
  frontend/src/utils/strategy/strategies.ts \
  frontend/src/utils/strategy/series.ts \
  frontend/src/utils/strategy/context.ts \
  frontend/src/utils/strategy/regime.ts \
  frontend/src/utils/strategy/live.ts \
  frontend/src/utils/strategy/record.ts \
  frontend/src/utils/strategy/liveChain.ts \
  frontend/src/utils/strategy/black76.ts \
  frontend/src/utils/strategy/guards.ts \
  frontend/src/utils/strategy/costs.ts \
  frontend/src/utils/strategy/arena.ts \
  frontend/src/utils/happy/today.ts \
  frontend/src/utils/happy/trendMap.ts \
  frontend/src/utils/happy/trendFacts.ts \
  frontend/src/utils/happy/mtf.ts \
  frontend/src/utils/happy/optionsIntel.ts \
  frontend/src/utils/happy/tradePlan.ts \
  frontend/src/utils/happy/newsPro.ts \
  frontend/src/utils/audit/performance.ts \
  frontend/src/utils/audit/signals.ts \
  frontend/src/utils/audit/perfPro.ts \
  frontend/src/utils/audit/backtestFacts.ts \
  frontend/src/utils/audit/proFacts.ts \
  src/happyCron.ts
```

Then commit and push to `main` (the "Deploy Worker" workflow redeploys).
The older backup in `../ai-happy-v3/` is the version before the Pro upgrade (4b2dda6).

## What Ai Happy did at this point (recorded before any change)

- Calls only from `utils/strategy/validated.ts`: Crude EMA momentum on 4-hour candles
  (stop 2 ATR, target 3R, T2 lock, shock skip), both CALL and PUT; Natural Gas: none.
- `liveDecision` checks: validated strategy, price data fresh, data quality, market time
  (no entry in the last 60 min), news event (30 min before to 15 after), expiry day,
  one call at a time, setup on a finished candle, no conflict, option liquidity,
  price still near entry, option price vs tested (<= 1.6x), shock, reward after costs
  (>= 1 : 1.5); two stop-losses in a day ends the day.
- Premium levels from the futures levels by delta (delta x move).
- Server `src/happyCron.ts` (FAST cron, every 5 min) records a signal as a paper call
  under `HAPPY-<symbol>`: marker `notified:HAPPY-<symbol>` saved first, then the
  trade log; the trade-log cron follows it to T1/T2/T3, stop or day end; closed calls
  go into the permanent ledger (`ledger:v1:*`).
- Page sections: hero, trend map (5m-4h), market regime & timeframes, two call cards
  (trade plan inside a call), options intelligence, data health, today's calls, signal
  audit, AI strategy performance audit, performance dashboard, why calls lost & arena,
  big news coming, news & events filter, my money rules, how Ai Happy decides,
  page trade report.
