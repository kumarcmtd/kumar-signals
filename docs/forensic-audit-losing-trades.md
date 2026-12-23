# Forensic audit: every losing trade, CALL and PUT apart (Crude Oil)

Companion to [forensic-audit.md](forensic-audit.md). GitHub run 51232007859 (`scripts/audit/forensic.ts`, job "CRUDEOIL, forensic"), 23 Dec 2026. One lot, after the spread and every MCX charge. **Option prices are MODELLED (Black-76)**: no MCX option history exists, so none of these are real fills. No losing trade or difficult period was removed.

Columns: entry time (IST) · how it ended · best move our way (R) · worst move against (R) · futures move at the exit (R) · sessions to the option expiry · IV rank at entry (past year, 0–1; – = under a year of history) · net ₹ · main cause · every cause that fits.

Cause rules, tried in order (the first that fits is the main cause): Gap (stop filled at a candle that opened beyond it) → Volatility shock (realized volatility during the trade ≥ 2× the priced volatility) → Expiry (≤ 2 sessions to expiry) → Trend reversal (went ≥ 0.5R our way, then lost) → False breakout (never 0.5R our way and stopped, or drifted 0.25R+ against us to the day end) → Poor timing (day-end exit, under 3 hours between entry and the forced exit) → Sideways (day end, futures within 0.25R) → Theta (day end, futures at or beyond entry our way, premium still lost) → Excessive premium (IV rank ≥ 0.8) → Wide spread / costs (spread and charges ≥ half the loss). SL slippage, IV contraction and late exit cannot happen in the base model; they are measured by stress runs in the main report.

## As recorded (the backtest the app showed: approximate expiry, yearly USDINR, instant fills) — CALL (approved side until withdrawn): 96 losers, −₹2,01,110

