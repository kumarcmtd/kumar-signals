// The /api/* router and SPA fallback. Access-key check first, then routes.

import { readRadarJson } from "./radarCron";
import { readMissedJson } from "./missedMoveCron";
import { computeAiBestBars, computeAiBestContracts, computeAiBestWeather } from "./aiBest";
import { cardTradeText, readCardLogs, runTradeCardTracker } from "./tradeCardTracker";
import { eventWarningText } from "./importantAlerts";
import { ACCESS_KEY_HEADER, keyMatches, requiresKey } from "../frontend/src/utils/apiGuard";
import type { AffectedMarket } from "../frontend/src/utils/newsScoring";
import { computeMarketDepth } from "./depth";
import { computeOiBuildup } from "./oiBuildup";
import { fetchEconCalendar, fetchEiaData } from "./eiaCalendar";
import { ALL_SYMBOLS, type Env, getMarketStatus, json, OPTION_SYMBOLS, type Symbol } from "./env";
import { computeExpiryAlerts } from "./expiryAlerts";
import { computeGapStudy, GAP_STUDY_DAYS, getHistorical30mCandles } from "./gapStudy";
import { computeGlobalMarkets, computeOvernightTracker } from "./globalMarkets";
import { type RequestGuard, requireToken } from "./guard";
import { computeKumarAiAnalysis, type KumarAiAnalyzeRequest } from "./kumarAi";
import { fetchEnergyNews, scanNewsNow } from "./news";
import { matchedPushText, NTFY_TOPIC_KV_KEY, runBestCallNotificationCheck, runTwentyTwentyNotificationCheck, sendNtfyNotification } from "./notify";
import { runTwentyV3CallCheck, runTwentyV3StepCheck } from "./twentyV3Cron";
import { ENGINE_FAST } from "../frontend/src/utils/twentyV3/engines";
import { runLiteCallCheck, runLiteStepCheck } from "./liteCron";
import { v3CallPushText } from "../frontend/src/utils/twentyV3/push";
import { computeOptionsAnalytics } from "./optionsAnalytics";
import { computePullback, serveTimeProfile } from "./profiles";
import { computeSeasonal } from "./seasonal";
import { computeWeather } from "./weather";
import { computeNgStorage } from "./ngStorage";
import { computeCandles, computeHistory5m, computePrices, computeScan, computeSignal, computeSignals } from "./signals";
import { createPortfolioTrade, deletePortfolioTrade, getPortfolioTrades, type PortfolioTrade, updatePortfolioTrade } from "./storage";
import { pushTradeLogs, readAllTradeLogsJson } from "./tradeLogStore";
import { readLedgerJson } from "./ledger";
import { getCronStatus } from "./tradeLogCron";
import { getNearestFuture, mainContractError } from "./upstox";
import { computeMacroMarkets, computeWhyToday } from "./whyToday";

