# Ai Happy reality audit: every losing CALL (23 Dec 2026)

Companion to [reality-audit.md](reality-audit.md). The approved setting (Crude CALL, EMA momentum on 4-hour candles, stop 1 ATR, target 1.5R, stop to cost at 1R, out 15 min before the close) replayed on 2017–2026 by the **independent** re-implementation, which matched the harness trade for trade (186 of 186). Option prices are **modelled** (Black-76); no MCX option history exists. One lot, after the spread and every MCX charge. No prices are shown.

Columns: **Signal** = the 4-hour candle close (IST) · **Exit** = stop, breakeven (stop moved to cost after 1R), target or eod (closed 15 min before the bell) · **Best R / Worst R** = the furthest the futures went for / against the trade, in units of its risk · **1h regime** = the 1-hour trend read when the signal closed · **Daily** = the daily trend the rule allows (up or flat) · **IV rank** = the day's modelled volatility against the previous 120 days (0–100) · **ATRs past EMA20** = how stretched the entry was · **EIA in trade** = a weekly EIA report came out while the trade was open.

Reasons, checked in this order: costs turned a gain into a loss → stopped within 15 min → reached 1R then came back to cost → went 0.5–1R then reversed to the stop → never went 0.5R and stopped → day end with price flat/up (time decay) → day end with price down but stop not hit.

The condition table at the end is **descriptive only**. Turning any row into a new filter would be fitting to the same data (2023–26 included), which the audit rules forbid.

Source: workflow "Ai Happy reality audit", run 51216721192, job "audit (CRUDEOIL, reality)", section E.