| Entry (IST) | Ended | Best R | Worst R | Move R | Sessions | IV rank | Net ₹ | Main cause | All causes |
|---|---|---:|---:|---:|---:|---:|---:|---|---|
| 2017-02-02 13:00 | cost (1R reached) | 1.17 | 0.23 | −0.12 | 10 | – | −307 | Trend reversal | Trend reversal |
| 2017-02-14 21:00 | day end | 0.06 | 0.96 | −0.47 | 2 | – | −1,203 | Expiry | Expiry, False breakout, Poor timing |
| 2017-02-17 13:00 | stop | 0.06 | 1.09 | −1.01 | 19 | – | −1,863 | False breakout | False breakout |
| 2017-02-20 13:00 | day end | 0.61 | 0.08 | −0.04 | 18 | – | −325 | Trend reversal | Trend reversal |
| 2017-02-27 13:00 | day end | 0.57 | 0.53 | −0.44 | 13 | – | −922 | Trend reversal | Trend reversal, False breakout |
| 2017-04-17 21:00 | stop | 0 | 1.05 | −1.03 | 21 | – | −1,324 | False breakout | False breakout |
| 2017-08-02 21:00 | day end | 0.15 | 0.32 | −0.22 | 10 | 0.6 | −493 | Poor timing | Poor timing, Sideways |
| 2017-08-04 21:00 | day end | 0.26 | 0.4 | −0.24 | 8 | 0.49 | −633 | Poor timing | Poor timing, Sideways |
| 2017-08-08 13:00 | stop | 0.46 | 1.1 | −0.94 | 6 | 0.73 | −2,165 | False breakout | False breakout |
| 2017-08-08 21:00 | day end | 0.07 | 0.85 | −0.55 | 6 | 0.73 | −1,130 | False breakout | False breakout, Poor timing |
| 2017-08-10 13:00 | stop | 0.76 | 1.32 | −1.13 | 4 | 0.5 | −1,776 | Trend reversal | Trend reversal |
| 2017-09-21 21:00 | day end | 0.09 | 0.47 | −0.12 | 17 | 0.38 | −321 | Poor timing | Poor timing, Sideways |
| 2017-10-13 13:00 | day end | 0.95 | 0.43 | −0.05 | 1 | 0.3 | −731 | Expiry | Expiry, Trend reversal |
| 2017-10-23 13:00 | day end | 0.25 | 0.88 | −0.51 | 18 | 0.48 | −1,240 | False breakout | False breakout |
| 2017-12-01 21:00 | day end | 0.34 | 0.88 | −0.86 | 10 | 0.33 | −1,825 | False breakout | False breakout, Poor timing |
| 2018-04-26 17:00 | stop | 0.33 | 1.03 | −1.03 | 14 | 0.68 | −2,582 | False breakout | False breakout |
| 2018-05-14 21:00 | day end | 0.41 | 0.1 | −0.04 | 2 | 0.96 | −553 | Expiry | Expiry, Poor timing, Sideways, Excessive premium |
| 2018-05-18 13:00 | day end | 0.17 | 0.96 | −0.21 | 20 | 0.15 | −1,304 | Sideways | Sideways |
| 2018-07-10 13:00 | day end | 0.59 | 0.65 | −0.51 | 4 | 0.89 | −2,116 | Trend reversal | Trend reversal, False breakout, Excessive premium |
| 2018-09-17 17:00 | stop | 0.24 | 1.16 | −1.07 | 21 | 0.62 | −2,578 | False breakout | False breakout |
| 2018-09-18 17:00 | day end | 0.8 | 0.6 | −0.31 | 20 | 0.56 | −1,160 | Trend reversal | Trend reversal, False breakout |
| 2018-09-27 13:00 | stop | 0.1 | 1.14 | −0.94 | 13 | 0.6 | −2,451 | False breakout | False breakout |
| 2019-01-23 13:00 | stop | 0.57 | 1.05 | −0.81 | 17 | 0.76 | −3,166 | Trend reversal | Trend reversal |
| 2019-02-05 13:00 | stop | 0.54 | 1.01 | −0.96 | 8 | 0.75 | −2,816 | Trend reversal | Trend reversal |
| 2019-03-29 17:00 | cost (1R reached) | 1.06 | 0.09 | 0.13 | 12 | 0.22 | −214 | Trend reversal | Trend reversal, Wide spread / costs |
| 2019-04-17 13:00 | stop | 0.15 | 1.06 | −0.84 | 21 | 0.1 | −2,198 | False breakout | False breakout |
| 2019-04-22 13:00 | day end | 0.41 | 0.73 | −0.05 | 18 | 0.45 | −503 | Sideways | Sideways |
| 2019-05-20 13:00 | stop | 0.06 | 1.05 | −0.91 | 19 | 0.49 | −2,678 | False breakout | False breakout |
| 2019-05-20 21:00 | day end | 0.11 | 0.78 | −0.55 | 19 | 0.49 | −1,898 | False breakout | False breakout, Poor timing |
| 2019-05-21 13:00 | day end | 0.41 | 0.89 | −0.44 | 18 | 0.42 | −1,434 | False breakout | False breakout |
| 2019-07-02 13:00 | stop | 0.09 | 1.09 | −1.09 | 10 | 0.52 | −2,676 | False breakout | False breakout |
| 2019-07-09 17:00 | day end | 0.12 | 0.93 | −0.33 | 5 | 0.59 | −1,444 | False breakout | False breakout |
| 2019-09-19 17:00 | day end | 0.23 | 0.96 | −0.79 | 19 | 0.98 | −4,194 | False breakout | False breakout, Excessive premium |
| 2019-11-11 21:00 | day end | 0.08 | 0.56 | −0.34 | 4 | 0.34 | −1,153 | False breakout | False breakout, Poor timing |
| 2019-11-12 17:00 | day end | 0.51 | 0.8 | −0.07 | 3 | 0.26 | −549 | Trend reversal | Trend reversal |
| 2020-01-02 13:00 | day end | 0.23 | 0.95 | −0.65 | 10 | 0.77 | −2,229 | False breakout | False breakout |
| 2020-07-07 21:00 | day end | 0.18 | 0.28 | 0 | 7 | 0.49 | −266 | Poor timing | Poor timing, Sideways, Theta, Wide spread / costs |
| 2020-07-15 17:00 | stop | 0.11 | 1.04 | −1.01 | 1 | 0.6 | −1,953 | Expiry | Expiry, False breakout |
| 2020-08-06 21:00 | day end | 0.6 | 0.22 | −0.05 | 6 | 0.52 | −542 | Trend reversal | Trend reversal, Poor timing |
| 2020-08-12 21:00 | day end | 0.07 | 0.47 | 0.02 | 2 | 0.44 | −271 | Expiry | Expiry, Poor timing, Sideways, Theta |
| 2020-08-31 13:00 | stop | 0.55 | 1.01 | −0.92 | 12 | 0.14 | −2,003 | Trend reversal | Trend reversal |
| 2020-09-28 21:00 | day end | 0.32 | 0.12 | −0.01 | 14 | 0.59 | −221 | Poor timing | Poor timing, Sideways, Wide spread / costs |
| 2020-10-14 21:00 | day end | 0.16 | 0.27 | 0.13 | 2 | 0.39 | −131 | Expiry | Expiry, Poor timing, Sideways, Theta, Wide spread / costs |
| 2020-10-20 17:00 | stop | 0.04 | 1.08 | −1.06 | 19 | 0.32 | −2,257 | False breakout | False breakout |
| 2020-11-19 21:00 | day end | 0.26 | 0.21 | −0.07 | 19 | 0.56 | −504 | Poor timing | Poor timing, Sideways |
| 2020-12-30 13:00 | stop | 0.15 | 1.04 | −0.99 | 12 | 0.11 | −2,327 | False breakout | False breakout |
| 2021-01-04 13:00 | stop | 0.46 | 1.06 | −0.94 | 9 | 0.06 | −2,458 | False breakout | False breakout |
| 2021-01-26 17:00 | stop | 0.14 | 1.04 | −0.74 | 15 | 0.08 | −2,402 | False breakout | False breakout |
| 2021-02-22 21:00 | day end | 0.04 | 0.33 | −0.21 | 16 | 0.38 | −1,159 | Poor timing | Poor timing, Sideways |
| 2021-03-01 13:00 | stop | 0.05 | 1.01 | −0.71 | 11 | 0.48 | −3,519 | False breakout | False breakout |
| 2021-05-10 13:00 | stop | 0.44 | 1.19 | −0.95 | 4 | 0.19 | −2,812 | False breakout | False breakout |
| 2021-05-27 21:00 | day end | 0.11 | 0.12 | −0.01 | 14 | 0.22 | −148 | Poor timing | Poor timing, Sideways, Wide spread / costs |
| 2021-06-18 21:00 | day end | 0.15 | 0.51 | −0.49 | 20 | 0 | −1,670 | False breakout | False breakout, Poor timing |
| 2021-06-30 17:00 | stop | 0.32 | 1.19 | −1.06 | 12 | 0 | −3,102 | False breakout | False breakout |
| 2021-07-09 21:00 | day end | 0.06 | 0.43 | −0.24 | 5 | 0.53 | −1,073 | Poor timing | Poor timing, Sideways |
| 2021-09-09 17:00 | stop | 0.08 | 1.2 | −0.98 | 5 | 0.17 | −2,921 | False breakout | False breakout |
| 2021-09-29 17:00 | cost (1R reached) | 1.08 | 0.32 | 0.12 | 12 | 0.23 | −434 | Trend reversal | Trend reversal |
| 2021-09-30 21:00 | day end | 0.79 | 0.44 | −0.38 | 11 | 0.32 | −1,849 | Trend reversal | Trend reversal, False breakout, Poor timing |
| 2021-10-07 21:00 | day end | 0.25 | 0.22 | −0.03 | 6 | 0.56 | −339 | Poor timing | Poor timing, Sideways, Wide spread / costs |
| 2021-11-01 17:00 | day end | 1.03 | 0.05 | 0.05 | 11 | 0.57 | −342 | Trend reversal | Trend reversal, Theta, Wide spread / costs |
| 2022-01-03 13:00 | stop | 0.35 | 1.03 | −0.94 | 9 | 0.86 | −5,511 | False breakout | False breakout, Excessive premium |
| 2022-02-10 17:00 | stop | 0.09 | 1.35 | −1.03 | 4 | 0.54 | −4,853 | False breakout | False breakout |
| 2022-02-24 13:00 | cost (1R reached) | 1.17 | 0.75 | −0.14 | 14 | 0.95 | −1,101 | Trend reversal | Trend reversal, Excessive premium |
| 2022-03-25 21:00 | day end | 0.34 | 0.22 | −0.1 | 15 | 0.9 | −1,547 | Poor timing | Poor timing, Sideways, Excessive premium |
| 2022-05-12 21:00 | day end | 0.1 | 0.55 | −0.58 | 2 | 0.84 | −4,734 | Expiry | Expiry, False breakout, Poor timing, Excessive premium |
| 2022-05-23 13:00 | day end | 0.31 | 0.96 | −0.52 | 18 | 0.7 | −6,216 | False breakout | False breakout |
| 2022-05-26 21:00 | day end | 0.36 | 0.14 | −0.01 | 15 | 0.6 | −1,189 | Poor timing | Poor timing, Sideways |
| 2022-06-01 13:00 | cost (1R reached) | 1.02 | 0.41 | −0.06 | 11 | 0.31 | −883 | Trend reversal | Trend reversal |
| 2022-10-12 17:00 | stop | 0.17 | 1.03 | −0.89 | 2 | 0.34 | −5,330 | Expiry | Expiry, False breakout |
| 2022-11-08 21:00 | day end | 0.28 | 0.83 | −0.78 | 6 | 0.1 | −4,481 | False breakout | False breakout, Poor timing |
| 2023-07-20 17:00 | stop | 0.6 | 1.01 | −0.95 | 19 | 0.16 | −3,999 | Trend reversal | Trend reversal |
| 2023-09-20 21:00 | day end | 0.25 | 0.55 | −0.25 | 18 | 0.04 | −1,348 | Poor timing | Poor timing, Sideways |
| 2023-09-22 17:00 | stop | 0.68 | 1.09 | −1.05 | 16 | 0.22 | −4,595 | Trend reversal | Trend reversal |
| 2023-09-29 17:00 | stop | 0.34 | 1.06 | −0.94 | 11 | 0.24 | −4,819 | False breakout | False breakout |
| 2024-01-23 21:00 | day end | 0.46 | 0.58 | −0.52 | 18 | 0.39 | −2,865 | False breakout | False breakout, Poor timing |
| 2024-02-22 13:00 | stop | 0.21 | 1.08 | −0.95 | 16 | 0.02 | −3,565 | False breakout | False breakout |
| 2024-03-08 13:00 | stop | 0.46 | 1.17 | −1.15 | 5 | 0.23 | −3,829 | False breakout | False breakout |
| 2024-03-21 13:00 | stop | 0.34 | 1 | −0.7 | 18 | 0.04 | −3,106 | False breakout | False breakout |
| 2024-03-25 21:00 | day end | 0.23 | 0.34 | −0.16 | 16 | 0.05 | −1,133 | Poor timing | Poor timing, Sideways |
| 2024-06-27 21:00 | day end | 0.21 | 0.88 | −0.38 | 13 | 0.03 | −1,352 | False breakout | False breakout, Poor timing |
| 2024-07-12 13:00 | stop | 0.58 | 1.15 | −1.09 | 2 | 0.12 | −3,742 | Expiry | Expiry, Trend reversal |
| 2025-07-11 21:00 | day end | 0.2 | 0.2 | 0.07 | 3 | 0.19 | −62 | Poor timing | Poor timing, Sideways, Theta, Wide spread / costs |
| 2026-01-20 21:00 | day end | 0.03 | 0.62 | −0.12 | 19 | 0.84 | −781 | Poor timing | Poor timing, Sideways, Excessive premium |
| 2026-01-21 17:00 | day end | 0.6 | 0.42 | 0.24 | 18 | 0.82 | −173 | Trend reversal | Trend reversal, Theta, Excessive premium, Wide spread / costs |
| 2026-02-06 13:00 | stop | 0.37 | 1.12 | −0.91 | 6 | 0.91 | −5,514 | False breakout | False breakout, Excessive premium |
| 2026-02-10 17:00 | day end | 0.18 | 0.6 | −0.49 | 4 | 0.88 | −3,342 | False breakout | False breakout, Excessive premium |
| 2026-02-11 13:00 | day end | 1.2 | 0.1 | 0.36 | 3 | 0.88 | −201 | Trend reversal | Trend reversal, Theta, Excessive premium, Wide spread / costs |
| 2026-02-25 13:00 | stop | 0.31 | 1.05 | −1.02 | 13 | 0.47 | −4,179 | False breakout | False breakout |
| 2026-02-27 17:00 | cost (1R reached) | 1.23 | 0.17 | 0 | 11 | 0.62 | −413 | Trend reversal | Trend reversal, Wide spread / costs |
| 2026-03-19 17:00 | day end | 0.99 | 0.39 | −0.14 | 20 | 0.94 | −4,871 | Trend reversal | Trend reversal, Excessive premium |
| 2026-05-18 13:00 | stop | 0.47 | 1.23 | −1.23 | 21 | 0.74 | −11,176 | False breakout | False breakout |
| 2026-07-31 21:00 | day end | 0.03 | 0.71 | −0.22 | 10 | 0.86 | −3,266 | Poor timing | Poor timing, Sideways, Excessive premium |
| 2026-08-13 21:00 | day end | 0.04 | 0.51 | −0.45 | 1 | 0.54 | −3,270 | Expiry | Expiry, False breakout, Poor timing |
| 2026-10-13 21:00 | day end | 0.33 | 0.2 | 0.04 | 3 | 0.42 | −1,211 | Poor timing | Poor timing, Sideways, Theta |
| 2026-10-21 13:00 | cost (1R reached) | 1.08 | 0.08 | −0.06 | 18 | 0.45 | −852 | Trend reversal | Trend reversal, Wide spread / costs |
| 2026-10-22 13:00 | day end | 0.27 | 0.82 | 0.17 | 17 | 0.47 | −744 | Sideways | Sideways, Theta, Wide spread / costs |