export async function handleRequest(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      // ---- Access guard (see frontend/src/utils/apiGuard.ts) ----
      const expectedKey = env.APP_ACCESS_KEY?.trim() || null;
      const owner = expectedKey ? await keyMatches(request.headers.get(ACCESS_KEY_HEADER), expectedKey) : false;
      if (expectedKey && !owner && requiresKey(request.method, url.pathname)) {
        return json(
          {
            error: "This needs your app access key. Open Settings → App access key and enter the key you set in Cloudflare.",
            needsKey: true,
          },
          401
        );
      }
      const guard: RequestGuard = { ip: request.headers.get("CF-Connecting-IP") ?? "unknown", owner };

      try {
        // Lets the Settings card say whether protection is switched on and
        // whether THIS device's key is accepted. Never echoes the key.
        if (url.pathname === "/api/auth-status") {
          return json({ keyConfigured: Boolean(expectedKey), keyAccepted: owner });
        }

        if (url.pathname === "/api/market-status") {
          return json(getMarketStatus());
        }

        if (url.pathname === "/api/global-markets") {
          return json(await computeGlobalMarkets());
        }

        // "How far has the world moved since MCX shut." Two KV-and-memo reads,
        // no Upstox call, so it is safe to poll from the Price-Alerts page.
        if (url.pathname === "/api/overnight-tracker") {
          return json(await computeOvernightTracker(env));
        }

        // Weekly NYMEX history (Yahoo, no Upstox call) for the "same week in
        // past years" seasonal comparison on Price-Alerts. Cached 6 hours.
        if (url.pathname === "/api/seasonal") {
          const symbol = url.searchParams.get("symbol") === "CRUDEOIL" ? "CRUDEOIL" : "NATURALGAS";
          return json(await computeSeasonal(env, symbol));
        }

        // Weather demand (Open-Meteo, no Upstox call): the next 16 days against
        // the same days in the last three years, for the US, Europe and East
        // Asia. History cached a day, forecast 3 hours.
        if (url.pathname === "/api/weather") {
          return json(await computeWeather(env));
        }

        // AI-BEST (page /ai-best): stored forecast-model snapshots, refreshed by the WARM cron (no Upstox call).
        if (url.pathname === "/api/ai-best/weather") {
          return json(await computeAiBestWeather(env));
        }

        // ~6 years of EIA weekly gas storage for the storage-vs-past-years card.
        if (url.pathname === "/api/ng-storage") {
          return json(await computeNgStorage(env));
        }

        // GPT News only. Kept off /api/global-markets so the Global Markets
        // page keeps rendering exactly the three energy benchmarks it always has.
        if (url.pathname === "/api/macro-markets") {
          return json(await computeMacroMarkets(env));
        }

        if (url.pathname === "/api/prices") {
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          return json(await computePrices(env, token));
        }

        if (url.pathname === "/api/signals") {
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          return json(await computeSignals(env, token));
        }

        const signalMatch = url.pathname.match(/^\/api\/signals\/([A-Z]+)$/);
        if (signalMatch) {
          const symbol = signalMatch[1] as Symbol;
          if (!OPTION_SYMBOLS.includes(symbol as any)) return json({ error: "Unsupported symbol" }, 400);
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          return json(await computeSignal(env, token, symbol));
        }

        if (url.pathname === "/api/scan") {
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          const symbol = url.searchParams.get("symbol") as Symbol;
          const tf = url.searchParams.get("tf") || "15";
          if (!OPTION_SYMBOLS.includes(symbol as any)) return json({ error: "invalid symbol" }, 400);
          return json(await computeScan(env, token, symbol, tf));
        }

        // 90 days of 30-minute candles for the AI Backtest Lab.
        //
        // The Lab runs the backtest IN THE BROWSER, not here: ~1,300 engine
        // evaluations is seconds of CPU and a Worker invocation gets 10 ms.
        // So this endpoint just hands over the candles, which are already the
        // same KV-cached series the gap study and Price-Alerts use -- no extra
        // Upstox call, and the phone has no CPU ceiling.
        if (url.pathname === "/api/history-30m") {
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          const symbol = url.searchParams.get("symbol") as Symbol;
          if (!OPTION_SYMBOLS.includes(symbol as any)) return json({ error: "invalid symbol" }, 400);
          const fut = await getNearestFuture(token, symbol);
          if (!fut) return json({ symbol, tradingSymbol: null, candles: [], error: mainContractError(symbol) });
          const candles = await getHistorical30mCandles(env, token, fut.instrument_key, GAP_STUDY_DAYS);
          return json({ symbol, tradingSymbol: fut.trading_symbol, candles });
        }

        // 20 days of finished 5-minute candles for the Ai20-20 rules lab
        // (the lab itself runs in the browser, like the Backtest Lab).
        if (url.pathname === "/api/history-5m") {
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          const symbol = url.searchParams.get("symbol") as Symbol;
          if (!OPTION_SYMBOLS.includes(symbol as any)) return json({ error: "invalid symbol" }, 400);
          return json(await computeHistory5m(env, token, symbol));
        }

        if (url.pathname === "/api/pullback") {
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          const symbol = url.searchParams.get("symbol") as Symbol;
          if (!OPTION_SYMBOLS.includes(symbol as any)) return json({ error: "invalid symbol" }, 400);
          return json(await computePullback(env, token, symbol));
        }

        if (url.pathname === "/api/time-profile") {
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          const symbol = url.searchParams.get("symbol") as Symbol;
          if (!OPTION_SYMBOLS.includes(symbol as any)) return json({ error: "invalid symbol" }, 400);
          return json(await serveTimeProfile(env, token, symbol));
        }

        if (url.pathname === "/api/gap-study") {
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          const symbol = url.searchParams.get("symbol") as Symbol;
          if (!ALL_SYMBOLS.includes(symbol)) return json({ error: "invalid symbol" }, 400);
          return json(await computeGapStudy(env, token, symbol));
        }

        if (url.pathname === "/api/candles") {
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          const symbol = url.searchParams.get("symbol") as Symbol;
          const tf = url.searchParams.get("tf") || "1D";
          if (!ALL_SYMBOLS.includes(symbol)) return json({ error: "invalid symbol" }, 400);
          return json(await computeCandles(env, token, symbol, tf));
        }

        // AI-BEST's own light 1-minute feed (the previous session + today; `since` = only the newest minutes)
        // and the exchange lot sizes. See src/aiBest.ts.
        if (url.pathname === "/api/ai-best/bars") {
          const symbol = url.searchParams.get("symbol");
          if (symbol !== "CRUDEOIL" && symbol !== "NATURALGAS") return json({ error: "invalid symbol" }, 400);
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          const since = Number(url.searchParams.get("since"));
          return json(await computeAiBestBars(env, token, symbol, Number.isFinite(since) && since > 0 ? since : null));
        }
        if (url.pathname === "/api/ai-best/contracts") {
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          return json(await computeAiBestContracts(env, token));
        }

        if (url.pathname === "/api/kumar-ai/analyze") {
          if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
          const body = (await request.json().catch(() => null)) as KumarAiAnalyzeRequest | null;
          if (!body || !body.symbol || !body.timeframeLabel || typeof body.entry !== "number") {
            return json({ error: "Invalid request body" }, 400);
          }
          return json(await computeKumarAiAnalysis(env, body));
        }

        const optionsMatch = url.pathname.match(/^\/api\/options\/([A-Z]+)$/);
        if (optionsMatch) {
          const symbol = optionsMatch[1] as Symbol;
          if (!OPTION_SYMBOLS.includes(symbol as any)) return json({ error: "Unsupported symbol" }, 400);
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          // Strikes the client currently has an open trade tracked against --
          // always kept in the response even if the underlying has since
          // moved far enough that they'd otherwise fall outside the normal
          // ATM-centered window (see nearestStrikes/getOptionChain).
          const pinnedStrikes = (url.searchParams.get("strikes") ?? "")
            .split(",")
            .map((s) => Number(s))
            .filter((n) => Number.isFinite(n));
          return json(await computeOptionsAnalytics(env, token, symbol, pinnedStrikes));
        }

        // Futures price + OI (this month and next) for the build-up read.
        if (url.pathname === "/api/oi-buildup") {
          const symbol = url.searchParams.get("symbol") as Symbol;
          if (!OPTION_SYMBOLS.includes(symbol as any)) return json({ error: "invalid symbol" }, 400);
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          return json(await computeOiBuildup(env, token, symbol));
        }

        const depthMatch = url.pathname.match(/^\/api\/depth\/([A-Z]+)$/);
        if (depthMatch) {
          const symbol = depthMatch[1] as Symbol;
          if (!ALL_SYMBOLS.includes(symbol)) return json({ error: "Unsupported symbol" }, 400);
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          return json(await computeMarketDepth(token, symbol));
        }

        if (url.pathname === "/api/news-trade") {
          const [news, eia, calendar] = await Promise.all([fetchEnergyNews(env), fetchEiaData(env), fetchEconCalendar(env)]);
          return json({ news, eia, calendar, marketStatus: getMarketStatus(), fetchedAt: new Date().toISOString() });
        }

        if (url.pathname === "/api/why-today") {
          return json(await computeWhyToday(env));
        }

        // Spec-compliant standalone routes -- same underlying cached
        // fetchers as /api/news-trade above (so there is exactly one place
        // that actually talks to RSS/EIA/FRED), exposed individually for
        // any consumer that only needs one slice rather than the combined
        // decision payload. All server-side, no client ever sees a secret.
        // "Scan now": rebuild every news source immediately (at most every 45 s).
        if (url.pathname === "/api/news/refresh") {
          if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
          return json({ ...(await scanNewsNow(env)), fetchedAt: new Date().toISOString() });
        }

        if (url.pathname === "/api/news") {
          const symbolParam = url.searchParams.get("symbol");
          const news = await fetchEnergyNews(env);
          // fetchedAt is the time this response was assembled, which -- because
          // fetchEnergyNews may return a KV hit up to NEWS_CACHE_TTL_SECONDS
          // old -- is an upper bound on freshness, not proof of it. AI Flash
          // labels it as "checked", and every article carries its own real
          // publishedAt for the age shown on the item itself.
          const fetchedAt = new Date().toISOString();
          if (!symbolParam) return json({ ...news, fetchedAt });
          const marketKey: AffectedMarket = symbolParam.toUpperCase() === "NG" ? "NG" : symbolParam.toUpperCase() === "CRUDE" ? "CRUDE" : "BOTH";
          return json({
            ...news,
            fetchedAt,
            articles: news.articles.filter((a) => a.affectedMarket === marketKey || a.affectedMarket === "BOTH"),
            events: news.events.filter((e) => e.affectedMarket === marketKey || e.affectedMarket === "BOTH"),
          });
        }

        if (url.pathname === "/api/events") {
          const news = await fetchEnergyNews(env);
          return json({ available: news.available, events: news.events, error: news.error });
        }

        if (url.pathname === "/api/energy") {
          const eia = await fetchEiaData(env);
          return json(eia);
        }

        if (url.pathname === "/api/notify/topic") {
          if (request.method === "GET") {
            const topic = await env.COMMODITY_KV.get(NTFY_TOPIC_KV_KEY);
            // Whether the NTFY_TOKEN secret is set (never the token itself).
            return json({ topic: topic ?? null, tokenSet: Boolean(env.NTFY_TOKEN) });
          }
          if (request.method === "POST") {
            const body = (await request.json().catch(() => ({}))) as { topic?: string };
            const topic = (body.topic ?? "").trim();
            if (!topic || topic.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(topic)) {
              return json({ error: "Topic must be 1-64 characters: letters, numbers, dashes, or underscores only" }, 400);
            }
            await env.COMMODITY_KV.put(NTFY_TOPIC_KV_KEY, topic);
            return json({ ok: true, topic });
          }
          if (request.method === "DELETE") {
            await env.COMMODITY_KV.delete(NTFY_TOPIC_KV_KEY);
            return json({ ok: true });
          }
          return json({ error: "Method not allowed" }, 405);
        }

        if (url.pathname === "/api/notify/test") {
          if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
          const topic = await env.COMMODITY_KV.get(NTFY_TOPIC_KV_KEY);
          if (!topic) return json({ error: "No ntfy topic saved yet -- save one first" }, 400);
          // Sent at the same "urgent" priority as real trade calls, so the test
          // sounds exactly like a real alert would. ?kind=matched sends a sample
          // MATCHED alert in exactly the real format, marked TEST.
          const kind = url.searchParams.get("kind");
          const sample =
            kind === "quick"
              ? cardTradeText(
                  { id: "test", symbol: "CRUDEOIL", side: "CE", candleAt: "", openedAt: new Date().toISOString(), entry: 9312, stop: 9296, t1: 9336, t2: 9352, reason: "Strong 5-min push.", closed: false, result: null, exit: null, closedAt: null, pnlPts: null, r: null, bestPts: 0, tier: "quick", exitByIso: new Date(Date.now() + 30 * 60_000).toISOString() },
                  { strike: 9300, ltp: 141.6, atStop: 133.8, atT1: 153.6 },
                )
              : kind === "card"
              ? cardTradeText(
                  { id: "test", symbol: "CRUDEOIL", side: "CE", candleAt: "", openedAt: new Date().toISOString(), entry: 8912, stop: 8885, t1: 8968, reason: "All 6 checks pass — bounced from the buyer zone. Exit if a 5-min candle closes beyond ₹8885.00.", closed: false, result: null, exit: null, closedAt: null, pnlPts: null, r: null, bestPts: 0 },
                  { strike: 8900, ltp: 182.4, atStop: 168.9, atT1: 210.4 },
                )
              : kind === "event"
                ? eventWarningText({ name: "EIA Weekly Crude Inventories", affects: "CRUDEOIL", istLabel: "8:00 PM", minutesAway: 30 })
                : kind === "twenty"
                  ? v3CallPushText({
                      displayName: "Crude Oil",
                      t: { sym: "CRUDEOIL", side: "CE", strike: 5400, entry: 182.4, maxPay: 186.9, stop: 170.4, targets: [200.4, 211.2, 222.9], delta: 0.5, lotSize: 100, riskPerLot: 1200, premiumPerLot: 18240, targetRsPerLot: [1800, 2880, 4050], strikeWhy: "At the money, delta 0.50 — 9 days to expiry." },
                      setup: "trend",
                      regime: "1-hour trend up · normal swings for this hour",
                      record: { trades: 11, avgRs: 950 },
                    })
                : kind === "matched"
              ? matchedPushText({ displayName: "Crude Oil", strike: 8850, optSide: "CE", entry: 263.2, t1: 283.2, stop: 251.2, lot: 100, strength: 72, since: "21:15", liveHeadline: "HOLDING — still bullish right now", pulseTitle: "STEADY UP", newsText: "+38 bullish -- sample headline" })
              : null;
          const result = await sendNtfyNotification(
            topic,
            sample ? `TEST — ${sample.title}` : "Kumar Signals Pro test",
            sample ? `TEST ONLY -- sample numbers, not a real call. The real alert looks exactly like this:\n\n${sample.body}` : "If you hear this with the phone locked, trade alerts will reach you the same way.",
            "urgent",
            { token: env.NTFY_TOKEN }
          );
          if (!result.ok) return json({ error: result.error ?? "Failed to send test notification" }, 502);
          return json({ ok: true });
        }

        if (url.pathname === "/api/trade-card/log") {
          if (request.method === "POST") return json({ report: await runTradeCardTracker(env) });
          // Only GET reads the log: HEAD, OPTIONS and any other method never reach it.
          if (request.method === "GET") return json(await readCardLogs(env));
          return json({ error: "Method not allowed" }, 405);
        }

        // Runs the real MATCHED check on live data right now (it pushes if a
        // matched call is found, exactly like the Cron) and says why per market.
        if (url.pathname === "/api/notify/check-matched") {
          if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
          // Ai20-20 (the original page), then Ai-Super Fast and Ai Lite.
          const report: string[] = [...(await runTwentyTwentyNotificationCheck(env))];
          report.push(...(await runTwentyV3CallCheck(env, Date.now(), ENGINE_FAST)), ...(await runTwentyV3StepCheck(env, Date.now(), ENGINE_FAST)));
          report.push(...(await runLiteCallCheck(env)), ...(await runLiteStepCheck(env)));
          return json({ report });
        }

        if (url.pathname === "/api/notify/check-now") {
          if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
          await runBestCallNotificationCheck(env);
          return json({ ok: true });
        }

        if (url.pathname === "/api/expiry-alerts") {
          const token = await requireToken(env, guard);
          if (token instanceof Response) return token;
          return json({ alerts: await computeExpiryAlerts(token) });
        }

        if (url.pathname === "/api/portfolio") {
          if (request.method === "GET") return json(await getPortfolioTrades(env));
          if (request.method === "POST") {
            const body = (await request.json().catch(() => ({}))) as Partial<PortfolioTrade>;
            return json(await createPortfolioTrade(env, body), 201);
          }
          return json({ error: "Method not allowed" }, 405);
        }

        const portfolioMatch = url.pathname.match(/^\/api\/portfolio\/([a-zA-Z0-9-]+)$/);
        if (portfolioMatch) {
          const id = portfolioMatch[1];
          if (request.method === "PATCH") {
            const body = (await request.json().catch(() => ({}))) as Partial<PortfolioTrade>;
            return json(await updatePortfolioTrade(env, id, body));
          }
          if (request.method === "DELETE") {
            await deletePortfolioTrade(env, id);
            return json({ ok: true });
          }
          return json({ error: "Method not allowed" }, 405);
        }

        if (url.pathname === "/api/cron-status") {
          return json(await getCronStatus(env));
        }

        // Opportunity Radar: each market's recorded setups and their state changes (observations, not calls).
        if (url.pathname === "/api/radar") {
          if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
          return new Response(await readRadarJson(env), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
        }

        // Missed-move engine: each market's paper records (observations recorded every 5 min, never calls).
        if (url.pathname === "/api/missed-move") {
          if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
          return new Response(await readMissedJson(env), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
        }

        // The permanent call ledger: every call any page made, as it closed (never edited).
        if (url.pathname === "/api/ledger") {
          if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
          const months = Math.min(24, Math.max(1, Number(url.searchParams.get("months")) || 4));
          return new Response(await readLedgerJson(env, months), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
        }

        if (url.pathname === "/api/trade-logs") {
          if (request.method === "GET") {
            return new Response(await readAllTradeLogsJson(env), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
          }
          if (request.method === "POST") {
            const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
            if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Body must be an object keyed by trade-log id" }, 400);
            // Merged OVER what's stored rather than overwriting -- the Cron may
            // have closed a trade server-side that the client still shows as
            // open, and the merge's "closed version always wins" rule keeps
            // that close. The body may be every key or only the changed ones.
            await pushTradeLogs(env, body);
            return json({ ok: true });
          }
          return json({ error: "Method not allowed" }, 405);
        }

        return json({ error: "Not found" }, 404);
      } catch (err: any) {
        // Full detail (including anything a stack trace would show) goes to
        // Cloudflare's own logs (wrangler tail / dashboard) only -- the
        // client only ever sees a short, capped message, never a trace.
        console.error("API error:", err);
        const message = typeof err?.message === "string" && err.message.length > 0 ? err.message.slice(0, 300) : "Internal server error";
        return json({ error: message }, 500);
      }
    }

    // Static SPA assets. Anything not matching a built file (client-side
    // routes like /charts, /options) falls back to index.html.
    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.status === 404) {
      const indexRequest = new Request(new URL("/index.html", url), request);
      return env.ASSETS.fetch(indexRequest);
    }
    return assetResponse;
}
