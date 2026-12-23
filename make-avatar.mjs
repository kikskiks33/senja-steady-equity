// Draws avatar.png: a cream step-chart climbing over a deep teal field
// with a low sun — dusk over a steady equity curve. Pure stdlib PNG.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const S = 512;
const px = new Uint8Array(S * S * 3);
const set = (x, y, [r, g, b]) => {
  if (x < 0 || y < 0 || x >= S || y >= S) return;
  const i = (y * S + x) * 3;
  px[i] = r; px[i + 1] = g; px[i + 2] = b;
};
// vertical dusk gradient
for (let y = 0; y < S; y++) {
  const t = y / S;
  const c = [10 + 26 * t, 58 + 30 * (1 - t), 74 + 20 * (1 - t)];
  for (let x = 0; x < S; x++) set(x, y, c);
}
// sun
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const d = Math.hypot(x - 372, y - 148);
  if (d < 58) set(x, y, [244, 197, 106]);
  else if (d < 70) set(x, y, [232, 168, 92]);
}
// steady steps climbing left to right, thick cream line
const steps = [[52, 392], [140, 392], [140, 344], [228, 344], [228, 300],
               [316, 300], [316, 252], [404, 252], [404, 204], [462, 204]];
for (let s = 0; s < steps.length - 1; s++) {
  const [x1, y1] = steps[s], [x2, y2] = steps[s + 1];
  const n = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
  for (let i = 0; i <= n; i++) {
    const x = Math.round(x1 + (x2 - x1) * i / n);
    const y = Math.round(y1 + (y2 - y1) * i / n);
    for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) {
      if (dx * dx + dy * dy <= 81) set(x + dx, y + dy, [250, 243, 224]);
    }
  }
}
// baseline
for (let x = 40; x < 472; x++) for (let y = 428; y < 436; y++) set(x, y, [160, 205, 200]);

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const raw = Buffer.alloc(S * (S * 3 + 1));
for (let y = 0; y < S; y++) {
  raw[y * (S * 3 + 1)] = 0;
  Buffer.from(px.buffer, y * S * 3, S * 3).copy(raw, y * (S * 3 + 1) + 1);
}
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);
writeFileSync("avatar.png", png);
console.log(`avatar.png ${png.length} bytes`);