## As recorded (the backtest the app showed: approximate expiry, yearly USDINR, instant fills) — PUT (never approved): 87 losers, −₹2,34,948

| Entry (IST) | Ended | Best R | Worst R | Move R | Sessions | IV rank | Net ₹ | Main cause | All causes |
|---|---|---:|---:|---:|---:|---:|---:|---|---|
| 2017-03-07 13:00 | stop | 0.05 | 1.23 | −1.2 | 7 | – | −1,552 | False breakout | False breakout |
| 2017-03-08 13:00 | cost (1R reached) | 1.24 | 0.14 | 0.34 | 6 | – | −302 | Trend reversal | Trend reversal |
| 2017-03-17 21:00 | day end | 0.11 | 0.25 | −0.14 | 20 | – | −504 | Poor timing | Poor timing, Sideways |
| 2017-03-23 21:00 | day end | 0 | 0.51 | −0.36 | 16 | – | −818 | False breakout | False breakout, Poor timing |
| 2017-06-02 13:00 | day end | 0.99 | 0.83 | −0.53 | 10 | – | −1,909 | Trend reversal | Trend reversal, False breakout |
| 2017-06-26 17:00 | cost (1R reached) | 1.01 | 0.32 | 0.14 | 14 | – | −211 | Trend reversal | Trend reversal, Wide spread / costs |
| 2017-07-11 17:00 | stop | 0.12 | 1.02 | −0.91 | 3 | 0.84 | −1,960 | False breakout | False breakout, Excessive premium |
| 2018-03-13 21:00 | day end | 0.13 | 0.5 | 0.01 | 3 | 0.53 | −379 | Poor timing | Poor timing, Sideways, Theta |
| 2018-03-14 21:00 | day end | 0.28 | 0.87 | −0.62 | 2 | 0.67 | −1,285 | Expiry | Expiry, False breakout, Poor timing |
| 2018-06-11 13:00 | cost (1R reached) | 1.04 | 0.29 | 0 | 4 | 0.42 | −412 | Trend reversal | Trend reversal |
| 2018-06-19 17:00 | day end | 0.45 | 0.97 | −0.13 | 19 | 0.53 | −691 | Sideways | Sideways |
| 2018-06-21 17:00 | stop | 0.15 | 1.01 | −0.99 | 17 | 0.84 | −2,774 | False breakout | False breakout, Excessive premium |
| 2018-08-01 13:00 | cost (1R reached) | 1.01 | 0.23 | −0.09 | 11 | 0.45 | −375 | Trend reversal | Trend reversal |
| 2018-08-21 13:00 | stop | 0.21 | 1.04 | −0.99 | 18 | 0.87 | −2,445 | False breakout | False breakout, Excessive premium |
| 2018-11-20 21:00 | day end | 0.19 | 0.76 | 0.46 | 18 | 1 | −33 | Poor timing | Poor timing, Theta, Excessive premium, Wide spread / costs |
| 2018-11-30 17:00 | day end | 0.96 | 0.73 | −0.23 | 10 | 0.99 | −1,182 | Trend reversal | Trend reversal, Excessive premium |
| 2018-12-06 17:00 | day end | 0.82 | 0.59 | 0.14 | 6 | 0.99 | −493 | Trend reversal | Trend reversal, Theta, Excessive premium |
| 2018-12-11 13:00 | stop | 0.25 | 1.02 | −0.97 | 3 | 0.99 | −4,054 | False breakout | False breakout, Excessive premium |
| 2018-12-13 13:00 | stop | 0.83 | 1.04 | −0.61 | 1 | 0.98 | −4,686 | Expiry | Expiry, Trend reversal, Excessive premium |
| 2018-12-27 21:00 | day end | 0.64 | 0.46 | 0.04 | 14 | 0.94 | −163 | Trend reversal | Trend reversal, Poor timing, Theta, Excessive premium, Wide spread / costs |
| 2018-12-28 21:00 | stop | 0.14 | 1 | −0.98 | 13 | 0.96 | −3,395 | False breakout | False breakout, Excessive premium |
| 2018-12-31 21:00 | day end | 0.29 | 0.45 | −0.26 | 12 | 0.94 | −1,218 | False breakout | False breakout, Poor timing, Excessive premium |
| 2019-06-17 13:00 | day end | 0.63 | 0.29 | 0.26 | 21 | 0.8 | −4 | Trend reversal | Trend reversal, Theta, Wide spread / costs |
| 2019-08-27 21:00 | stop | 0.08 | 1.14 | −0.91 | 14 | 0.66 | −2,737 | False breakout | False breakout |
| 2019-10-15 17:00 | stop | 0.05 | 1.08 | −0.77 | 1 | 0.38 | −2,271 | Expiry | Expiry, False breakout |
| 2020-02-06 17:00 | cost (1R reached) | 1.07 | 0.21 | −0.03 | 6 | 0.91 | −454 | Trend reversal | Trend reversal, Excessive premium |
| 2020-03-25 17:00 | day end | 0.4 | 0.64 | −0.69 | 16 | 0.96 | −3,947 | False breakout | False breakout, Excessive premium |
| 2020-04-13 13:00 | day end | 0.38 | 0.56 | 0.2 | 3 | 0.91 | −1,371 | Sideways | Sideways, Theta, Excessive premium |
| 2020-10-01 21:00 | stop | 0.46 | 1.01 | −0.96 | 11 | 0.47 | −2,487 | False breakout | False breakout |
| 2021-04-12 13:00 | stop | 0.13 | 1.25 | −1.22 | 4 | 0.49 | −3,414 | False breakout | False breakout |
| 2021-08-06 21:00 | day end | 0.35 | 0.23 | −0.19 | 6 | 0.67 | −1,176 | Poor timing | Poor timing, Sideways |
| 2021-08-11 17:00 | stop | 0.77 | 1 | −0.99 | 3 | 0.81 | −4,367 | Trend reversal | Trend reversal, Excessive premium |
| 2021-12-15 13:00 | day end | 0.3 | 0.7 | −0.68 | 1 | 0.87 | −4,241 | Expiry | Expiry, False breakout, Excessive premium |
| 2021-12-17 21:00 | day end | 0.07 | 0.98 | −0.65 | 20 | 0.82 | −3,018 | False breakout | False breakout, Poor timing, Excessive premium |
| 2021-12-20 13:00 | cost (1R reached) | 1.03 | 0.34 | 0 | 19 | 0.81 | −390 | Trend reversal | Trend reversal, Excessive premium, Wide spread / costs |
| 2022-07-19 17:00 | stop | 0.37 | 1.12 | −1.12 | 20 | 0.85 | −9,386 | False breakout | False breakout, Excessive premium |
| 2022-07-21 17:00 | day end | 0.33 | 0.71 | −0.61 | 18 | 0.74 | −6,290 | False breakout | False breakout |
| 2022-07-22 17:00 | stop | 0.05 | 1.09 | −0.86 | 17 | 0.71 | −8,349 | False breakout | False breakout |
| 2022-08-01 21:00 | day end | 0.27 | 0.41 | −0.16 | 11 | 0.6 | −1,931 | Poor timing | Poor timing, Sideways |
| 2022-08-03 13:00 | stop | 0.34 | 1.03 | −0.91 | 9 | 0.71 | −7,930 | False breakout | False breakout |
| 2022-08-10 13:00 | stop | 0.88 | 1.05 | −1.03 | 4 | 0.64 | −8,019 | Trend reversal | Trend reversal |
| 2022-08-15 17:00 | day end | 0.39 | 0.98 | −0.73 | 1 | 0.58 | −6,215 | Expiry | Expiry, False breakout |
| 2022-09-06 17:00 | day end | 0.18 | 0.77 | 0.12 | 8 | 0.75 | −763 | Sideways | Sideways, Theta |
| 2022-09-15 21:00 | day end | 0.12 | 0.36 | −0.14 | 1 | 0.58 | −2,556 | Expiry | Expiry, Poor timing, Sideways |
| 2022-09-20 21:00 | day end | 0.21 | 0.41 | −0.37 | 18 | 0.65 | −2,937 | False breakout | False breakout, Poor timing |
| 2022-09-21 21:00 | day end | 0.13 | 0.63 | −0.4 | 17 | 0.53 | −3,518 | False breakout | False breakout, Poor timing |
| 2022-10-21 13:00 | day end | 0.79 | 0.89 | −0.24 | 18 | 0.36 | −2,224 | Trend reversal | Trend reversal |
| 2022-10-24 13:00 | stop | 0.63 | 1.04 | −0.99 | 17 | 0.4 | −6,346 | Trend reversal | Trend reversal |
| 2022-10-25 13:00 | stop | 0.68 | 1.17 | −0.81 | 16 | 0.38 | −6,311 | Trend reversal | Trend reversal |
| 2023-02-21 13:00 | day end | 0.66 | 0.86 | 0.03 | 17 | 0.09 | −1,485 | Trend reversal | Trend reversal, Theta |
| 2023-02-24 21:00 | stop | 0.06 | 1.2 | −0.91 | 14 | 0.08 | −4,482 | False breakout | False breakout |
| 2023-03-24 17:00 | stop | 0.18 | 1.1 | −0.92 | 15 | 0.64 | −5,786 | False breakout | False breakout |
| 2023-05-01 13:00 | cost (1R reached) | 1.16 | 0.03 | −0.01 | 11 | 0.18 | −588 | Trend reversal | Trend reversal |
| 2023-05-09 21:00 | stop | 0 | 1.17 | −0.78 | 5 | 0.27 | −4,059 | False breakout | False breakout |
| 2023-06-14 21:00 | day end | 0.37 | 0.37 | −0.04 | 2 | 0.34 | −802 | Expiry | Expiry, Poor timing, Sideways |
| 2023-06-26 17:00 | day end | 0.73 | 0.52 | −0.27 | 14 | 0.15 | −1,688 | Trend reversal | Trend reversal, False breakout |
| 2023-06-27 17:00 | stop | 0.39 | 1.08 | −1.06 | 13 | 0.26 | −4,263 | False breakout | False breakout |
| 2023-10-27 21:00 | stop | 0.04 | 1.13 | −1.12 | 14 | 0.72 | −5,403 | False breakout | False breakout |
| 2023-11-27 13:00 | stop | 0.93 | 1.04 | −0.78 | 14 | 0.46 | −4,626 | Trend reversal | Trend reversal |
| 2023-11-28 13:00 | stop | 0.25 | 1.27 | −1.19 | 13 | 0.54 | −4,846 | False breakout | False breakout |
| 2023-12-11 17:00 | day end | 0.01 | 0.98 | −0.96 | 4 | 0.76 | −5,047 | False breakout | False breakout |
| 2024-01-17 17:00 | stop | 0.37 | 1.02 | −1 | 22 | 0.66 | −4,816 | False breakout | False breakout |
| 2024-05-14 21:00 | day end | 0.31 | 0.37 | 0.16 | 2 | 0.06 | −96 | Expiry | Expiry, Poor timing, Sideways, Theta, Wide spread / costs |
| 2024-05-15 17:00 | cost (1R reached) | 1.13 | 0.86 | 0.17 | 1 | 0.07 | −452 | Expiry | Expiry, Trend reversal |
| 2024-05-21 17:00 | stop | 0.52 | 1.04 | −0.97 | 18 | 0.08 | −3,369 | Trend reversal | Trend reversal |
| 2024-05-22 13:00 | stop | 0.26 | 1 | −0.94 | 17 | 0.1 | −3,678 | False breakout | False breakout |
| 2024-08-28 17:00 | stop | 0.1 | 1 | −0.98 | 13 | 0.29 | −3,409 | False breakout | False breakout |
| 2024-08-30 21:00 | day end | 0.31 | 0.32 | 0.09 | 11 | 0.41 | −116 | Poor timing | Poor timing, Sideways, Theta, Wide spread / costs |
| 2024-09-30 17:00 | stop | 0.06 | 1.08 | −1 | 12 | 0.82 | −4,391 | False breakout | False breakout, Excessive premium |
| 2024-10-22 13:00 | stop | 0.18 | 1.06 | −1.01 | 18 | 0.57 | −4,176 | False breakout | False breakout |
| 2024-11-29 17:00 | stop | 0.18 | 1.14 | −0.93 | 11 | 0.56 | −3,423 | False breakout | False breakout |
| 2025-02-28 13:00 | day end | 0.81 | 0.48 | −0.02 | 10 | 0.26 | −1,110 | Trend reversal | Trend reversal |
| 2025-04-23 21:00 | day end | 0.13 | 0.7 | −0.02 | 17 | 0.69 | −337 | Poor timing | Poor timing, Sideways, Wide spread / costs |
| 2025-05-27 21:00 | day end | 0.21 | 0.53 | −0.29 | 14 | 0.64 | −983 | False breakout | False breakout, Poor timing |
| 2025-05-30 21:00 | day end | 0.52 | 0.58 | −0.37 | 11 | 0.5 | −1,899 | Trend reversal | Trend reversal, False breakout, Poor timing |
| 2025-07-21 21:00 | day end | 0.34 | 0.22 | −0.11 | 19 | 0.5 | −859 | Poor timing | Poor timing, Sideways |
| 2025-07-22 13:00 | day end | 0.75 | 0.41 | 0.27 | 18 | 0.45 | −15 | Trend reversal | Trend reversal, Theta, Wide spread / costs |
| 2025-08-27 13:00 | stop | 0.17 | 1.22 | −0.77 | 14 | 0.07 | −2,509 | False breakout | False breakout |
| 2025-09-11 21:00 | day end | 0.21 | 0.17 | −0.14 | 3 | 0.4 | −526 | Poor timing | Poor timing, Sideways |
| 2025-09-19 21:00 | day end | 0.42 | 0.12 | 0.04 | 19 | 0.17 | −217 | Poor timing | Poor timing, Sideways, Theta, Wide spread / costs |
| 2025-10-06 17:00 | day end | 0.83 | 0.51 | −0.15 | 8 | 0.5 | −634 | Trend reversal | Trend reversal |
| 2025-11-06 21:00 | day end | 0.26 | 0.49 | −0.08 | 6 | 0.4 | −888 | Poor timing | Poor timing, Sideways |
| 2025-11-07 21:00 | day end | 0.43 | 0.39 | 0.09 | 5 | 0.42 | −239 | Poor timing | Poor timing, Sideways, Theta, Wide spread / costs |
| 2025-11-25 21:00 | day end | 0.18 | 0.9 | −0.69 | 15 | 0.56 | −2,231 | False breakout | False breakout, Poor timing |
| 2026-06-10 21:00 | stop | 0.1 | 1.01 | −0.95 | 4 | 0.76 | −9,033 | False breakout | False breakout |
| 2026-06-11 17:00 | stop | 0.23 | 1 | −0.81 | 3 | 0.78 | −8,358 | False breakout | False breakout |
| 2026-12-09 17:00 | day end | 0.19 | 0.9 | 0.06 | 5 | 0.15 | −616 | Sideways | Sideways, Theta |

