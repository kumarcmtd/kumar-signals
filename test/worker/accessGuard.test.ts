import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Env } from "../../src/env";
import { handleRequest } from "../../src/routes";

// The owner-key guard end to end, through the real router (src/routes.ts handleRequest): every private route with
// every method, a missing, wrong and correct key, odd methods and odd path spellings, the write routes, and the
// market-data routes that must stay open. Storage is an in-memory stand-in that records every operation and the
// network is switched off, so a refused request is shown to have read, written and fetched nothing.
// KEY and WRONG are test values, not secrets.

const KEY = "unit-test-key-0001";
const WRONG = "unit-test-key-0002";
const MARK = "SEEDED-PRIVATE-RECORD";

const PRIVATE = ["/api/trade-logs", "/api/ledger", "/api/portfolio", "/api/notify/topic", "/api/trade-card/log", "/api/radar", "/api/missed-move"];
/** The methods each private route answers; anything else is 405. */
const SUPPORTED: Record<string, string[]> = {
  "/api/trade-logs": ["GET", "POST"],
  "/api/ledger": ["GET"],
  "/api/portfolio": ["GET", "POST"],
  "/api/notify/topic": ["GET", "POST", "DELETE"],
  "/api/trade-card/log": ["GET", "POST"],
  "/api/radar": ["GET"],
  "/api/missed-move": ["GET"],
};
const ALL_METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE", "patch", "PURGE", "FOO"];
const NO_BODY = new Set(["GET", "HEAD"]);

type Op = { op: "get" | "put" | "delete" | "list"; key: string };

let ops: Op[];
let net: string[];
let assets: string[];
let logged: string[];
let store: Map<string, string>;

/** null = no APP_ACCESS_KEY configured (the guard is off). */
function makeEnv(appKey: string | null = KEY): Env {
  const get = async (key: string, opt?: unknown) => {
    ops.push({ op: "get", key });
    const v = store.get(key);
    if (v === undefined) return null;
    const type = typeof opt === "string" ? opt : (opt as { type?: string } | undefined)?.type;
    return type === "json" ? JSON.parse(v) : v;
  };
  const kv = {
    get,
    getWithMetadata: async (key: string, opt?: unknown) => ({ value: await get(key, opt), metadata: null }),
    put: async (key: string, value: string) => {
      ops.push({ op: "put", key });
      store.set(key, String(value));
    },
    delete: async (key: string) => {
      ops.push({ op: "delete", key });
      store.delete(key);
    },
    list: async (o?: { prefix?: string }) => {
      ops.push({ op: "list", key: o?.prefix ?? "" });
      return { keys: [...store.keys()].filter((k) => !o?.prefix || k.startsWith(o.prefix)).map((name) => ({ name })), list_complete: true, cursor: "" };
    },
  };
  const ASSETS = {
    fetch: async (req: Request) => {
      assets.push(new URL(req.url).pathname);
      return new Response("<!doctype html><title>app</title>", { status: 200, headers: { "Content-Type": "text/html" } });
    },
  };
  return { COMMODITY_KV: kv, ASSETS, ...(appKey === null ? {} : { APP_ACCESS_KEY: appKey }) } as unknown as Env;
}

async function send(env: Env, method: string, path: string, key?: string, body?: unknown) {
  const headers: Record<string, string> = { "CF-Connecting-IP": "203.0.113.7" };
  if (key !== undefined) headers["X-App-Key"] = key;
  const withBody = !NO_BODY.has(method.toUpperCase());
  if (withBody) headers["Content-Type"] = "application/json";
  const res = await handleRequest(new Request(`https://app.test${path}`, { method, headers, body: withBody ? JSON.stringify(body ?? {}) : undefined }), env);
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { status: res.status, text, body: parsed };
}

beforeEach(() => {
  ops = [];
  net = [];
  assets = [];
  logged = [];
  store = new Map<string, string>([
    ["ntfy_topic", MARK],
    ["portfolio_trades", JSON.stringify([{ id: "seed-1", symbol: "CRUDEOIL", entryPrice: 100, quantity: 1, lotSize: 100, status: "OPEN", notes: MARK }])],
    ["tradecard:log:v1", JSON.stringify({ CRUDEOIL: [{ id: "seed-card", reason: MARK, closed: true }] })],
    ["radar:v1:CRUDEOIL", JSON.stringify({ sym: "CRUDEOIL", contract: MARK, updatedAt: 1, asOf: null, records: [] })],
    ["missed:v1:CRUDEOIL", JSON.stringify({ sym: "CRUDEOIL", contract: MARK, updatedAt: 1, records: [] })],
  ]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: unknown) => {
      net.push(String(input));
      throw new Error("the network is off in this test");
    })
  );
  for (const m of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => {
      logged.push(a.map((x) => (x instanceof Error ? `${x.message} ${x.stack ?? ""}` : String(x))).join(" "));
    });
  }
});

