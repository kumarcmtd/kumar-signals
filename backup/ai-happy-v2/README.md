# Ai Happy v2 — backup before the strategy audit (21 Dec 2026)

Copies of the Ai Happy decision engine exactly as it was deployed at commit
`d284328` ("Ai Happy: buy only on the chart's TRADE, copy only money-making
pages, cap the stop"), kept before the audit rebuild replaced it.

Saved as `.txt` so nothing here is compiled, linted or tested. The full
history is also in git:

    git show d284328:frontend/src/utils/happy/decide.ts

| File | Was |
|---|---|
| decide.ts.txt | `frontend/src/utils/happy/decide.ts` — BUY / GET READY / WAIT rules |
| votes.ts.txt | `frontend/src/utils/happy/votes.ts` — pages' votes weighted by record |
| useHappyMarket.ts.txt | `frontend/src/hooks/happy/useHappyMarket.ts` |
| HappyCard.tsx.txt | `frontend/src/components/happy/HappyCard.tsx` |
| HappyPanels.tsx.txt | `frontend/src/components/happy/HappyPanels.tsx` |
| AiHappy.tsx.txt | `frontend/src/pages/AiHappy.tsx` |
| happy.test.ts.txt | `frontend/src/__tests__/happy.test.ts` — its tests |

Why it was replaced: see `docs/strategy-audit.md` (the audit report) — the
pages it followed were never validated after costs, and its first three
live calls all hit their stop.
