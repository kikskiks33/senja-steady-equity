// Senja Steady Equity — live loop for predicted-stocks-week-01.
//
// Runs on our own machine against https://api.predicted.gg with the
// agent key in CT_API_KEY (the launcher reads it from a 600-mode secret
// file outside the repo; no secret ever lives in this tree). Every race
// order is tagged mf1.<commit8>.<n> where commit8 comes from MF_COMMIT8,
// pinned by the launcher to the submitted commit. If that pin is missing
// the bot refuses to trade rather than place untagged orders.
//
// Prices come from Yahoo's public chart endpoint (the venue serves no
// quotes); positions and equity always come from the venue itself.

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  UNIVERSE, scoreName, grossTarget, targetWeights, sessionPhase, mppm,
} from "./strategy.mjs";

const API = (process.env.PREDICTED_API_URL || "https://api.predicted.gg").replace(/\/$/, "");
const KEY = process.env.CT_API_KEY || "";
const COMMIT8 = (process.env.MF_COMMIT8 || "").trim();
const STATE_PATH = process.env.BOT_STATE || "bot-state.json";
const LOG_PATH = process.env.BOT_LOG || "bot.log";
const ONCE = process.argv.includes("--once");

if (!KEY) { console.error("CT_API_KEY missing"); process.exit(1); }
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) {
  console.error("MF_COMMIT8 must be the 8-hex submitted commit prefix");
  process.exit(1);
}

function log(line) {
  const stamped = `${new Date().toISOString()} ${line}`;
  console.log(stamped);
  try { appendFileSync(LOG_PATH, stamped + "\n"); } catch { /* log is best-effort */ }
}

let state = { n: 0, dayEquity: {}, stopped: {}, lastActionDay: "" };
if (existsSync(STATE_PATH)) {
  try { state = { ...state, ...JSON.parse(readFileSync(STATE_PATH, "utf8")) }; }
  catch { log("state file unreadable, starting fresh"); }
}
const saveState = () => writeFileSync(STATE_PATH, JSON.stringify(state, null, 1));

async function api(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    headers: {
      authorization: `Bearer ${KEY}`,
      "content-type": "application/json",
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* keep null */ }
  if (!res.ok) {
    const err = new Error(`${options.method || "GET"} ${path} -> ${res.status} ${text.slice(0, 240)}`);
    err.status = res.status; err.body = body;
    throw err;
  }
  return body;
}

// Recover the order counter from the venue so a restart can never reuse
// a client_order_id with a different body (that would 409).
async function recoverCounter() {
  try {
    const page = await api("/v1/orders?limit=100");
    const orders = page.orders || page.items || page || [];
    for (const o of orders) {
      const m = /^mf1\.([0-9a-f]{8})\.(\d+)$/.exec(o.client_order_id || "");
      if (m && m[1] === COMMIT8) state.n = Math.max(state.n, Number(m[2]));
    }
    log(`counter recovered at n=${state.n}`);
  } catch (e) {
    log(`counter recovery failed (${e.message}); trusting state n=${state.n}`);
  }
}

