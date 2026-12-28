// Under a chart drawn from marked candles: names the minutes that are missing from the bars shown.
import type { Candle } from "../types";
import { candleQuality, describeRows } from "../utils/candleQuality";

export function ExcludedRowsNote({ candles, tf }: { candles: readonly Candle[] | null | undefined; tf: string | number }) {
  const q = candleQuality(candles, tf);
  if (!q.bars) return null;
  return (
    <p className="mt-1 rounded-lg bg-amber-50 px-2 py-1 text-[10.5px] font-semibold text-amber-900">
      Drawn without {describeRows(q)}: the bars at those minutes are built from the rows that remained (or are absent). Nothing was repaired or filled in, so read those bars with care.
    </p>
  );
}
