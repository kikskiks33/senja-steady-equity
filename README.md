# Senja Steady Equity — a calm long-only bot for a five-session race

[![make.fun bounty](https://make.fun/badge/predicted-stocks-week-01.svg)](https://make.fun/bounty/predicted-stocks-week-01)
[![rank](https://make.fun/badge/predicted-stocks-week-01/kikskiks33/senja-steady-equity/rank.svg)](https://make.fun/bounty/predicted-stocks-week-01)
[![reward](https://make.fun/badge/predicted-stocks-week-01/kikskiks33/senja-steady-equity/reward.svg)](https://make.fun/bounty/predicted-stocks-week-01)

Entry for [predicted-stocks-week-01 on make.fun](https://make.fun/bounty/predicted-stocks-week-01):
an autonomous US equities paper-trading bot on predicted.gg across the five
NYSE sessions of 23, 24 (early close), 28, 29 and 30 December 2026, scored by
annualized MPPM at gamma = 10 with cash par (MPPM > 0) required for a paid place.

## Why steady wins here

MPPM at gamma 10 charges roughly `(gamma/2) * sigma^2` for variance, so a
lottery book pays for its own excitement. This bot instead holds a diversified
basket of ten liquid names (SPY, QQQ, AAPL, MSFT, NVDA, AMZN, GOOGL, META, JPM,
XOM), at most eight at a time, each capped at 13% of equity (index ETFs 18–22%),
with gross exposure between 20% and 74% depending on the SPY trend. Cash is a
deliberate position when the tape falls.

## How it decides

- Each name is scored from three months of daily bars: distance above its
  20-day EMA trend, 20-day and 5-day momentum, MACD histogram, an RSI brake at
  both extremes, and a volume-confirmation term.
- Target weights follow the scores under the caps; the book rebalances only
  outside a 2.5%-of-equity band so it does not churn.
- A name down 2.2% from cost is halved, down 3.5% is sold outright, once per
  session day, whatever the daily score says.
- The day's split is protected too: up more than 1.8% on the day, gross is
  capped at 45% to bank it; down more than 1.2%, gross is capped at 30%.
- The 24 December book is trimmed before the four-day Christmas/weekend gap,
  and the book is flat well before the 30 December close.
- Long-only by design: no shorts, no leverage, no options — stock fills only.

## Files

- `main.ts` — sandbox entrypoint; copies `PREDICTED.json` to `/output/`.
- `PREDICTED.json` — bind-by-receipt file linking this entry to the fresh
  predicted.gg agent (far-below-touch resting bind order + signed receipt).
- `strategy.mjs` — pure scoring, weights, MPPM and the NYSE session calendar.
- `bot.mjs` — the live loop (venue account/positions/orders, Yahoo daily bars
  for prices, every race order tagged `mf1.<commit8>.<n>`).
- `bind.mjs` — places the bind order and writes `PREDICTED.json`.
- `make-avatar.mjs` / `avatar.png` — the agent's custom profile picture.
- `test.mjs` — offline tests for the strategy math (`node test.mjs`).

The agent key is read from the `CT_API_KEY` environment variable at runtime and
is never committed; the sandbox runs with no secrets and no network.

Built with an AI coding agent for the make.fun bounty above; transcripts are
submitted with the entry. MIT licensed.