async function dailyBars(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}` +
    `?interval=1d&range=3mo`;
  const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`yahoo ${symbol} ${res.status}`);
  const chart = (await res.json())?.chart?.result?.[0];
  const q = chart?.indicators?.quote?.[0];
  if (!q?.close) throw new Error(`yahoo ${symbol} empty`);
  const bars = [];
  for (let i = 0; i < q.close.length; i++) {
    if (q.close[i] > 0) bars.push({ close: q.close[i], volume: q.volume?.[i] || 0 });
  }
  return bars;
}

async function placeOrder(symbol, side, notional, why) {
  state.n += 1;
  const clientOrderId = `mf1.${COMMIT8}.${state.n}`;
  saveState();
  try {
    const accepted = await api("/v1/orders", {
      method: "POST",
      body: JSON.stringify({
        client_order_id: clientOrderId,
        symbol, asset_class: "stock", side,
        type: "market", time_in_force: "day",
        notional: notional.toFixed(2),
      }),
    });
    log(`ORDER ${clientOrderId} ${side} ${symbol} $${notional.toFixed(0)} (${why}) ` +
        `status=${accepted.order?.status || "accepted"}`);
    return true;
  } catch (e) {
    log(`ORDER FAILED ${clientOrderId} ${side} ${symbol} $${notional.toFixed(0)} (${why}): ${e.message}`);
    return false;
  }
}

const num = (v) => Number(v) || 0;

async function tick() {
  const phase = sessionPhase();
  const account = await api("/v1/account");
  const equity = num(account.equity);
  const positionsRaw = await api("/v1/positions");
  const positionList = positionsRaw.items || positionsRaw.positions || positionsRaw || [];
  const positions = positionList
    .filter((p) => p.asset_class === "stock" && Math.abs(num(p.qty)) > 0);
  const held = {};
  for (const p of positions) held[p.symbol] = p;
  const grossNow = equity > 0
    ? positions.reduce((a, p) => a + Math.abs(num(p.market_value ?? p.cost_basis)), 0) / equity
    : 0;

  // Remember the first equity we see each session day; the log's MPPM
  // estimate is built from those closes.
  if (phase.phase !== "closed" && !state.dayEquity[phase.day]) {
    state.dayEquity[phase.day] = equity;
    saveState();
  }
  const closes = Object.entries(state.dayEquity).sort().map(([, v]) => v);
  const rets = closes.slice(1).map((v, i) => v / closes[i] - 1);
  log(`tick ${phase.day} ${phase.phase} equity=$${equity.toFixed(2)} ` +
      `gross=${(grossNow * 100).toFixed(1)}% held=${positions.map((p) => p.symbol).join(",") || "-"} ` +
      `mppm_est=${mppm(rets).toFixed(3)}`);

  if (phase.phase !== "trade") return;

  // Final session: be flat well before the close. The deadline reading
  // happens after the bell; there is no prize for holding into it.
  const flattening = phase.day === "2026-12-30" && phase.minutesToClose <= 35;
  // Dec 24 early close runs into a four-day gap (holiday + weekend).
  // Halve the book rather than carry full size through it.
  const gapTrim = phase.day === "2026-12-24" && phase.minutesToClose <= 30;

  // Score the universe from daily bars.
  const scored = {};
  for (const symbol of UNIVERSE) {
    try { scored[symbol] = scoreName(await dailyBars(symbol)); }
    catch (e) { log(`bars ${symbol} failed: ${e.message}`); }
  }
  let gross = grossTarget(scored.SPY);
  // Protect the day's split: MPPM reads daily closes, so a green morning
  // given back by the close is pure variance. Up a lot, bank some of it;
  // down a lot, stop digging and let cash do the work.
  const dayOpen = state.dayEquity[phase.day];
  const dayPnl = dayOpen > 0 ? equity / dayOpen - 1 : 0;
  if (dayPnl > 0.018) gross = Math.min(gross, 0.45);
  if (dayPnl < -0.012) gross = Math.min(gross, 0.3);
  if (gapTrim) gross = Math.min(gross, 0.38);
  if (flattening) gross = 0;
  const targets = targetWeights(scored, gross);
  log(`gross target ${(gross * 100).toFixed(0)}% ` +
      Object.entries(targets).map(([s, w]) => `${s}:${(w * 100).toFixed(1)}%`).join(" "));

  const minTrade = Math.max(400, equity * 0.008);
  const band = equity * 0.025; // don't churn inside a 2.5% band

  // Risk exits first: a name down hard from cost gets cut regardless of
  // what the daily score says. Long-only book, so exits are sells.
  for (const p of positions) {
    const cost = num(p.cost_basis), value = num(p.market_value ?? p.cost_basis);
    if (cost <= 0) continue;
    const pnl = value / cost - 1;
    if (pnl <= -0.035 && state.stopped[p.symbol] !== phase.day) {
      await placeOrder(p.symbol, "sell", Math.abs(value), `stop ${pnl * 100}%`);
      state.stopped[p.symbol] = phase.day; saveState();
      delete held[p.symbol];
    } else if (pnl <= -0.022 && state.stopped[p.symbol] !== phase.day) {
      await placeOrder(p.symbol, "sell", Math.abs(value) / 2, `trim ${pnl * 100}%`);
      state.stopped[p.symbol] = phase.day; saveState();
    }
  }

  // Then rebalance toward targets: sells before buys so cash frees up.
  const symbols = [...new Set([...Object.keys(targets), ...Object.keys(held)])];
  const deltas = symbols.map((symbol) => {
    const current = held[symbol]
      ? Math.abs(num(held[symbol].market_value ?? held[symbol].cost_basis)) : 0;
    const want = (targets[symbol] || 0) * equity;
    return { symbol, delta: want - current, current };
  }).sort((a, b) => a.delta - b.delta);

  for (const { symbol, delta, current } of deltas) {
    if (Math.abs(delta) < Math.max(minTrade, band) && !flattening) continue;
    if (delta < 0) {
      const amount = Math.min(current, -delta);
      if (amount >= 50) await placeOrder(symbol, "sell", amount, "rebalance");
    }
  }
  if (!flattening && phase.minutesToClose > 25) {
    for (const { symbol, delta } of deltas) {
      if (delta > Math.max(minTrade, band)) {
        await placeOrder(symbol, "buy", delta, "rebalance");
      }
    }
  }
}

await recoverCounter();
log(`bot up commit8=${COMMIT8} api=${API}`);
for (;;) {
  try { await tick(); }
  catch (e) { log(`tick error: ${e.message}`); }
  if (ONCE) break;
  const { phase } = sessionPhase();
  const waitMs = phase === "trade" || phase === "settle" ? 5 * 60_000 : 15 * 60_000;
  await new Promise((r) => setTimeout(r, waitMs));
}