afterEach(() => {
  // Neither the key nor a wrong key is ever written to a log.
  expect(logged.join("\n")).not.toContain(KEY);
  expect(logged.join("\n")).not.toContain(WRONG);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("private routes with the key configured", () => {
  test("a missing, empty, wrong, wrong-case or partial key is refused for every method, before storage or the network", async () => {
    const env = makeEnv();
    for (const path of PRIVATE) {
      for (const method of ALL_METHODS) {
        for (const key of [undefined, "", WRONG, KEY.toUpperCase(), KEY.slice(0, -1)]) {
          ops = [];
          const r = await send(env, method, path, key, { topic: "x", symbol: "CRUDEOIL" });
          const label = `${method} ${path} key=${key === undefined ? "none" : key === "" ? "empty" : "bad"}`;
          expect(r.status, label).toBe(401);
          expect(r.body?.needsKey, label).toBe(true);
          expect(ops, label).toEqual([]);
          expect(r.text, label).not.toContain(MARK);
          expect(r.text, label).not.toContain(KEY);
          expect(r.text, label).not.toContain(WRONG);
        }
      }
    }
    expect(net).toEqual([]);
    expect(store.get("ntfy_topic")).toBe(MARK);
  });

  test("the correct key opens every private read", async () => {
    const env = makeEnv();
    for (const path of PRIVATE) {
      ops = [];
      const r = await send(env, "GET", path, KEY);
      expect(r.status, path).toBe(200);
      expect(ops.length, path).toBeGreaterThan(0);
      expect(r.text, path).not.toContain(KEY);
    }
    for (const path of ["/api/portfolio", "/api/notify/topic", "/api/trade-card/log", "/api/radar", "/api/missed-move"]) {
      expect((await send(env, "GET", path, KEY)).text, path).toContain(MARK);
    }
    expect(net).toEqual([]);
  });

  test("with the correct key, a method a private route does not support is 405 and reads nothing", async () => {
    const env = makeEnv();
    for (const path of PRIVATE) {
      for (const method of ALL_METHODS.filter((m) => !SUPPORTED[path].includes(m))) {
        ops = [];
        const r = await send(env, method, path, KEY);
        expect(r.status, `${method} ${path}`).toBe(405);
        expect(ops, `${method} ${path}`).toEqual([]);
        expect(r.text, `${method} ${path}`).not.toContain(MARK);
      }
    }
    expect(net).toEqual([]);
  });

  test("HEAD and OPTIONS never return a private record, with or without the key", async () => {
    const env = makeEnv();
    for (const path of PRIVATE) {
      for (const method of ["HEAD", "OPTIONS"]) {
        for (const key of [undefined, WRONG, KEY]) {
          ops = [];
          const r = await send(env, method, path, key);
          expect([401, 405], `${method} ${path}`).toContain(r.status);
          expect(r.text, `${method} ${path}`).not.toContain(MARK);
          expect(ops, `${method} ${path}`).toEqual([]);
        }
      }
    }
  });

  test("private writes with the correct key keep their existing behaviour", async () => {
    const env = makeEnv();
    expect((await send(env, "POST", "/api/trade-logs", KEY, {})).status).toBe(200);
    expect((await send(env, "POST", "/api/trade-logs", KEY, [])).status).toBe(400);

    const created = await send(env, "POST", "/api/portfolio", KEY, { symbol: "CRUDEOIL", entryPrice: 120, quantity: 1, lotSize: 100 });
    expect(created.status).toBe(201);
    expect(typeof created.body?.id).toBe("string");
    const patched = await send(env, "PATCH", "/api/portfolio/seed-1", KEY, { exitPrice: 110 });
    expect(patched.status).toBe(200);
    expect(patched.body?.status).toBe("CLOSED");
    expect((await send(env, "DELETE", "/api/portfolio/seed-1", KEY)).body).toEqual({ ok: true });
    expect(JSON.stringify((await send(env, "GET", "/api/portfolio", KEY)).body)).not.toContain("seed-1");

    expect((await send(env, "POST", "/api/notify/topic", KEY, { topic: "new_topic_1" })).body).toEqual({ ok: true, topic: "new_topic_1" });
    expect((await send(env, "POST", "/api/notify/topic", KEY, { topic: "bad topic!" })).status).toBe(400);
    expect((await send(env, "GET", "/api/notify/topic", KEY)).body?.topic).toBe("new_topic_1");
    expect((await send(env, "DELETE", "/api/notify/topic", KEY)).body).toEqual({ ok: true });
    expect((await send(env, "GET", "/api/notify/topic", KEY)).body?.topic).toBeNull();

    const tracker = await send(env, "POST", "/api/trade-card/log", KEY);
    expect(tracker.status).toBe(200);
    expect(Array.isArray(tracker.body?.report)).toBe(true);
    expect(net).toEqual([]);
  });

  test("write routes outside the private list also refuse a missing or wrong key", async () => {
    const env = makeEnv();
    const writes: [string, string][] = [
      ["POST", "/api/notify/test"],
      ["POST", "/api/notify/check-matched"],
      ["POST", "/api/notify/check-now"],
      ["POST", "/api/news/refresh"],
      ["PATCH", "/api/portfolio/seed-1"],
      ["DELETE", "/api/portfolio/seed-1"],
      ["PUT", "/api/candles"],
      ["POST", "/api/a-route-that-does-not-exist"],
    ];
    for (const [method, path] of writes) {
      for (const key of [undefined, WRONG]) {
        ops = [];
        const r = await send(env, method, path, key, { exitPrice: 1 });
        expect(r.status, `${method} ${path}`).toBe(401);
        expect(ops, `${method} ${path}`).toEqual([]);
      }
    }
    // The id route has no read: GET, HEAD and OPTIONS get 405 and read nothing.
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      ops = [];
      const r = await send(env, method, "/api/portfolio/seed-1");
      expect(r.status, method).toBe(405);
      expect(ops, method).toEqual([]);
    }
    expect(net).toEqual([]);
    expect(store.get("portfolio_trades")).toContain("seed-1");
  });

  test("no other spelling of a private path gets past the guard", async () => {
    const env = makeEnv();
    // Spellings the URL parser turns into the private path itself: refused like the path.
    for (const path of ["/api/./trade-logs", "/api/radar/../trade-logs", "/api/%2e/ledger", "/x/../api/missed-move", "/api/radar?x=1", "/api/trade-card/log?months=24"]) {
      ops = [];
      const r = await send(env, "GET", path);
      expect(r.status, path).toBe(401);
      expect(ops, path).toEqual([]);
    }
    // Spellings that match no route: 404 from the router, nothing read.
    for (const path of ["/api/trade-logs/", "/api/Trade-Logs", "/api/trade%2Dlogs", "/api/radar/", "/api/missed-move/x", "/api/trade-card/log/", "/api/ledger%00"]) {
      ops = [];
      const r = await send(env, "GET", path);
      expect(r.status, path).toBe(404);
      expect(ops, path).toEqual([]);
      expect(r.text, path).not.toContain(MARK);
    }
    // Outside /api/ entirely: the static app page, never the API.
    for (const path of ["/API/trade-logs", "//api/trade-logs", "/apiradar"]) {
      ops = [];
      const r = await send(env, "GET", path);
      expect(r.status, path).toBe(200);
      expect(r.text, path).toContain("<!doctype html>");
      expect(ops, path).toEqual([]);
    }
    expect(assets.length).toBeGreaterThan(0);
  });
});

describe("routes that stay open", () => {
  test("market data answers the same with no key, a wrong key and the right key", async () => {
    const env = makeEnv();
    for (const path of ["/api/market-status", "/api/candles?symbol=CRUDEOIL&tf=5m", "/api/prices", "/api/signals", "/api/options/CRUDEOIL", "/api/depth/CRUDEOIL", "/api/oi-buildup?symbol=CRUDEOIL"]) {
      const answers: number[] = [];
      for (const key of [undefined, WRONG, KEY]) {
        const r = await send(env, "GET", path, key);
        expect(r.status, path).not.toBe(401);
        expect(r.body?.needsKey, path).toBeUndefined();
        answers.push(r.status);
      }
      expect(new Set(answers).size, path).toBe(1);
    }
    for (const method of ["GET", "HEAD", "OPTIONS"]) expect((await send(env, method, "/api/market-status")).status, method).toBe(200);
  });

  test("auth-status says whether the key is accepted and never echoes it", async () => {
    const env = makeEnv();
    expect((await send(env, "GET", "/api/auth-status")).body).toEqual({ keyConfigured: true, keyAccepted: false });
    expect((await send(env, "GET", "/api/auth-status", WRONG)).body).toEqual({ keyConfigured: true, keyAccepted: false });
    const ok = await send(env, "GET", "/api/auth-status", KEY);
    expect(ok.body).toEqual({ keyConfigured: true, keyAccepted: true });
    expect(ok.text).not.toContain(KEY);
  });

  test("with no APP_ACCESS_KEY set nothing is enforced (fail-open by design, unchanged), but HEAD and OPTIONS still get no records", async () => {
    const env = makeEnv(null);
    expect((await send(env, "GET", "/api/auth-status")).body).toEqual({ keyConfigured: false, keyAccepted: false });
    expect((await send(env, "GET", "/api/radar")).text).toContain(MARK);
    expect((await send(env, "GET", "/api/trade-card/log")).text).toContain(MARK);
    for (const path of PRIVATE) {
      for (const method of ["HEAD", "OPTIONS"]) {
        const r = await send(env, method, path);
        expect(r.status, `${method} ${path}`).toBe(405);
        expect(r.text, `${method} ${path}`).not.toContain(MARK);
      }
    }
  });
});
