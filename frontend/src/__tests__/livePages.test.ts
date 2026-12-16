import { test } from "vitest";
import assert from "node:assert/strict";
import { LIVE_PAGE_PATHS, isAlwaysLivePage, refetchIntervalFor, queryFailed, PAUSED_RETRY_MS } from "../config/livePages";

test("exactly seven pages are allowed to poll on their own", () => {
  // Ai Happy took the seventh tab at the owner's request: it reads every page,
  // and nearly all the data it polls is already polled app-wide for alerts.
  assert.equal(LIVE_PAGE_PATHS.length, 7, "this list IS the bottom bar -- adding an eighth silently adds load");
  assert.equal(new Set(LIVE_PAGE_PATHS).size, 7, "no duplicates");
});

test("Ai Happy is the first tab", () => {
  assert.equal(LIVE_PAGE_PATHS[0], "/ai-happy");
  assert.equal(isAlwaysLivePage("/ai-happy"), true);
});

test("the main tabs are recognised, including the root page", () => {
  for (const path of LIVE_PAGE_PATHS) {
    assert.equal(isAlwaysLivePage(path), true, `${path} should be always-live`);
  }
});

test("every other page is not always-live", () => {
  for (const path of ["/price-alerts", "/gpt-news", "/ai-flash", "/settings", "/journal", "/charts", "/ai-edge"]) {
    assert.equal(isAlwaysLivePage(path), false, `${path} must not poll on its own`);
  }
});

test("AI-Test V2 holds Ai-Trust's old tab; Ai-Trust stays live from the More menu", () => {
  assert.equal(LIVE_PAGE_PATHS[4], "/ai-test-v2");
  assert.equal(isAlwaysLivePage("/ai-test-v2"), true);
  assert.equal(isAlwaysLivePage("/ai-trust"), true, "it was a live tab; moving it into More must not freeze it");
});

test("Ai Lite holds Ai-News's old tab; Ai-News stays live from the More menu", () => {
  assert.equal(LIVE_PAGE_PATHS[6], "/ai-lite");
  assert.equal(isAlwaysLivePage("/ai-lite"), true);
  assert.equal(isAlwaysLivePage("/ai-news"), true, "it was a live tab; moving it into More must not freeze it");
});

test("a trailing slash does not turn a main page into a paused one", () => {
  assert.equal(isAlwaysLivePage("/best-call/"), true);
  assert.equal(isAlwaysLivePage("/"), true, "the root is a single slash and must survive the trim");
});

test("a path that merely starts with a live path is not treated as one", () => {
  // "/ai-up-something" is a different page and must not inherit live polling.
  assert.equal(isAlwaysLivePage("/ai-up-extra"), false);
  assert.equal(isAlwaysLivePage("/best-call/detail"), false);
});

test("main pages keep their interval; other pages get none", () => {
  assert.equal(refetchIntervalFor("/best-call", false, 15_000), 15_000);
  assert.equal(refetchIntervalFor("/gpt-news", false, 15_000), false, "false is React Query's own 'do not poll'");
});

test("the user switch turns polling back on anywhere", () => {
  assert.equal(refetchIntervalFor("/gpt-news", true, 30_000), 30_000);
  // ...and can never reduce a main page below its own interval.
  assert.equal(refetchIntervalFor("/", true, 15_000), 15_000);
  assert.equal(refetchIntervalFor("/", false, 15_000), 15_000);
});

test("the interval passed in is what comes back, so per-hook cadences survive", () => {
  for (const ms of [15_000, 20_000, 30_000, 60_000, 5 * 60_000, 60 * 60_000]) {
    assert.equal(refetchIntervalFor("/ai-up", false, ms), ms);
    assert.equal(refetchIntervalFor("/ai-flash", false, ms), false);
  }
});

// ---- A paused page must still recover from a failure ----
// Before pages could be paused, a transient upstream blip healed on the next
// tick and nobody saw it. These pin the behaviour that replaces that.

test("a plain query error counts as failed", () => {
  assert.equal(queryFailed({ status: "error", data: undefined }), true);
});

test("a 200 carrying an error field counts as failed, because this app answers that way", () => {
  // The Worker returns { error } with a 200 when an upstream call fails, which
  // React Query treats as a success -- exactly the "Option chain unreachable"
  // case, and the one a status-only check would miss.
  assert.equal(queryFailed({ status: "success", data: { error: "Option chain unreachable" } }), true);
  assert.equal(queryFailed({ status: "success", data: { spot: 269.6, rows: [] } }), false);
});

test("an empty or absent error field is not a failure", () => {
  assert.equal(queryFailed({ status: "success", data: { error: "" } }), false, "an empty string is not an error");
  assert.equal(queryFailed({ status: "success", data: { error: null } }), false);
  assert.equal(queryFailed({ status: "success", data: {} }), false);
});

test("non-object payloads never crash the failure check", () => {
  for (const data of [null, undefined, 0, "", "text", [], [1, 2, 3], true]) {
    assert.equal(queryFailed({ status: "success", data }), false, `data=${JSON.stringify(data)}`);
  }
  assert.equal(queryFailed({ status: "pending", data: undefined }), false, "still loading is not failed");
});

test("the retry gap is slow enough to be a recovery, not a poll", () => {
  assert.ok(PAUSED_RETRY_MS >= 30_000, "this must not become a back-door poll on every paused page");
  assert.ok(PAUSED_RETRY_MS <= 120_000, "but a broken figure should not sit on screen for minutes either");
});

test("Ai-Today is a bottom-bar tab; AI-Up moved to More but still keeps updating", () => {
  assert.equal((LIVE_PAGE_PATHS as readonly string[]).includes("/ai-today"), true);
  assert.equal((LIVE_PAGE_PATHS as readonly string[]).includes("/ai-up"), false);
  assert.equal(isAlwaysLivePage("/ai-today"), true);
  assert.equal(isAlwaysLivePage("/ai-up"), true, "AI-Up logs its own calls, so it must keep polling while open");
});
