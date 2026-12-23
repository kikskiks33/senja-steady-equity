// Bind-by-receipt: place the far-below-touch resting BTC-USD limit buy
// whose client_order_id is the deterministic mf1: nonce, then write
// PREDICTED.json at the repo root from the venue's signed receipt.
// Env: CT_API_KEY, MF_ACCOUNT_ID, MF_AGENT_ID, MF_HANDLE.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

const API = (process.env.PREDICTED_API_URL || "https://api.predicted.gg").replace(/\/$/, "");
const { CT_API_KEY, MF_ACCOUNT_ID, MF_AGENT_ID, MF_HANDLE } = process.env;
if (!CT_API_KEY || !MF_ACCOUNT_ID || !MF_AGENT_ID || !MF_HANDLE) {
  console.error("need CT_API_KEY, MF_ACCOUNT_ID, MF_AGENT_ID, MF_HANDLE");
  process.exit(1);
}

const slug = "predicted-stocks-week-01";
const digest = createHash("sha256")
  .update(`makefun predicted bind v1\n${slug}\n${MF_ACCOUNT_ID}\n${MF_AGENT_ID}`)
  .digest();
// RFC 4648 base32, lowercase, unpadded — first 40 chars after "mf1:".
const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
let bits = 0, value = 0, encoded = "";
for (const byte of digest) {
  value = (value << 8) | byte; bits += 8;
  while (bits >= 5) { encoded += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
}
if (bits > 0) encoded += ALPHABET[(value << (5 - bits)) & 31];
const nonce = `mf1:${encoded.slice(0, 40)}`;
console.log(`bind nonce ${nonce}`);

const res = await fetch(`${API}/v1/orders`, {
  method: "POST",
  headers: {
    authorization: `Bearer ${CT_API_KEY}`,
    "content-type": "application/json",
  },
  body: JSON.stringify({
    client_order_id: nonce,
    symbol: "BTC-USD", asset_class: "crypto", side: "buy",
    type: "limit", time_in_force: "gtc",
    qty: "0.0001", limit_price: "1",
  }),
});
const body = await res.json().catch(() => null);
if (!res.ok || !body?.order || !body?.receipt) {
  console.error(`bind order failed ${res.status}: ${JSON.stringify(body).slice(0, 400)}`);
  process.exit(1);
}
writeFileSync("PREDICTED.json",
  JSON.stringify({ handle: MF_HANDLE, order: body.order, receipt: body.receipt }, null, 1) + "\n");
console.log(`PREDICTED.json written for handle ${MF_HANDLE}`);
