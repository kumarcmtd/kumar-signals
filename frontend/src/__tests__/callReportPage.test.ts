// The AI CALL PERFORMANCE REPORT page (pages/AiCallReport.tsx) hands the four sources to the screen: the permanent
// ledger and the Trade Card log (from the query cache), the trade logs synced to this phone and AI-BEST's list on
// this phone. Rendered once with made-up records (OFFLINE); no request is made.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ist, mixedInput } from "./callReportFixtures";
import { AiCallReport } from "../pages/AiCallReport";

// Server rendering reads a zustand store's INITIAL state (zustand 5 serves getInitialState as the server snapshot),
// so the two stores are swapped for fakes that hold the made-up records. Everything else is the real code.
const held = vi.hoisted(() => ({ logs: {} as Record<string, unknown>, best: [] as unknown[] }));
vi.mock("../store/appStore", async (importOriginal) => {
  const real = await importOriginal<typeof import("../store/appStore")>();
  const fake = (sel: (s: unknown) => unknown) => sel({ ...real.useAppStore.getState(), tradeLogs: held.logs });
  return { ...real, useAppStore: Object.assign(fake, real.useAppStore) };
});
vi.mock("../store/aiBestStore", async (importOriginal) => {
  const real = await importOriginal<typeof import("../store/aiBestStore")>();
  const fake = (sel: (s: unknown) => unknown) => sel({ ...real.useAiBest.getState(), signals: held.best });
  return { ...real, useAiBest: Object.assign(fake, real.useAiBest) };
});

function render(seed: (qc: QueryClient) => void): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  seed(qc);
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, { initialEntries: ["/ai-call-report"] }, createElement(AiCallReport))),
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  held.logs = {};
  held.best = [];
});

describe("AI CALL PERFORMANCE REPORT page", () => {
  test("reads the cached ledger and Trade Card log, the synced trade logs and AI-BEST's list -- and makes no request", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const input = mixedInput();
    held.logs = input.logs as Record<string, unknown>;
    held.best = [...input.best];
    const html = render((qc) => {
      qc.setQueryData(["ledger", 24], { since: ist("2026-12-01T09:00:00"), rows: input.ledger });
      qc.setQueryData(["trade-card-log"], input.cards);
    });
    expect(html).toContain("AI CALL PERFORMANCE REPORT");
    expect(html).toContain("2 closed calls (kept since 1 Dec 2026, 09:00 IST)");
    expect(html).toContain("8 calls in 5 logs");
    expect(html).toContain("Trade Card / Ai-Trust log (server):</span> 2 calls");
    expect(html).toContain("2 signals — AI-BEST keeps its list on the device");
    // The same six calls the report module builds from these sources (callReport.test.ts).
    expect(html).toContain("Calls (6)");
    expect(html).not.toMatch(/NaN|undefined|Infinity/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("before the server replies: the server sources say loading, the phone's own calls still show", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const input = mixedInput();
    held.logs = input.logs as Record<string, unknown>;
    held.best = [...input.best];
    const html = render(() => {});
    expect(html).toContain("Permanent server ledger:</span> loading…");
    expect(html).toContain("Trade Card / Ai-Trust log (server):</span> loading…");
    // From the phone alone: L2 (still running here), L3 (its duplicate dropped), N1 and the AI-BEST target.
    expect(html).toContain("Calls (4)");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
