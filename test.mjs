// Offline checks for the pure strategy math. No network, no venue.
import assert from "node:assert";
import {
  ema, rsi, scoreName, grossTarget, targetWeights, mppm, sessionPhase,
} from "./strategy.mjs";

const bars = (closes) => closes.map((close, i) => ({ close, volume: 1_000_000 + i * 1000 }));
const rising = Array.from({ length: 60 }, (_, i) => 100 * Math.pow(1.004, i));
const falling = Array.from({ length: 60 }, (_, i) => 100 * Math.pow(0.996, i));
const flat = Array.from({ length: 60 }, () => 100);

assert.ok(ema(rising, 20) < rising[59], "ema lags a rising series");
assert.equal(rsi(flat), 100, "no losses means rsi 100 by convention here");
assert.ok(rsi(falling) < 30, "steady fall reads oversold");

const up = scoreName(bars(rising));
const down = scoreName(bars(falling));
assert.ok(up.score > down.score, "uptrend outscores downtrend");
assert.equal(scoreName(bars([100, 101])), null, "short history scores null");

assert.ok(grossTarget(up) > grossTarget(down), "risk follows the index trend");
assert.ok(grossTarget(null) > 0 && grossTarget(null) < 1);

const weights = targetWeights({ SPY: up, AAPL: up, NVDA: down }, 0.74);
const total = Object.values(weights).reduce((a, b) => a + b, 0);
assert.ok(total <= 0.74 + 1e-9, "weights never exceed gross target");
assert.ok(!("NVDA" in weights) || weights.NVDA >= 0, "weights are sane");
for (const w of Object.values(weights)) assert.ok(w <= 0.22 + 1e-9, "caps hold");

// MPPM gamma=10: steady beats volatile at the same arithmetic mean.
const steady = mppm([0.002, 0.002, 0.002, 0.002, 0.002]);
const wild = mppm([0.02, -0.016, 0.02, -0.016, 0.002]);
assert.ok(steady > wild, "gamma=10 punishes variance");
assert.ok(Math.abs(mppm([0, 0, 0, 0, 0])) < 1e-9, "cash scores par 0");

// Race clock: Christmas is closed, Dec 24 is a short session.
assert.equal(sessionPhase(new Date("2026-12-25T16:00:00Z")).phase, "closed");
assert.equal(sessionPhase(new Date("2026-12-24T15:00:00Z")).phase, "trade");
assert.equal(sessionPhase(new Date("2026-12-24T19:00:00Z")).phase, "after");
assert.equal(sessionPhase(new Date("2026-12-23T13:00:00Z")).phase, "pre");

console.log("all strategy tests passed");
