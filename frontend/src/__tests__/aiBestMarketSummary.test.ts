import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { BestView } from "../utils/aiBest/engine";
import { MarketSummary } from "../components/aiBest/MarketSummary";

const now = Date.parse("2026-12-30T05:00:00Z");

function view(sym: "CRUDEOIL" | "NATURALGAS", patch: Record<string, unknown> = {}): BestView {
  return {
    sym,
    now,
    verdict: "NO TRADE",
    headline: "NO TRADE",
    reasons: [],
    price: 5_000,
    asOf: now,
    vwap: 4_990,
    atr1: 5,
    atr5: 20,
    day: null,
    levels: [],
    context: [
      { tf: 15, trend: "up" },
      { tf: 30, trend: "up" },
      { tf: 60, trend: "up" },
      { tf: 240, trend: "range" },
    ],
    setups: [{ id: "breakout", side: "CE", tf: 5, stage: "TRIGGERED" }],
    decision: null,
    option: null,
    catalyst: null,
    backdrop: { dir: 1, label: "test backdrop" },
    news: [{ at: now - 60_000, headline: "Supply and demand update", dir: 1, impact: 80, recycled: false }],
    newsFeed: "ok",
    weather: null,
    session: { open: true } as BestView["session"],
    data: [
      { label: "1-minute candles", ok: true, detail: "fresh" },
      { label: "5-minute candles", ok: true, detail: "fresh" },
      { label: "Upstox candle rows", ok: true, detail: "valid" },
      ...(sym === "NATURALGAS" ? [{ label: "Weather models", ok: true, detail: "fresh" }] : []),
    ],
    lot: 100,
    lotFromExchange: true,
    ...patch,
  } as unknown as BestView;
}

describe("AI-BEST combined market summary", () => {
  test("shows separate Crude and Natural Gas context, with technical and catalyst alignment", () => {
    const crude = view("CRUDEOIL");
    const gas = view("NATURALGAS", {
      weather: {
        dir: 1,
        agree: true,
        summary: "Colder / more demand; both models agree.",
      },
      news: [{ at: now - 60_000, headline: "Pipeline supply disruption", dir: -1, impact: 80, recycled: false }],
    });
    const html = renderToStaticMarkup(createElement(MarketSummary, { crude, gas }));
    expect(html).toContain("Crude Oil");
    expect(html).toContain("Natural Gas");
    expect(html).toContain("Bullish alignment");
    expect(html).toContain("Mixed · weather and news point in opposite directions");
    expect(html).toContain("Technical trend");
    expect(html).toContain("Weather + news");
  });

  test("does not publish a current directional read when candle data is incomplete", () => {
    const crude = view("CRUDEOIL", {
      data: [{ label: "Upstox candle rows", ok: false, detail: "excluded rows" }],
    });
    const gas = view("NATURALGAS");
    const html = renderToStaticMarkup(createElement(MarketSummary, { crude, gas }));
    expect(html).toContain("No current read");
    expect(html).toContain("Data incomplete");
  });
});