## Corrected and live-like (MCX expiry rule, smooth USDINR, entry 5 min late, exits at the next candle's open) — CALL (approved side until withdrawn): 99 losers, −₹2,06,130

| Entry (IST) | Ended | Best R | Worst R | Move R | Sessions | IV rank | Net ₹ | Main cause | All causes |
|---|---|---:|---:|---:|---:|---:|---:|---|---|
| 2017-02-02 13:05 | cost (1R reached) | 1.21 | 0.19 | −0.1 | 9 | – | −467 | Trend reversal | Trend reversal |
| 2017-02-20 13:05 | day end | 0.65 | 0.05 | 0 | 18 | – | −291 | Trend reversal | Trend reversal |
| 2017-02-23 17:05 | cost (1R reached) | 1.24 | 0.22 | 0.1 | 15 | – | −335 | Trend reversal | Trend reversal |
| 2017-02-27 13:05 | day end | 0.54 | 0.56 | −0.47 | 13 | – | −1,105 | Trend reversal | Trend reversal, False breakout |
| 2017-08-02 21:05 | day end | 0.22 | 0.25 | −0.15 | 11 | 0.6 | −366 | Poor timing | Poor timing, Sideways |
| 2017-08-04 21:05 | day end | 0.39 | 0.27 | −0.11 | 9 | 0.5 | −388 | Poor timing | Poor timing, Sideways |
| 2017-08-08 13:05 | stop | 0.46 | 1.1 | −0.79 | 7 | 0.73 | −1,762 | False breakout | False breakout |
| 2017-08-08 21:05 | day end | 0.06 | 0.81 | −0.51 | 7 | 0.73 | −895 | False breakout | False breakout, Poor timing |
| 2017-08-10 13:05 | stop | 0.9 | 1.18 | −1.13 | 5 | 0.5 | −1,877 | Trend reversal | Trend reversal |
| 2017-10-13 13:05 | day end | 0.83 | 0.55 | −0.16 | 2 | 0.3 | −930 | Expiry | Expiry, Trend reversal |
| 2017-10-16 13:05 | day end | 0.42 | 0.86 | −0.26 | 1 | 0.51 | −1,187 | Expiry | Expiry, False breakout |
| 2017-10-23 13:05 | day end | 0.25 | 0.87 | −0.5 | 17 | 0.49 | −1,245 | False breakout | False breakout |
| 2017-11-28 21:05 | day end | 0.1 | 0.87 | −0.08 | 12 | 0.24 | −336 | Poor timing | Poor timing, Sideways |
| 2017-12-01 21:05 | day end | 0.11 | 1.11 | −1.1 | 9 | 0.32 | −2,111 | False breakout | False breakout, Poor timing |
| 2017-12-18 13:05 | stop | 0.2 | 1.32 | −1.64 | 22 | 0 | −2,180 | False breakout | False breakout |
| 2018-04-26 17:05 | stop | 0.38 | 0.99 | −0.97 | 15 | 0.7 | −2,624 | False breakout | False breakout |
| 2018-05-14 17:05 | day end | 0.74 | 0.05 | 0.26 | 3 | 0.95 | −115 | Trend reversal | Trend reversal, Theta, Excessive premium, Wide spread / costs |
| 2018-05-16 17:05 | day end | 0.36 | 0.67 | 0.06 | 1 | 0.18 | −468 | Expiry | Expiry, Sideways, Theta |
| 2018-05-18 13:05 | day end | 0.18 | 0.94 | −0.19 | 20 | 0.16 | −1,179 | Sideways | Sideways |
| 2018-07-10 13:05 | day end | 0.67 | 0.57 | −0.42 | 5 | 0.92 | −1,843 | Trend reversal | Trend reversal, False breakout, Excessive premium |
| 2018-09-18 17:05 | day end | 0.87 | 0.53 | −0.24 | 21 | 0.58 | −1,022 | Trend reversal | Trend reversal |
| 2018-09-27 13:05 | stop | 0.13 | 1.1 | −0.94 | 14 | 0.63 | −2,501 | False breakout | False breakout |
| 2018-10-10 17:05 | stop | 0.06 | 1.05 | −0.92 | 5 | 0.67 | −2,488 | False breakout | False breakout |
| 2019-02-05 13:05 | stop | 0.54 | 1.01 | −1.03 | 7 | 0.75 | −2,761 | Trend reversal | Trend reversal |
| 2019-02-28 21:05 | day end | 0.07 | 0.61 | −0.39 | 11 | 0.43 | −852 | False breakout | False breakout, Poor timing |
| 2019-04-17 13:05 | stop | 0.2 | 1.01 | −0.63 | 21 | 0.1 | −1,664 | False breakout | False breakout |
| 2019-04-22 13:05 | day end | 0.45 | 0.69 | −0.01 | 18 | 0.47 | −429 | Sideways | Sideways |
| 2019-05-20 13:05 | stop | 0.01 | 1.05 | −0.86 | 20 | 0.49 | −2,405 | False breakout | False breakout |
| 2019-05-20 21:05 | day end | 0.13 | 0.68 | −0.45 | 20 | 0.49 | −1,568 | False breakout | False breakout, Poor timing |
| 2019-05-21 13:05 | day end | 0.41 | 0.89 | −0.43 | 19 | 0.42 | −1,380 | False breakout | False breakout |
| 2019-07-02 13:05 | stop | 0.12 | 1.06 | −1.12 | 11 | 0.52 | −2,826 | False breakout | False breakout |
| 2019-07-09 17:05 | day end | 0.22 | 0.83 | −0.23 | 6 | 0.59 | −1,172 | Sideways | Sideways |
| 2019-09-19 17:05 | day end | 0.29 | 0.91 | −0.73 | 20 | 0.99 | −3,986 | False breakout | False breakout, Excessive premium |
| 2019-11-11 21:05 | day end | 0.08 | 0.57 | −0.34 | 4 | 0.34 | −1,086 | False breakout | False breakout, Poor timing |
| 2019-11-12 17:05 | day end | 0.57 | 0.74 | −0.01 | 3 | 0.26 | −398 | Trend reversal | Trend reversal |
| 2020-01-08 13:05 | stop | 0.13 | 1.02 | −1.21 | 5 | 0.91 | −3,035 | False breakout | False breakout, Excessive premium |
| 2020-07-15 17:05 | stop | 0.12 | 1.02 | −0.94 | 1 | 0.61 | −2,874 | Expiry | Expiry, False breakout |
| 2020-08-06 21:05 | day end | 0.54 | 0.29 | −0.12 | 7 | 0.52 | −737 | Trend reversal | Trend reversal, Poor timing |
| 2020-08-12 21:05 | day end | 0.11 | 0.38 | 0.11 | 3 | 0.44 | −56 | Poor timing | Poor timing, Sideways, Theta, Wide spread / costs |
| 2020-08-31 13:05 | stop | 0.56 | 1 | −1.08 | 13 | 0.14 | −1,902 | Trend reversal | Trend reversal |
| 2020-09-28 21:05 | day end | 0.4 | 0.04 | 0.07 | 13 | 0.6 | −10 | Poor timing | Poor timing, Sideways, Theta, Wide spread / costs |
| 2020-10-14 21:05 | day end | 0.03 | 0.4 | 0 | 1 | 0.39 | −443 | Expiry | Expiry, Poor timing, Sideways, Theta |
| 2020-10-20 17:05 | stop | 0.16 | 0.96 | −0.74 | 20 | 0.33 | −2,077 | False breakout | False breakout |
| 2020-11-19 21:05 | day end | 0.18 | 0.29 | −0.15 | 19 | 0.57 | −729 | Poor timing | Poor timing, Sideways |
| 2020-12-30 13:05 | stop | 0.17 | 1.01 | −0.94 | 11 | 0.11 | −2,230 | False breakout | False breakout |
| 2021-01-04 13:05 | stop | 0.55 | 0.96 | −0.97 | 8 | 0.06 | −2,155 | Trend reversal | Trend reversal |
| 2021-01-26 17:05 | stop | 0.27 | 0.9 | −0.69 | 16 | 0.08 | −1,527 | False breakout | False breakout |
| 2021-02-22 21:05 | day end | 0.12 | 0.26 | −0.14 | 17 | 0.38 | −976 | Poor timing | Poor timing, Sideways |
| 2021-03-01 13:05 | stop | 0.14 | 0.92 | −0.68 | 12 | 0.48 | −2,446 | False breakout | False breakout |
| 2021-05-10 13:05 | stop | 0.27 | 1.36 | −1.26 | 5 | 0.19 | −3,218 | False breakout | False breakout |
| 2021-05-27 21:05 | day end | 0.11 | 0.12 | −0.01 | 15 | 0.22 | −147 | Poor timing | Poor timing, Sideways, Wide spread / costs |
| 2021-06-18 21:05 | day end | 0.05 | 0.61 | −0.58 | 19 | 0 | −1,981 | False breakout | False breakout, Poor timing |
| 2021-06-30 17:05 | stop | 0.36 | 1.16 | −0.73 | 11 | 0 | −3,161 | False breakout | False breakout |
| 2021-07-09 21:05 | day end | 0.02 | 0.46 | −0.27 | 4 | 0.53 | −1,212 | False breakout | False breakout, Poor timing |
| 2021-09-09 17:05 | stop | 0.13 | 1.15 | −0.86 | 5 | 0.17 | −2,385 | False breakout | False breakout |
| 2021-09-30 21:05 | day end | 1.04 | 0.19 | −0.12 | 11 | 0.33 | −879 | Trend reversal | Trend reversal, Poor timing |
| 2021-11-01 17:05 | day end | 0.98 | 0.02 | 0 | 11 | 0.56 | −558 | Trend reversal | Trend reversal, Theta |
| 2022-01-03 13:05 | stop | 0.42 | 1.16 | −1.21 | 9 | 0.37 | −4,453 | False breakout | False breakout |
| 2022-01-11 13:05 | cost (1R reached) | 1.15 | 0.07 | 0.08 | 3 | 0.56 | −518 | Trend reversal | Trend reversal |
| 2022-02-10 17:05 | stop | 0.13 | 1.31 | −1.07 | 4 | 0.55 | −4,335 | False breakout | False breakout |
| 2022-02-24 13:05 | cost (1R reached) | 1.34 | 0.58 | −0.03 | 15 | 0.95 | −904 | Trend reversal | Trend reversal, Excessive premium |
| 2022-03-25 21:05 | day end | 0.2 | 0.35 | −0.24 | 14 | 0.9 | −3,202 | Poor timing | Poor timing, Sideways, Excessive premium |
| 2022-05-12 21:05 | day end | 0.11 | 0.54 | −0.57 | 3 | 0.84 | −4,747 | False breakout | False breakout, Poor timing, Excessive premium |
| 2022-05-26 21:05 | day end | 0.29 | 0.2 | −0.08 | 14 | 0.62 | −1,654 | Poor timing | Poor timing, Sideways |
| 2022-06-01 13:05 | cost (1R reached) | 1 | 0.42 | 0.02 | 10 | 0.33 | −1,421 | Trend reversal | Trend reversal |
| 2022-10-11 21:05 | day end | 0.22 | 0.21 | 0 | 4 | 0.32 | −37 | Poor timing | Poor timing, Sideways, Theta, Wide spread / costs |
| 2022-10-12 17:05 | stop | 0.3 | 0.9 | −0.69 | 3 | 0.36 | −4,525 | False breakout | False breakout |
| 2022-11-03 21:05 | day end | 0.23 | 0.19 | −0.04 | 9 | 0.27 | −946 | Poor timing | Poor timing, Sideways |
| 2022-11-08 21:05 | day end | 0.22 | 0.88 | −0.84 | 6 | 0.12 | −4,847 | False breakout | False breakout, Poor timing |
| 2023-02-14 21:05 | day end | 0.06 | 0.61 | −0.07 | 1 | 0.09 | −908 | Expiry | Expiry, Poor timing, Sideways |
| 2023-02-16 13:05 | stop | 0.22 | 1.05 | −0.79 | 20 | 0.09 | −5,019 | False breakout | False breakout |
| 2023-07-20 17:05 | stop | 0.63 | 0.98 | −0.95 | 20 | 0.16 | −3,690 | Trend reversal | Trend reversal |
| 2023-09-20 21:05 | day end | 0.25 | 0.56 | −0.25 | 19 | 0.04 | −1,416 | False breakout | False breakout, Poor timing |
| 2023-09-22 17:05 | stop | 0.76 | 1.01 | −1.1 | 17 | 0.22 | −4,536 | Trend reversal | Trend reversal |
| 2023-09-29 17:05 | stop | 0.21 | 1.19 | −1.11 | 12 | 0.24 | −4,967 | False breakout | False breakout |
| 2024-01-23 21:05 | day end | 0.54 | 0.5 | −0.44 | 16 | 0.38 | −2,516 | Trend reversal | Trend reversal, False breakout, Poor timing |
| 2024-02-22 13:05 | stop | 0.19 | 1.11 | −1.13 | 16 | 0.03 | −3,628 | False breakout | False breakout |
| 2024-03-08 13:05 | stop | 0.54 | 1.09 | −1.01 | 5 | 0.23 | −4,176 | Trend reversal | Trend reversal |
| 2024-03-21 13:05 | stop | 0.37 | 0.97 | −0.6 | 19 | 0.04 | −2,276 | False breakout | False breakout |
| 2024-03-25 21:05 | day end | 0.17 | 0.4 | −0.23 | 17 | 0.05 | −1,293 | Poor timing | Poor timing, Sideways |
| 2024-06-27 21:05 | day end | 0.05 | 0.89 | −0.39 | 14 | 0.03 | −1,371 | False breakout | False breakout, Poor timing |
| 2024-07-12 13:05 | stop | 0.46 | 1.26 | −1.24 | 3 | 0.12 | −3,623 | False breakout | False breakout |
| 2024-12-26 13:05 | day end | 0.81 | 0.73 | −0.81 | 14 | 0.06 | −2,254 | Trend reversal | Trend reversal, False breakout |
| 2025-07-11 21:05 | day end | 0.18 | 0.21 | 0.06 | 4 | 0.21 | −78 | Poor timing | Poor timing, Sideways, Theta, Wide spread / costs |
| 2025-09-18 17:05 | stop | 0.38 | 1.27 | −1.26 | 20 | 0.2 | −3,802 | False breakout | False breakout |
| 2026-01-20 21:05 | day end | 0.08 | 0.56 | −0.07 | 20 | 0.83 | −560 | Poor timing | Poor timing, Sideways, Excessive premium |
| 2026-01-21 17:05 | day end | 0.59 | 0.44 | 0.22 | 19 | 0.82 | −231 | Trend reversal | Trend reversal, Theta, Excessive premium, Wide spread / costs |
| 2026-02-06 13:05 | stop | 0.35 | 1.15 | −0.81 | 7 | 0.91 | −5,252 | False breakout | False breakout, Excessive premium |
| 2026-02-10 17:05 | day end | 0.1 | 0.69 | −0.58 | 5 | 0.88 | −3,389 | False breakout | False breakout, Excessive premium |
| 2026-02-25 13:05 | stop | 0.32 | 1.04 | −0.83 | 14 | 0.48 | −4,234 | False breakout | False breakout |
| 2026-02-27 17:05 | cost (1R reached) | 1.17 | 0.23 | 0.11 | 12 | 0.63 | −664 | Trend reversal | Trend reversal |
| 2026-03-19 17:05 | day end | 0.88 | 0.5 | −0.25 | 20 | 0.94 | −6,737 | Trend reversal | Trend reversal, False breakout, Excessive premium |
| 2026-05-18 13:05 | stop | 0.63 | 1.07 | −1.2 | 21 | 0.74 | −11,769 | Trend reversal | Trend reversal |
| 2026-07-31 21:05 | day end | 0.09 | 0.49 | −0.01 | 11 | 0.86 | −1,078 | Poor timing | Poor timing, Sideways, Excessive premium |
| 2026-08-13 21:05 | day end | 0.1 | 0.45 | −0.39 | 2 | 0.54 | −2,695 | Expiry | Expiry, False breakout, Poor timing |
| 2026-08-14 13:05 | stop | 0.12 | 1.05 | −0.99 | 1 | 0.52 | −6,536 | Expiry | Expiry, False breakout |
| 2026-10-13 21:05 | day end | 0.33 | 0.2 | 0.04 | 2 | 0.42 | −1,217 | Expiry | Expiry, Poor timing, Sideways, Theta |
| 2026-10-21 13:05 | cost (1R reached) | 0.95 | 0.18 | 0.05 | 19 | 0.45 | −714 | Trend reversal | Trend reversal, Wide spread / costs |
| 2026-10-22 13:05 | day end | 0.25 | 0.85 | 0.15 | 18 | 0.47 | −932 | Sideways | Sideways, Theta, Wide spread / costs |

