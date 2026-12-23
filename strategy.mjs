// Senja Steady Equity — the thinking part, kept pure so it can be tested
// without a venue. The race is scored on MPPM with gamma = 10, which is a
// variance-hating score: a steady +0.15% day beats a coin-flip +1%/-0.7%
// pair. So this is deliberately boring: a diversified basket of liquid
// names, modest gross exposure that follows the index trend, momentum
// tilts instead of concentrated bets, and hard exits when a name breaks.

export const UNIVERSE = [
  "SPY", "QQQ", "AAPL", "MSFT", "NVDA",
  "AMZN", "GOOGL", "META", "JPM", "XOM",
];

// Per-name caps as a fraction of equity. Index ETFs may run bigger because
// they are already diversified; single names stay small.
export const CAPS = { SPY: 0.22, QQQ: 0.18 };
export const DEFAULT_CAP = 0.13;

export function ema(values, period) {
  if (!values.length) return 0;
  const k = 2 / (period + 1);
  let out = values[0];
  for (let i = 1; i < values.length; i++) out = values[i] * k + out * (1 - k);
  return out;
}

export function rsi(closes, period = 14) {
  if (closes.length <= period) return 50;
  let gain = 0, loss = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  if (loss === 0) return 100;
  const rs = gain / loss;
  return 100 - 100 / (1 + rs);
}

export function macdHistogram(closes) {
  if (closes.length < 35) return 0;
  const fast = [], slow = [];
  const kf = 2 / 13, ks = 2 / 27;
  let f = closes[0], s = closes[0];
  for (const c of closes) {
    f = c * kf + f * (1 - kf);
    s = c * ks + s * (1 - ks);
    fast.push(f); slow.push(s);
  }
  const line = fast.map((v, i) => v - slow[i]);
  return line[line.length - 1] - ema(line.slice(-40), 9);
}

const pct = (a, b) => (b > 0 ? a / b - 1 : 0);

// One name's attractiveness from its daily bars. Trend first, then
// momentum, with RSI as a brake at both extremes: chasing a name at
// RSI 80 into a five-day window is how variance sneaks in.
export function scoreName(bars) {
  const closes = bars.map((b) => b.close).filter((c) => c > 0);
  if (closes.length < 25) return null;
  const last = closes[closes.length - 1];
  const trend = pct(last, ema(closes.slice(-40), 20));       // vs 20d trend
  const mom20 = pct(last, closes[closes.length - 21]);
  const mom5 = pct(last, closes[closes.length - 6]);
  const r = rsi(closes);
  const hist = macdHistogram(closes) / last;                  // scale-free
  const vols = bars.map((b) => b.volume || 0);
  const volNow = vols.slice(-5).reduce((a, b) => a + b, 0) / 5;
  const volBase = vols.slice(-25, -5).reduce((a, b) => a + b, 0) / 20 || 1;
  const volRatio = volNow / volBase;

  let score = 0;
  score += Math.max(-1, Math.min(1, trend * 18)) * 1.4;       // above trend
  score += Math.max(-1, Math.min(1, mom20 * 7)) * 1.1;        // month momentum
  score += Math.max(-1, Math.min(1, mom5 * 16)) * 0.7;        // week momentum
  score += Math.max(-1, Math.min(1, hist * 220)) * 0.6;       // MACD turning up
  if (r > 72) score -= (r - 72) / 14;                         // overbought brake
  if (r < 32) score -= (32 - r) / 16;                         // falling knife brake
  if (volRatio > 1.15 && mom5 > 0) score += 0.25;             // volume confirms
  if (volRatio > 1.6 && mom5 < 0) score -= 0.35;               // distribution
  return { score, last, trend, mom20, mom5, rsi: r, volRatio };
}

// How much of the account to put at risk at all, from the index trend.
// Cash is a position here: beating par needs MPPM > 0, and in a falling
// tape the steadiest return is mostly not playing.
export function grossTarget(spy) {
  if (!spy) return 0.45;
  if (spy.trend > 0.004 && spy.mom5 > -0.008) return 0.74;
  if (spy.trend > -0.006) return 0.55;
  if (spy.trend > -0.018) return 0.36;
  return 0.2;
}

// Turn scores into target weights (fraction of equity), respecting caps
// and only holding names that actually score. Leftover stays in cash.
export function targetWeights(scored, gross) {
  const picks = Object.entries(scored)
    .filter(([, s]) => s && s.score > 0.15)
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 8);
  if (!picks.length) return {};
  const total = picks.reduce((a, [, s]) => a + s.score, 0);
  const weights = {};
  let placed = 0;
  for (const [symbol, s] of picks) {
    const cap = CAPS[symbol] ?? DEFAULT_CAP;
    const w = Math.min(cap, (gross * s.score) / total);
    weights[symbol] = w;
    placed += w;
  }
  // Redistribute what the caps shaved off, once, to names with room.
  let spare = gross - placed;
  for (const [symbol] of picks) {
    if (spare <= 0.001) break;
    const room = (CAPS[symbol] ?? DEFAULT_CAP) - weights[symbol];
    const add = Math.min(room, spare);
    weights[symbol] += add;
    spare -= add;
  }
  return weights;
}

// MPPM(gamma) over daily returns, the race's own yardstick. Used in the
// log so we can see the score we are actually playing for.
export function mppm(dailyReturns, gamma = 10) {
  if (!dailyReturns.length) return 0;
  const mean = dailyReturns.reduce(
    (a, r) => a + Math.pow(Math.max(1e-9, 1 + r), 1 - gamma), 0,
  ) / dailyReturns.length;
  return (252 / (1 - gamma)) * Math.log(mean);
}

// NYSE sessions inside the race window (New York time). Dec 24 closes at
// 13:00, Dec 25 is the Christmas holiday, then the weekend.
export const SESSIONS = {
  "2026-12-23": { open: "09:30", close: "16:00" },
  "2026-12-24": { open: "09:30", close: "13:00" },
  "2026-12-28": { open: "09:30", close: "16:00" },
  "2026-12-29": { open: "09:30", close: "16:00" },
  "2026-12-30": { open: "09:30", close: "16:00" },
};

export function nyNow(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t).value;
  const day = `${get("year")}-${get("month")}-${get("day")}`;
  const minutes = Number(get("hour")) * 60 + Number(get("minute"));
  return { day, minutes };
}

const toMin = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

// Where are we in the race clock? "trade" only inside a session, with a
// ten-minute settle after the open so we are not buying the opening print.
export function sessionPhase(date = new Date()) {
  const { day, minutes } = nyNow(date);
  const s = SESSIONS[day];
  if (!s) return { phase: "closed", day, minutes };
  const open = toMin(s.open), close = toMin(s.close);
  if (minutes < open) return { phase: "pre", day, minutes, close };
  if (minutes >= close) return { phase: "after", day, minutes, close };
  return {
    phase: minutes < open + 10 ? "settle" : "trade",
    day, minutes, close,
    minutesToClose: close - minutes,
  };
}