| # | Date | Signal | Period | Exit | Held | Best R | Worst R | Net ₹ | 1h regime | Daily | IV rank | ATRs past EMA20 | EIA in trade | Reason |
|---:|---|---|---|---|---|---:|---:|---:|---|---|---:|---:|---|---|
| 1 | 2017-02-02 | 13:00 | 2017–20 | breakeven | 7h55 | 1.17 | 0.23 | -307 | bull | flat | — | 1.08 |  | Reached 1R, came back to entry (theta + costs lost) |
| 2 | 2017-02-14 | 21:00 | 2017–20 | eod | 2h45 | 0.06 | 0.96 | -1,203 | bull | flat | — | 0.63 |  | Day end: price drifted down, stop not hit |
| 3 | 2017-02-17 | 13:00 | 2017–20 | stop | 3h30 | 0.06 | 1.09 | -1,863 | bull | flat | — | 0.68 |  | Never went 0.5R our way, stopped |
| 4 | 2017-02-20 | 13:00 | 2017–20 | eod | 10h00 | 0.61 | 0.08 | -325 | sideways | flat | — | 0.81 |  | Day end: price drifted down, stop not hit |
| 5 | 2017-02-27 | 13:00 | 2017–20 | eod | 10h45 | 0.57 | 0.53 | -922 | sideways | flat | — | 0.68 |  | Day end: price drifted down, stop not hit |
| 6 | 2017-04-17 | 21:00 | 2017–20 | stop | 0h35 | 0 | 1.05 | -1,324 | bull | flat | 46 | 0.78 |  | Never went 0.5R our way, stopped |
| 7 | 2017-08-02 | 21:00 | 2017–20 | eod | 2h20 | 0.15 | 0.32 | -493 | sideways | up | 58 | 0.79 |  | Day end: price drifted down, stop not hit |
| 8 | 2017-08-04 | 21:00 | 2017–20 | eod | 2h20 | 0.26 | 0.4 | -633 | sideways | up | 48 | 0.47 |  | Day end: price drifted down, stop not hit |
| 9 | 2017-08-08 | 13:00 | 2017–20 | stop | 6h00 | 0.46 | 1.1 | -2,165 | sideways | up | 68 | 0.61 |  | Never went 0.5R our way, stopped |
| 10 | 2017-08-08 | 21:00 | 2017–20 | eod | 2h20 | 0.07 | 0.85 | -1,130 | sideways | up | 68 | 0.46 |  | Day end: price drifted down, stop not hit |
| 11 | 2017-08-10 | 13:00 | 2017–20 | stop | 7h45 | 0.76 | 1.32 | -1,776 | sideways | up | 46 | 1 |  | Went 0.5–1R our way, then reversed to the stop |
| 12 | 2017-09-21 | 21:00 | 2017–20 | eod | 2h20 | 0.09 | 0.47 | -321 | sideways | up | 30 | 1.02 |  | Day end: price drifted down, stop not hit |
| 13 | 2017-10-13 | 13:00 | 2017–20 | eod | 10h20 | 0.95 | 0.43 | -731 | sideways | up | 16 | 1.12 |  | Day end: price drifted down, stop not hit |
| 14 | 2017-10-23 | 13:00 | 2017–20 | eod | 10h20 | 0.25 | 0.88 | -1,240 | sideways | up | 38 | 1.02 |  | Day end: price drifted down, stop not hit |
| 15 | 2017-12-01 | 21:00 | 2017–20 | eod | 2h45 | 0.34 | 0.88 | -1,825 | bull | up | 34 | 1.52 |  | Day end: price drifted down, stop not hit |
| 16 | 2018-04-26 | 17:00 | 2017–20 | stop | 4h10 | 0.33 | 1.03 | -2,582 | sideways | up | 83 | 0.7 |  | Never went 0.5R our way, stopped |
| 17 | 2018-05-14 | 21:00 | 2017–20 | eod | 2h20 | 0.41 | 0.1 | -553 | bull | up | 96 | 0.5 |  | Day end: price drifted down, stop not hit |
| 18 | 2018-05-18 | 13:00 | 2017–20 | eod | 10h20 | 0.17 | 0.96 | -1,304 | sideways | up | 22 | 0.59 |  | Day end: price drifted down, stop not hit |
| 19 | 2018-07-10 | 13:00 | 2017–20 | eod | 10h20 | 0.59 | 0.65 | -2,116 | sideways | up | 82 | 0.84 |  | Day end: price drifted down, stop not hit |
| 20 | 2018-09-17 | 17:00 | 2017–20 | stop | 4h20 | 0.24 | 1.16 | -2,578 | bull | up | 51 | 0.62 |  | Never went 0.5R our way, stopped |
| 21 | 2018-09-18 | 17:00 | 2017–20 | eod | 6h20 | 0.8 | 0.6 | -1,160 | bull | up | 42 | 0.92 |  | Day end: price drifted down, stop not hit |
| 22 | 2018-09-27 | 13:00 | 2017–20 | stop | 6h25 | 0.1 | 1.14 | -2,451 | sideways | up | 51 | 1.34 |  | Never went 0.5R our way, stopped |
| 23 | 2019-01-23 | 13:00 | 2017–20 | stop | 9h00 | 0.57 | 1.05 | -3,166 | bull | flat | 60 | 0.56 | yes | Went 0.5–1R our way, then reversed to the stop |
| 24 | 2019-02-05 | 13:00 | 2017–20 | stop | 5h45 | 0.54 | 1.01 | -2,816 | bull | flat | 58 | 0.66 |  | Went 0.5–1R our way, then reversed to the stop |
| 25 | 2019-03-29 | 17:00 | 2017–20 | breakeven | 2h45 | 1.06 | 0.09 | -214 | bull | up | 10 | 1.18 |  | Reached 1R, came back to entry (theta + costs lost) |
| 26 | 2019-04-17 | 13:00 | 2017–20 | stop | 7h05 | 0.15 | 1.06 | -2,198 | bull | up | 4 | 1.55 | yes | Never went 0.5R our way, stopped |
| 27 | 2019-04-22 | 13:00 | 2017–20 | eod | 10h20 | 0.41 | 0.73 | -503 | bull | up | 27 | 2.85 |  | Day end: price drifted down, stop not hit |
| 28 | 2019-05-20 | 13:00 | 2017–20 | stop | 1h30 | 0.06 | 1.05 | -2,678 | bull | up | 37 | 1.51 |  | Never went 0.5R our way, stopped |
| 29 | 2019-05-20 | 21:00 | 2017–20 | eod | 2h20 | 0.11 | 0.78 | -1,898 | sideways | up | 37 | 0.66 |  | Day end: price drifted down, stop not hit |
| 30 | 2019-05-21 | 13:00 | 2017–20 | eod | 10h20 | 0.41 | 0.89 | -1,434 | sideways | up | 32 | 0.96 |  | Day end: price drifted down, stop not hit |
| 31 | 2019-07-02 | 13:00 | 2017–20 | stop | 5h15 | 0.09 | 1.09 | -2,676 | sideways | flat | 49 | 0.49 |  | Never went 0.5R our way, stopped |
| 32 | 2019-07-09 | 17:00 | 2017–20 | eod | 6h20 | 0.12 | 0.93 | -1,444 | bull | flat | 58 | 0.7 |  | Day end: price drifted down, stop not hit |
| 33 | 2019-09-19 | 17:00 | 2017–20 | eod | 6h20 | 0.23 | 0.96 | -4,194 | sideways | up | 99 | 0.47 |  | Day end: price drifted down, stop not hit |
| 34 | 2019-11-11 | 21:00 | 2017–20 | eod | 2h45 | 0.08 | 0.56 | -1,153 | sideways | up | 23 | 0.85 |  | Day end: price drifted down, stop not hit |
| 35 | 2019-11-12 | 17:00 | 2017–20 | eod | 6h45 | 0.51 | 0.8 | -549 | sideways | up | 17 | 0.63 |  | Day end: price drifted down, stop not hit |
| 36 | 2020-01-02 | 13:00 | 2017–20 | eod | 10h45 | 0.23 | 0.95 | -2,229 | bull | up | 74 | 4.35 |  | Day end: price drifted down, stop not hit |
| 37 | 2020-07-07 | 21:00 | 2017–20 | eod | 2h20 | 0.18 | 0.28 | -266 | sideways | up | 15 | 0.87 |  | Day end: price flat/up, premium decayed |
| 38 | 2020-07-15 | 17:00 | 2017–20 | stop | 1h40 | 0.11 | 1.04 | -1,953 | sideways | up | 26 | 0.94 |  | Never went 0.5R our way, stopped |
| 39 | 2020-08-06 | 21:00 | 2017–20 | eod | 2h20 | 0.6 | 0.22 | -542 | bull | up | 18 | 0.63 |  | Day end: price drifted down, stop not hit |
| 40 | 2020-08-12 | 21:00 | 2017–20 | eod | 2h20 | 0.07 | 0.47 | -271 | sideways | up | 11 | 0.8 |  | Day end: price flat/up, premium decayed |
| 41 | 2020-08-31 | 13:00 | 2017–20 | stop | 9h40 | 0.55 | 1.01 | -2,003 | sideways | up | 0 | 0.73 |  | Went 0.5–1R our way, then reversed to the stop |
| 42 | 2020-09-28 | 21:00 | 2017–20 | eod | 2h20 | 0.32 | 0.12 | -221 | bull | flat | 43 | 0.56 |  | Day end: price drifted down, stop not hit |
| 43 | 2020-10-14 | 21:00 | 2017–20 | eod | 2h20 | 0.16 | 0.27 | -131 | sideways | flat | 25 | 1.17 |  | Day end: price flat/up, premium decayed |
| 44 | 2020-10-20 | 17:00 | 2017–20 | stop | 1h45 | 0.04 | 1.08 | -2,257 | sideways | up | 19 | 0.54 |  | Never went 0.5R our way, stopped |
| 45 | 2020-11-19 | 21:00 | 2017–20 | eod | 2h45 | 0.26 | 0.21 | -504 | sideways | up | 67 | 0.34 |  | Day end: price drifted down, stop not hit |
| 46 | 2020-12-30 | 13:00 | 2017–20 | stop | 6h40 | 0.15 | 1.04 | -2,327 | sideways | up | 13 | 0.66 |  | Never went 0.5R our way, stopped |
| 47 | 2021-01-04 | 13:00 | 2021–22 | stop | 2h10 | 0.46 | 1.06 | -2,458 | bull | up | 6 | 2.14 |  | Never went 0.5R our way, stopped |
| 48 | 2021-01-26 | 17:00 | 2021–22 | stop | 3h50 | 0.14 | 1.04 | -2,402 | sideways | up | 14 | 0.71 |  | Never went 0.5R our way, stopped |
| 49 | 2021-02-22 | 21:00 | 2021–22 | eod | 2h45 | 0.04 | 0.33 | -1,159 | sideways | up | 53 | 1.3 |  | Day end: price drifted down, stop not hit |
| 50 | 2021-03-01 | 13:00 | 2021–22 | stop | 6h10 | 0.05 | 1.01 | -3,519 | sideways | up | 66 | 0.68 |  | Never went 0.5R our way, stopped |
| 51 | 2021-05-10 | 13:00 | 2021–22 | stop | 6h35 | 0.44 | 1.19 | -2,812 | sideways | up | 29 | 0.43 |  | Never went 0.5R our way, stopped |
| 52 | 2021-05-27 | 21:00 | 2021–22 | eod | 2h20 | 0.11 | 0.12 | -148 | bull | up | 33 | 1.36 |  | Small gain, costs made it a loss |
| 53 | 2021-06-18 | 21:00 | 2021–22 | eod | 2h20 | 0.15 | 0.51 | -1,670 | sideways | up | 1 | 0.7 |  | Day end: price drifted down, stop not hit |
| 54 | 2021-06-30 | 17:00 | 2021–22 | stop | 3h35 | 0.32 | 1.19 | -3,102 | sideways | up | 1 | 0.93 | yes | Never went 0.5R our way, stopped |
| 55 | 2021-07-09 | 21:00 | 2021–22 | eod | 2h20 | 0.06 | 0.43 | -1,073 | sideways | up | 67 | 1.03 |  | Day end: price drifted down, stop not hit |
| 56 | 2021-09-09 | 17:00 | 2021–22 | stop | 1h05 | 0.08 | 1.2 | -2,921 | sideways | flat | 32 | 0.97 |  | Never went 0.5R our way, stopped |
| 57 | 2021-09-29 | 17:00 | 2021–22 | breakeven | 6h15 | 1.08 | 0.32 | -434 | bull | up | 41 | 0.74 | yes | Reached 1R, came back to entry (theta + costs lost) |
| 58 | 2021-09-30 | 21:00 | 2021–22 | eod | 2h20 | 0.79 | 0.44 | -1,849 | bull | up | 53 | 0.82 |  | Day end: price drifted down, stop not hit |
| 59 | 2021-10-07 | 21:00 | 2021–22 | eod | 2h20 | 0.25 | 0.22 | -339 | sideways | up | 74 | 1.06 |  | Day end: price drifted down, stop not hit |
| 60 | 2021-11-01 | 17:00 | 2021–22 | eod | 6h20 | 1.03 | 0.05 | -342 | sideways | up | 66 | 0.63 |  | Day end: price flat/up, premium decayed |
| 61 | 2022-01-03 | 13:00 | 2021–22 | stop | 5h50 | 0.35 | 1.03 | -5,511 | bull | flat | 83 | 3.61 |  | Never went 0.5R our way, stopped |
| 62 | 2022-02-10 | 17:00 | 2021–22 | stop | 2h35 | 0.09 | 1.35 | -4,853 | sideways | up | 53 | 0.76 |  | Never went 0.5R our way, stopped |
| 63 | 2022-02-24 | 13:00 | 2021–22 | breakeven | 7h15 | 1.17 | 0.75 | -1,101 | bull | up | 93 | 2.73 |  | Reached 1R, came back to entry (theta + costs lost) |
| 64 | 2022-03-25 | 21:00 | 2021–22 | eod | 2h20 | 0.34 | 0.22 | -1,547 | bull | up | 80 | 0.77 |  | Day end: price drifted down, stop not hit |
| 65 | 2022-05-12 | 21:00 | 2021–22 | eod | 2h20 | 0.1 | 0.55 | -4,734 | sideways | up | 67 | 0.8 |  | Day end: price drifted down, stop not hit |
| 66 | 2022-05-23 | 13:00 | 2021–22 | eod | 10h20 | 0.31 | 0.96 | -6,216 | sideways | up | 42 | 0.61 |  | Day end: price drifted down, stop not hit |
| 67 | 2022-05-26 | 21:00 | 2021–22 | eod | 2h20 | 0.36 | 0.14 | -1,189 | sideways | up | 29 | 1.98 |  | Day end: price drifted down, stop not hit |
| 68 | 2022-06-01 | 13:00 | 2021–22 | breakeven | 7h05 | 1.02 | 0.41 | -883 | bull | up | 10 | 0.72 | yes | Reached 1R, came back to entry (theta + costs lost) |
| 69 | 2022-10-12 | 17:00 | 2021–22 | stop | 1h30 | 0.17 | 1.03 | -5,330 | sideways | flat | 18 | 0.5 |  | Never went 0.5R our way, stopped |
| 70 | 2022-11-08 | 21:00 | 2021–22 | eod | 2h45 | 0.28 | 0.83 | -4,481 | sideways | flat | 5 | 0.63 |  | Day end: price drifted down, stop not hit |
| 71 | 2023-07-20 | 17:00 | 2023–26 | stop | 4h05 | 0.6 | 1.01 | -3,999 | bull | up | 31 | 0.49 |  | Went 0.5–1R our way, then reversed to the stop |
| 72 | 2023-09-20 | 21:00 | 2023–26 | eod | 2h20 | 0.25 | 0.55 | -1,348 | sideways | up | 8 | 0.45 |  | Day end: price drifted down, stop not hit |
| 73 | 2023-09-22 | 17:00 | 2023–26 | stop | 4h55 | 0.68 | 1.09 | -4,595 | sideways | up | 47 | 0.57 |  | Went 0.5–1R our way, then reversed to the stop |
| 74 | 2023-09-29 | 17:00 | 2023–26 | stop | 2h10 | 0.34 | 1.06 | -4,819 | bull | up | 48 | 0.9 |  | Never went 0.5R our way, stopped |
| 75 | 2024-01-23 | 21:00 | 2023–26 | eod | 2h45 | 0.46 | 0.58 | -2,865 | bull | flat | 45 | 1 |  | Day end: price drifted down, stop not hit |
| 76 | 2024-02-22 | 13:00 | 2023–26 | stop | 6h25 | 0.21 | 1.08 | -3,565 | bull | up | 4 | 0.93 |  | Never went 0.5R our way, stopped |
| 77 | 2024-03-08 | 13:00 | 2023–26 | stop | 3h30 | 0.46 | 1.17 | -3,829 | bull | up | 14 | 0.77 |  | Never went 0.5R our way, stopped |
| 78 | 2024-03-21 | 13:00 | 2023–26 | stop | 1h40 | 0.34 | 1 | -3,106 | bull | up | 3 | 0.51 |  | Never went 0.5R our way, stopped |
| 79 | 2024-03-25 | 21:00 | 2023–26 | eod | 2h20 | 0.23 | 0.34 | -1,133 | sideways | up | 5 | 1.09 |  | Day end: price drifted down, stop not hit |
| 80 | 2024-06-27 | 21:00 | 2023–26 | eod | 2h20 | 0.21 | 0.88 | -1,352 | sideways | up | 6 | 1.07 |  | Day end: price drifted down, stop not hit |
| 81 | 2024-07-12 | 13:00 | 2023–26 | stop | 8h40 | 0.58 | 1.15 | -3,742 | sideways | up | 23 | 1.09 |  | Went 0.5–1R our way, then reversed to the stop |
| 82 | 2025-07-11 | 21:00 | 2023–26 | eod | 2h20 | 0.2 | 0.2 | -62 | sideways | up | 22 | 1.04 |  | Small gain, costs made it a loss |
| 83 | 2026-01-20 | 21:00 | 2023–26 | eod | 2h45 | 0.03 | 0.62 | -781 | bull | up | 94 | 1.12 |  | Day end: price drifted down, stop not hit |
| 84 | 2026-01-21 | 17:00 | 2023–26 | eod | 6h45 | 0.6 | 0.42 | -173 | sideways | up | 93 | 0.83 | yes | Small gain, costs made it a loss |
| 85 | 2026-02-06 | 13:00 | 2023–26 | stop | 4h25 | 0.37 | 1.12 | -5,514 | bull | up | 99 | 0.66 |  | Never went 0.5R our way, stopped |
| 86 | 2026-02-10 | 17:00 | 2023–26 | eod | 6h45 | 0.18 | 0.6 | -3,342 | sideways | up | 95 | 0.63 |  | Day end: price drifted down, stop not hit |
| 87 | 2026-02-11 | 13:00 | 2023–26 | eod | 10h45 | 1.2 | 0.1 | -201 | sideways | up | 94 | 0.66 | yes | Day end: price flat/up, premium decayed |
| 88 | 2026-02-25 | 13:00 | 2023–26 | stop | 8h40 | 0.31 | 1.05 | -4,179 | sideways | up | 53 | 0.4 | yes | Never went 0.5R our way, stopped |
| 89 | 2026-02-27 | 17:00 | 2023–26 | breakeven | 4h05 | 1.23 | 0.17 | -413 | bull | up | 72 | 0.92 |  | Reached 1R, came back to entry (theta + costs lost) |
| 90 | 2026-03-19 | 17:00 | 2023–26 | eod | 6h20 | 0.99 | 0.39 | -4,871 | sideways | up | 92 | 0.51 |  | Day end: price drifted down, stop not hit |
| 91 | 2026-05-18 | 13:00 | 2023–26 | stop | 5h15 | 0.47 | 1.23 | -11,176 | sideways | up | 55 | 0.79 |  | Never went 0.5R our way, stopped |
| 92 | 2026-07-31 | 21:00 | 2023–26 | eod | 2h20 | 0.03 | 0.71 | -3,266 | sideways | flat | 71 | 0.66 |  | Day end: price drifted down, stop not hit |
| 93 | 2026-08-13 | 21:00 | 2023–26 | eod | 2h20 | 0.04 | 0.51 | -3,270 | bull | flat | 9 | 0.7 |  | Day end: price drifted down, stop not hit |
| 94 | 2026-10-13 | 21:00 | 2023–26 | eod | 2h20 | 0.33 | 0.2 | -1,211 | bull | up | 18 | 1.28 |  | Day end: price flat/up, premium decayed |
| 95 | 2026-10-21 | 13:00 | 2023–26 | breakeven | 4h50 | 1.08 | 0.08 | -852 | bull | up | 28 | 0.63 |  | Reached 1R, came back to entry (theta + costs lost) |
| 96 | 2026-10-22 | 13:00 | 2023–26 | eod | 10h20 | 0.27 | 0.82 | -744 | sideways | up | 33 | 1.09 |  | Day end: price flat/up, premium decayed |