## Corrected and live-like (MCX expiry rule, smooth USDINR, entry 5 min late, exits at the next candle's open) — PUT (never approved): 81 losers, −₹2,39,857

| Entry (IST) | Ended | Best R | Worst R | Move R | Sessions | IV rank | Net ₹ | Main cause | All causes |
|---|---|---:|---:|---:|---:|---:|---:|---|---|
| 2017-03-07 13:05 | stop | 0.05 | 1.23 | −1.13 | 7 | – | −1,975 | False breakout | False breakout |
| 2017-03-17 21:05 | day end | 0.12 | 0.23 | −0.12 | 21 | – | −503 | Poor timing | Poor timing, Sideways |
| 2017-03-23 21:05 | day end | 0.01 | 0.45 | −0.3 | 17 | – | −651 | False breakout | False breakout, Poor timing |
| 2017-06-02 13:05 | day end | 1.03 | 0.78 | −0.48 | 9 | – | −1,753 | Trend reversal | Trend reversal, False breakout |
| 2017-06-26 17:05 | cost (1R reached) | 1.01 | 0.32 | −0.2 | 15 | – | −149 | Trend reversal | Trend reversal, Wide spread / costs |
| 2017-07-11 17:05 | stop | 0.13 | 1.02 | −1.06 | 4 | 0.84 | −1,820 | False breakout | False breakout, Excessive premium |
| 2018-03-13 21:05 | day end | 0.18 | 0.45 | 0.07 | 2 | 0.55 | −270 | Expiry | Expiry, Poor timing, Sideways, Theta |
| 2018-03-14 21:05 | day end | 0.15 | 1 | −0.74 | 1 | 0.69 | −1,604 | Expiry | Expiry, False breakout, Poor timing |
| 2018-06-11 17:05 | stop | 0.12 | 0.98 | −0.8 | 4 | 0.43 | −1,728 | False breakout | False breakout |
| 2018-06-19 17:05 | day end | 0.49 | 0.93 | −0.09 | 20 | 0.52 | −601 | Sideways | Sideways |
| 2018-06-21 17:05 | stop | 0.17 | 1 | −1.11 | 18 | 0.85 | −2,762 | False breakout | False breakout, Excessive premium |
| 2018-08-01 13:05 | cost (1R reached) | 1.12 | 0.13 | 0.07 | 11 | 0.47 | −373 | Trend reversal | Trend reversal |
| 2018-08-21 13:05 | stop | 0.22 | 1.03 | −1.13 | 19 | 0.89 | −2,306 | False breakout | False breakout, Excessive premium |
| 2018-10-29 13:05 | day end | 0.67 | 0.52 | −0.07 | 12 | 0.83 | −747 | Trend reversal | Trend reversal, Excessive premium |
| 2018-11-20 21:05 | day end | 0.1 | 0.84 | 0.38 | 18 | 1 | −350 | Poor timing | Poor timing, Theta, Excessive premium, Wide spread / costs |
| 2018-11-30 17:05 | day end | 0.94 | 0.76 | −0.26 | 10 | 0.99 | −1,319 | Trend reversal | Trend reversal, False breakout, Excessive premium |
| 2018-12-06 17:05 | day end | 0.88 | 0.53 | 0.2 | 6 | 0.99 | −215 | Trend reversal | Trend reversal, Theta, Excessive premium, Wide spread / costs |
| 2018-12-11 13:05 | stop | 0.25 | 1.02 | −1.04 | 3 | 0.99 | −4,094 | False breakout | False breakout, Excessive premium |
| 2018-12-13 13:05 | stop | 0.82 | 1.05 | −0.61 | 1 | 0.98 | −3,725 | Expiry | Expiry, Trend reversal, Excessive premium |
| 2018-12-28 21:05 | stop | 0.25 | 0.89 | −0.81 | 13 | 0.96 | −3,080 | False breakout | False breakout, Excessive premium |
| 2018-12-31 21:05 | day end | 0.17 | 0.57 | −0.37 | 12 | 0.94 | −1,641 | False breakout | False breakout, Poor timing, Excessive premium |
| 2019-01-02 13:05 | stop | 0.55 | 1.24 | −1.34 | 10 | 0.93 | −3,963 | Trend reversal | Trend reversal, Excessive premium |
| 2019-08-27 21:05 | stop | 0.22 | 1.01 | −0.81 | 15 | 0.66 | −2,319 | False breakout | False breakout |
| 2019-10-16 13:05 | stop | 0.47 | 1.04 | −0.79 | 1 | 0.4 | −2,424 | Expiry | Expiry, False breakout |
| 2020-03-25 17:05 | day end | 0.3 | 0.75 | −0.79 | 16 | 0.96 | −4,294 | False breakout | False breakout, Excessive premium |
| 2020-04-13 13:05 | day end | 0.45 | 0.5 | 0.26 | 3 | 0.91 | −1,048 | Theta | Theta, Excessive premium |
| 2020-04-21 17:05 | cost (1R reached) | 1.01 | 0.43 | 0.16 | 17 | 0.88 | −156 | Volatility shock | Volatility shock, Trend reversal, Excessive premium, Wide spread / costs |
| 2020-10-01 21:05 | stop | 0.24 | 1.23 | −1.23 | 10 | 0.48 | −3,057 | False breakout | False breakout |
| 2021-04-12 13:05 | stop | 0.16 | 1.23 | −1.03 | 3 | 0.49 | −3,824 | False breakout | False breakout |
| 2021-08-06 21:05 | day end | 0.21 | 0.38 | −0.33 | 7 | 0.66 | −1,794 | False breakout | False breakout, Poor timing |
| 2021-08-11 17:05 | stop | 0.77 | 1 | −1.12 | 4 | 0.81 | −4,554 | Trend reversal | Trend reversal, Excessive premium |
| 2021-08-16 13:05 | stop | 0.03 | 1.07 | −0.87 | 1 | 0.59 | −3,197 | Expiry | Expiry, False breakout |
| 2021-12-17 21:05 | day end | 0 | 0.8 | −0.47 | 20 | 0.83 | −2,277 | False breakout | False breakout, Poor timing, Excessive premium |
| 2021-12-20 13:05 | cost (1R reached) | 1.05 | 0.32 | −0.09 | 19 | 0.81 | −744 | Trend reversal | Trend reversal, Excessive premium |
| 2022-07-19 17:05 | stop | 0.28 | 1.21 | −1.22 | 21 | 0.85 | −10,877 | False breakout | False breakout, Excessive premium |
| 2022-07-21 17:05 | day end | 0.13 | 0.92 | −0.82 | 19 | 0.74 | −7,948 | False breakout | False breakout |
| 2022-07-22 17:05 | stop | 0.03 | 1.08 | −0.78 | 18 | 0.71 | −7,193 | False breakout | False breakout |
| 2022-08-01 21:05 | day end | 0.06 | 0.59 | −0.35 | 12 | 0.6 | −3,295 | False breakout | False breakout, Poor timing |
| 2022-08-03 13:05 | stop | 0.3 | 1.07 | −1.05 | 10 | 0.71 | −7,524 | False breakout | False breakout |
| 2022-08-10 13:05 | stop | 1.03 | 0.9 | −0.88 | 5 | 0.64 | −7,353 | Trend reversal | Trend reversal |
| 2022-08-15 17:05 | day end | 0.38 | 1 | −0.74 | 2 | 0.59 | −6,721 | Expiry | Expiry, False breakout |
| 2022-09-06 17:05 | day end | 0.08 | 0.87 | 0.03 | 7 | 0.75 | −1,453 | Sideways | Sideways, Theta |
| 2022-09-20 21:05 | day end | 0.26 | 0.36 | −0.32 | 19 | 0.65 | −2,645 | False breakout | False breakout, Poor timing |
| 2022-09-21 21:05 | day end | 0.11 | 0.49 | −0.26 | 18 | 0.53 | −2,705 | False breakout | False breakout, Poor timing |
| 2022-10-24 13:05 | stop | 0.75 | 0.93 | −0.8 | 17 | 0.4 | −5,696 | Trend reversal | Trend reversal |
| 2022-10-25 17:05 | stop | 0.08 | 0.97 | −1.02 | 16 | 0.4 | −5,435 | False breakout | False breakout |
| 2022-12-16 21:05 | stop | 0.21 | 1.17 | −0.93 | 22 | 0.52 | −5,114 | False breakout | False breakout |
| 2023-01-10 13:05 | stop | 0.33 | 1.02 | −0.68 | 5 | 0.34 | −5,037 | False breakout | False breakout |
| 2023-02-20 17:05 | day end | 0.37 | 0.68 | −0.39 | 18 | 0.13 | −2,352 | False breakout | False breakout |
| 2023-02-21 13:05 | day end | 0.72 | 0.8 | 0.09 | 17 | 0.09 | −1,181 | Trend reversal | Trend reversal, Theta |
| 2023-02-24 21:05 | stop | 0.11 | 1.05 | −1.07 | 14 | 0.08 | −3,217 | False breakout | False breakout |
| 2023-03-24 17:05 | stop | 0.12 | 1.17 | −1.13 | 16 | 0.66 | −5,763 | False breakout | False breakout |
| 2023-05-01 13:05 | cost (1R reached) | 1.08 | 0.11 | −0.09 | 12 | 0.18 | −400 | Trend reversal | Trend reversal, Wide spread / costs |
| 2023-05-09 21:05 | stop | 0.01 | 0.97 | −0.59 | 6 | 0.27 | −2,559 | False breakout | False breakout |
| 2023-06-26 21:05 | day end | 0.04 | 0.8 | −0.61 | 15 | 0.15 | −2,728 | False breakout | False breakout, Poor timing |
| 2023-06-27 17:05 | stop | 0.45 | 1.02 | −0.69 | 14 | 0.26 | −4,218 | False breakout | False breakout |
| 2023-10-27 21:05 | stop | 0.21 | 0.95 | −1.08 | 13 | 0.72 | −5,149 | False breakout | False breakout |
| 2023-11-27 13:05 | stop | 0.94 | 1.03 | −0.62 | 13 | 0.46 | −3,817 | Trend reversal | Trend reversal |
| 2023-11-28 13:05 | stop | 0.27 | 1.25 | −1.07 | 12 | 0.53 | −5,655 | False breakout | False breakout |
| 2023-12-11 17:05 | day end | 0.01 | 0.96 | −0.93 | 3 | 0.77 | −4,521 | False breakout | False breakout |
| 2024-05-15 17:05 | cost (1R reached) | 1.1 | 0.89 | 0.1 | 1 | 0.07 | −61 | Expiry | Expiry, Trend reversal, Wide spread / costs |
| 2024-05-21 17:05 | stop | 0.52 | 1.04 | −1.1 | 18 | 0.08 | −3,038 | Trend reversal | Trend reversal |
| 2024-05-22 13:05 | stop | 0.23 | 1.02 | −0.85 | 17 | 0.1 | −3,680 | False breakout | False breakout |
| 2024-08-28 17:05 | stop | 0.08 | 1.02 | −0.74 | 14 | 0.29 | −3,584 | False breakout | False breakout |
| 2024-09-30 17:05 | stop | 0.03 | 1.11 | −1.08 | 13 | 0.83 | −4,677 | False breakout | False breakout, Excessive premium |
| 2024-10-22 13:05 | stop | 0.2 | 1.05 | −0.98 | 18 | 0.57 | −4,503 | False breakout | False breakout |
| 2024-11-29 17:05 | stop | 0.18 | 1.13 | −0.98 | 11 | 0.55 | −2,974 | False breakout | False breakout |
| 2025-02-28 13:05 | day end | 0.75 | 0.55 | −0.08 | 11 | 0.28 | −1,193 | Trend reversal | Trend reversal |
| 2025-03-19 13:05 | stop | 0.59 | 1.04 | −0.98 | 20 | 0.2 | −3,096 | Trend reversal | Trend reversal |
| 2025-07-21 21:05 | day end | 0.24 | 0.32 | −0.21 | 18 | 0.52 | −1,194 | Poor timing | Poor timing, Sideways |
| 2025-07-22 13:05 | day end | 0.64 | 0.52 | 0.16 | 17 | 0.47 | −414 | Trend reversal | Trend reversal, Theta, Wide spread / costs |
| 2025-08-27 13:05 | stop | 0.25 | 1.14 | −0.57 | 15 | 0.09 | −2,022 | False breakout | False breakout |
| 2025-09-11 21:05 | day end | 0.2 | 0.19 | −0.16 | 4 | 0.42 | −599 | Poor timing | Poor timing, Sideways |
| 2025-10-06 17:05 | day end | 0.76 | 0.57 | −0.22 | 8 | 0.52 | −865 | Trend reversal | Trend reversal |
| 2025-10-07 13:05 | cost (1R reached) | 1.31 | 0.4 | 0.11 | 7 | 0.62 | −722 | Trend reversal | Trend reversal |
| 2025-11-07 21:05 | day end | 0.47 | 0.35 | 0.13 | 6 | 0.44 | −99 | Poor timing | Poor timing, Sideways, Theta, Wide spread / costs |
| 2025-11-25 21:05 | day end | 0.29 | 0.79 | −0.58 | 15 | 0.58 | −1,937 | False breakout | False breakout, Poor timing |
| 2026-01-07 13:05 | stop | 0.14 | 0.98 | −0.75 | 5 | 0.54 | −2,665 | False breakout | False breakout |
| 2026-06-10 21:05 | stop | 0 | 1.05 | −0.99 | 4 | 0.76 | −8,454 | False breakout | False breakout |
| 2026-06-11 17:05 | stop | 0.14 | 1.09 | −0.77 | 3 | 0.78 | −7,315 | False breakout | False breakout |
| 2026-12-09 17:05 | day end | 0.14 | 0.95 | 0.01 | 5 | 0.16 | −892 | Sideways | Sideways, Theta |
