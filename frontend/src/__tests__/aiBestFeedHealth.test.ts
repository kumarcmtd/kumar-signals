import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { FeedHealth } from "../components/aiBest/FeedHealth";
import type { AiBestFeedStatus } from "../api/client";
import type { Freshness } from "../utils/aiBest/freshness";

const stale: Freshness = {
  lastStart: Date.parse("2026-12-30T06:35:00Z"),
  lastEnd: Date.parse("2026-12-30T06:36:00Z"),
  ageMin: 5,
  stale: true,
};
const feed = (patch: Partial<AiBestFeedStatus> = {}): AiBestFeedStatus => ({
  source: "STALE_FALLBACK",
  contract: "CRUDEOIL FUT 16 JAN 27",
  dataAt: Date.parse("2026-12-30T06:36:00Z"),
  checkedAt: Date.parse("2026-12-30T06:41:00Z"),
  lastAttemptAt: Date.parse("2026-12-30T06:41:00Z"),
  lastSuccessAt: Date.parse("2026-12-30T06:36:00Z"),
  lastError: "Upstox Cloudflare 1015 rate limit",
  ...patch,
});
const html = (status: AiBestFeedStatus | null, fresh = stale) =>
  renderToStaticMarkup(createElement(FeedHealth, { feed: status, fresh })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("AI-BEST feed diagnostics", () => {
  test("stale fallback identifies cache reuse, contract and original Upstox error", () => {
    const out = html(feed());
    expect(out).toContain("OLD CACHE FALLBACK · REFRESH FAILED");
    expect(out).toContain("CRUDEOIL FUT 16 JAN 27");
    expect(out).toContain("Upstox Cloudflare 1015 rate limit");
    expect(out).toContain("CALLS PAUSED");
  });

  test("an old candle returned directly by Upstox is distinguished from an app cache fallback", () => {
    const out = html(feed({ source: "UPSTOX", lastError: null }));
    expect(out).toContain("UPSTOX RESPONSE · ORIGINAL FEED");
    expect(out).toContain("delay is present in the source response");
    expect(out).not.toContain("OLD CACHE FALLBACK");
  });

  test("fresh feed with no error does not add a diagnostic warning panel", () => {
    const fresh: Freshness = { lastStart: Date.now() - 60_000, lastEnd: Date.now(), ageMin: 0, stale: false };
    expect(html(feed({ source: "UPSTOX", lastError: null }), fresh)).toBe("");
  });
});
