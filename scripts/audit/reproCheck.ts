// Reproducibility check (audit only): a fresh quant.ts run (its QJSON lines, in the file given as the first
// argument) against the committed results the app shows (quantFacts.ts). Every version is compared on its
// verdict, chosen setting, and 2017-20 / 2021-22 / 2023-26 calls and net. Prints counts and the differences.

import { readFileSync } from "node:fs";
import { QUANT, type QCell } from "../../frontend/src/utils/audit/quantFacts";

type Brief = { n: number; net: number; pf: number | null } | null;
interface Cell {
  id: string;
  tf: number;
  side: "CE" | "PE";
  v: "base" | "regime";
  p: { stopAtr: number; targetR: number } | null;
  train: Brief;
  val: Brief;
  oos: Brief;
  verdict: string;
}

const file = process.argv[2] ?? "quant.md";
const parts = new Map<number, string>();
for (const l of readFileSync(file, "utf8").split("\n")) {
  const mm = l.match(/^QJSON\|(\d+)\|(\d+)\|(.*)$/);
  if (mm) parts.set(Number(mm[1]), mm[3]);
}
const run = JSON.parse([...parts.keys()].sort((a, b) => a - b).map((k) => parts.get(k)).join("")) as { sym: "CRUDEOIL" | "NATURALGAS"; candles: number; cells: Cell[] };
const facts = QUANT[run.sym];
const eqTriple = (a: QCell[5], b: Brief) => (a === null ? b === null || b.n === 0 : !!b && a[0] === b.n && a[2] === Math.round(b.net));
const diffs: string[] = [];
let same = 0;
for (const c of run.cells) {
  const f = facts.cells.find((x) => x[0] === c.id && x[1] === c.tf && x[2] === c.side && x[3] === c.v);
  const why: string[] = [];
  if (!f) why.push("missing from the committed results");
  else {
    if (f[9] !== c.verdict) why.push(`verdict "${f[9]}" → "${c.verdict}"`);
    if (JSON.stringify(f[4]) !== JSON.stringify(c.p ? [c.p.stopAtr, c.p.targetR] : null)) why.push(`setting ${JSON.stringify(f[4])} → ${JSON.stringify(c.p)}`);
    if (!eqTriple(f[5], c.train)) why.push(`2017–20 ${JSON.stringify(f[5])} → ${c.train ? `[${c.train.n},${c.train.pf},${Math.round(c.train.net)}]` : "null"}`);
    if (!eqTriple(f[6], c.val)) why.push(`2021–22 ${JSON.stringify(f[6])} → ${c.val ? `[${c.val.n},${c.val.pf},${Math.round(c.val.net)}]` : "null"}`);
    const fo = f[7];
    if (fo === null ? !(c.oos === null || c.oos.n === 0) : !c.oos || fo[0] !== c.oos.n || fo[4] !== Math.round(c.oos.net)) why.push(`2023–26 ${JSON.stringify(fo)} → ${c.oos ? `[${c.oos.n},…,${Math.round(c.oos.net)}]` : "null"}`);
  }
  if (why.length) diffs.push(`${c.id} ${c.tf}m ${c.side} ${c.v}: ${why.join("; ")}`);
  else same++;
}
console.log(`## Reproducibility of the whole quant re-audit — ${run.sym}`);
console.log();
console.log(`A fresh run (${run.candles.toLocaleString("en-IN")} candles; committed run ${facts.candles.toLocaleString("en-IN")}): **${same} of ${run.cells.length} versions identical** to the committed results (verdict, setting, and calls and net in all three periods); ${diffs.length} different.`);
for (const d of diffs.slice(0, 60)) console.log(`- ${d}`);
if (diffs.length > 60) console.log(`- … ${diffs.length - 60} more`);
console.log();
