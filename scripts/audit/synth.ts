// Made-up prices for testing the audit HARNESS only (does it run, are the
// numbers sane). Never a result: run.ts labels any synthetic run loudly.

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { mcxCloseMinutes } from "../../frontend/src/utils/mcxSession";
import type { Sym } from "./model";

const IST_MS = 5.5 * 3600_000;

/** A seeded random walk with trending and sideways spells, in MCX hours, for `days` weekdays from `fromIso`. */
export function synthBars(sym: Sym, fromIso: string, days: number, seed = Number(process.env.LAB_SYNTH_SEED ?? 7)): Bar[] {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  let price = sym === "CRUDEOIL" ? 6000 : 300;
  const vol = sym === "CRUDEOIL" ? 0.0018 : 0.0032;
  let drift = 0;
  const spell = Number(process.env.LAB_SYNTH_DRIFT ?? 0.6);
  const out: Bar[] = [];
  let d = new Date(fromIso);
  for (let n = 0; n < days; d = new Date(d.getTime() + 86_400_000)) {
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    n++;
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const close = mcxCloseMinutes(y, m, day);
    for (let min = 9 * 60; min < close; min += 5) {
      if (rnd() < 0.01) drift = (rnd() - 0.5) * vol * spell; // a new spell (0 = a pure random walk)
      const t = Date.UTC(y, m - 1, day) + min * 60_000 - IST_MS;
      const o = price;
      const c = o * Math.exp(drift + vol * gauss());
      const h = Math.max(o, c) * (1 + Math.abs(gauss()) * vol * 0.5);
      const l = Math.min(o, c) * (1 - Math.abs(gauss()) * vol * 0.5);
      out.push({ t, o, h, l, c, v: Math.round(500 + rnd() * 1500) });
      price = c;
    }
  }
  return out;
}