| Reason | Losing CALLs | ₹ lost |
|---|---:|---:|
| Never went 0.5R our way, stopped | 28 | -96,148 |
| Day end: price drifted down, stop not hit | 44 | -75,112 |
| Went 0.5–1R our way, then reversed to the stop | 7 | -22,097 |
| Reached 1R, came back to entry (theta + costs lost) | 7 | -4,204 |
| Day end: price flat/up, premium decayed | 7 | -3,166 |
| Small gain, costs made it a loss | 3 | -383 |

| Condition, among ALL CALLs | Calls | Loss rate with / without | ₹ a call with / without |
|---|---:|---:|---:|
| Daily trend flat (allowed by the rule) | 32 | 59% / 50% | 187 / 622 |
| 1-hour market sideways | 120 | 48% / 58% | 525 / 589 |
| High IV rank (top 20%) | 23 | 57% / 51% | 1293 / 442 |
| Late entry (over 1.5 ATR past EMA20) | 14 | 64% / 51% | 803 / 527 |
| EIA report during the trade | 26 | 31% / 55% | 1780 / 347 |
| Signal at the 21:00 close (short day left) | 69 | 51% / 52% | 218 / 742 |
| Signal at the 13:00 close | 66 | 58% / 48% | 703 / 462 |
| Monday | 31 | 68% / 48% | -134 / 684 |
| Friday | 35 | 49% / 52% | 1253 / 384 |
| Under 3 days to expiry | 13 | 54% / 51% | 1011 / 513 |

These conditions are DESCRIBED, not tested: picking any of them as a new filter from this table would be fitting to the same data (2023–26 included) and is not a validated change.
