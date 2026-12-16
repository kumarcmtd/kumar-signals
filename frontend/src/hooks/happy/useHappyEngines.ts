// Keeps the main pages' engines running while Ai Happy is open, so their calls
// keep being made and recorded exactly as if each page were open -- Ai Happy
// then reads those calls from the shared trade log. The same hooks the pages
// themselves use, so nothing can drift.
//
// Not here because they already run without their page: Best Call (the
// app-wide alert engine), Ai Lite, Ai-Super Fast and Ai-Trust (the server).

import { useState } from "react";
import { useShootEngine } from "../engines/useShootEngine";
import { useTwentyEngine } from "../engines/useTwentyEngine";
import { useJournalWinRate, useTestV2Engine } from "../engines/useTestV2Engine";
import { readTodaySymbol, useTodayFocus } from "../useTodayFocus";

export function useHappyEngines(): void {
  const winRate = useJournalWinRate();
  useShootEngine(winRate);
  useTwentyEngine();
  useTestV2Engine(winRate);
  // Ai-Today follows the one market its page is set to.
  const [todaySym] = useState(readTodaySymbol);
  useTodayFocus(todaySym);
}
