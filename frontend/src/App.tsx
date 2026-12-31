import { Routes, Route } from "react-router-dom";
import { AppShell } from "./layout/AppShell";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { FEATURES } from "./config/features";
import { AITest } from "./pages/AITest";
import { AITestPro } from "./pages/AITestPro";
import { AITestElite } from "./pages/AITestElite";
import { TradeReport } from "./pages/TradeReport";
import { KimiAITrade } from "./pages/KimiAITrade";
import { MarketAnalysis } from "./pages/MarketAnalysis";
import { KumarAI } from "./pages/KumarAI";
import { CEBuySignals, PEBuySignals } from "./pages/DirectionalSignals";
import { AiShoot } from "./pages/AiShoot";
import { Dashboard } from "./pages/Dashboard";
import { Charts } from "./pages/Charts";
import { Options } from "./pages/Options";
import { Risk } from "./pages/Risk";
import { CapitalGuard } from "./pages/CapitalGuard";
import { Global } from "./pages/Global";
import { Journal } from "./pages/Journal";
import { Alerts } from "./pages/Alerts";
import { Settings } from "./pages/Settings";
import { AiLearn } from "./pages/AiLearn";
import { BestCall } from "./pages/BestCall";
import { AiRisk } from "./pages/AiRisk";
import { AiSuperTrendPro } from "./pages/AiSuperTrendPro";
import { AiStrategyVerification } from "./pages/AiStrategyVerification";
import { AiVerifyPro } from "./pages/AiVerifyPro";
import { NewsBasedTradeAi } from "./pages/NewsBasedTradeAi";
import { AiTwentyTwenty } from "./pages/AiTwentyTwenty";
import { AiSuperFast } from "./pages/AiSuperFast";
import { AiLite } from "./pages/AiLite";
import { lazy, Suspense } from "react";
// Loaded on first visit: keeps the chart page out of the app's main bundle.
const AiChartPage = lazy(() => import("./pages/AiChartPage").then((m) => ({ default: m.AiChartPage })));
const AiHappy = lazy(() => import("./pages/AiHappy").then((m) => ({ default: m.AiHappy })));
const AiBest2000 = lazy(() => import("./pages/AiBest2000").then((m) => ({ default: m.AiBest2000 })));
const AiIndus = lazy(() => import("./pages/AiIndus").then((m) => ({ default: m.AiIndus })));
const AiBest = lazy(() => import("./pages/AiBest").then((m) => ({ default: m.AiBest })));
const AiCallReport = lazy(() => import("./pages/AiCallReport").then((m) => ({ default: m.AiCallReport })));
import { LevelCrossScan } from "./pages/LevelCrossScan";
import { AiOwn } from "./pages/AiOwn";
import { AiUp } from "./pages/AiUp";
import { AiFlash } from "./pages/AiFlash";
import { AiEdge } from "./pages/AiEdge";
import { GptNews } from "./pages/GptNews";
import { PriceAlerts } from "./pages/PriceAlerts";
import { AiPullback } from "./pages/AiPullback";
import { AiBacktestLab } from "./pages/AiBacktestLab";
import { ClaudeNews } from "./pages/ClaudeNews";
import { AiNews } from "./pages/AiNews";
import { AiTrust } from "./pages/AiTrust";
import { AiToday } from "./pages/AiToday";

function App() {
  return (
    <AppShell>
      <ErrorBoundary>
        <Routes>
          <Route path="/" element={<AiShoot />} />
          <Route path="/ai-test-v2" element={<AITest />} />
          <Route path="/ai-test-pro" element={<AITestPro />} />
          <Route path="/ai-elite" element={<AITestElite />} />
          <Route path="/trade-report" element={<TradeReport />} />
          <Route path="/kimi-ai-trade" element={<KimiAITrade />} />
          <Route path="/market-analysis" element={<MarketAnalysis />} />
          <Route path="/kumar-ai" element={<KumarAI />} />
          <Route path="/ce-buy-signals" element={<CEBuySignals />} />
          <Route path="/pe-buy-signals" element={<PEBuySignals />} />
          <Route path="/prices" element={<Dashboard />} />
          <Route path="/charts" element={<Charts />} />
          <Route path="/options" element={<Options />} />
          <Route path="/risk" element={<Risk />} />
          <Route path="/capital-guard" element={<CapitalGuard />} />
          <Route path="/global" element={<Global />} />
          <Route path="/journal" element={<Journal />} />
          <Route path="/alerts" element={<Alerts />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/ai-learn" element={<AiLearn />} />
          <Route path="/best-call" element={<BestCall />} />
          <Route path="/ai-risk" element={<AiRisk />} />
          <Route path="/ai-supertrend-pro" element={<AiSuperTrendPro />} />
          <Route path="/ai-strategy-verification" element={<AiStrategyVerification />} />
          <Route path="/ai-verify-pro" element={<AiVerifyPro />} />
          <Route path="/news-trade-ai" element={<NewsBasedTradeAi />} />
          <Route path="/ai-20-20" element={<AiTwentyTwenty />} />
          <Route path="/ai-super-fast" element={<AiSuperFast />} />
          <Route path="/ai-lite" element={<AiLite />} />
          <Route
            path="/ai-indus"
            element={
              <Suspense fallback={<p className="text-[12px] text-slate-500 p-6 text-center">Loading AI-INDUS paper engine…</p>}>
                <AiIndus />
              </Suspense>
            }
          />
          <Route
            path="/ai-best-2000"
            element={
              <Suspense fallback={<p className="text-[12px] text-slate-500 p-6 text-center">Loading AI-BEST 2000 paper engine…</p>}>
                <AiBest2000 />
              </Suspense>
            }
          />
          <Route
            path="/ai-happy"
            element={
              <Suspense fallback={<p className="text-[12px] text-slate-500 p-6 text-center">Loading Ai Happy…</p>}>
                <AiHappy />
              </Suspense>
            }
          />
          <Route
            path="/ai-chart"
            element={
              <Suspense fallback={<p className="text-[12px] text-slate-500 p-6 text-center">Loading the chart…</p>}>
                <AiChartPage />
              </Suspense>
            }
          />
          {FEATURES.AI_BEST && (
            <Route
              path="/ai-best"
              element={
                <Suspense fallback={<p className="text-[12px] text-slate-500 p-6 text-center">Loading AI-BEST…</p>}>
                  <AiBest />
                </Suspense>
              }
            />
          )}
          <Route
            path="/ai-call-report"
            element={
              <Suspense fallback={<p className="text-[12px] text-slate-500 p-6 text-center">Loading the call report…</p>}>
                <AiCallReport />
              </Suspense>
            }
          />
          <Route path="/level-cross-scan" element={<LevelCrossScan />} />
          <Route path="/ai-own" element={<AiOwn />} />
          <Route path="/ai-up" element={<AiUp />} />
          <Route path="/ai-flash" element={<AiFlash />} />
          <Route path="/ai-edge" element={<AiEdge />} />
          <Route path="/gpt-news" element={<GptNews />} />
          <Route path="/price-alerts" element={<PriceAlerts />} />
          <Route path="/ai-pullback" element={<AiPullback />} />
          <Route path="/ai-backtest-lab" element={<AiBacktestLab />} />
          <Route path="/claude-news" element={<ClaudeNews />} />
          <Route path="/ai-news" element={<AiNews />} />
          <Route path="/ai-trust" element={<AiTrust />} />
          <Route path="/ai-today" element={<AiToday />} />
        </Routes>
      </ErrorBoundary>
    </AppShell>
  );
}

export default App;
