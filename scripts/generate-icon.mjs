import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;
const outDir = path.resolve('build');
fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Render sleek rounded-square dark glass badge with luminous diamond emblem
const rgba = Buffer.alloc(SIZE * SIZE * 4);
const half = SIZE / 2;
const cornerR = 54;
const innerHalf = 112;

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const idx = (y * SIZE + x) * 4;
    const dx = Math.abs(x + 0.5 - half);
    const dy = Math.abs(y + 0.5 - half);

    // Rounded square SDF
    const qx = Math.max(dx - (innerHalf - cornerR), 0);
    const qy = Math.max(dy - (innerHalf - cornerR), 0);
    const distSq = Math.hypot(qx, qy) - cornerR;

    if (distSq > 1.0) continue;

    const alpha = Math.max(0, Math.min(1, 1 - distSq));

    // Base deep slate gradient
    const gy = y / SIZE;
    let r = Math.round(18 + gy * 10);
    let g = Math.round(23 + gy * 14);
    let b = Math.round(38 + gy * 20);

    // Subtle luminous cyan border rim
    if (distSq > -5.5 && distSq <= 0.5) {
      r = Math.round(r * 0.45 + 90 * 0.55);
      g = Math.round(g * 0.45 + 178 * 0.55);
      b = Math.round(b * 0.45 + 255 * 0.55);
    }

    // Center glowing sparkle diamond
    const manhattan = dx + dy;
    const starDist = Math.pow(dx, 0.72) + Math.pow(dy, 0.72);
    if (manhattan < 66) {
      const t = 1 - manhattan / 66;
      const glow = Math.pow(t, 1.35);
      r = Math.min(255, Math.round(r + glow * 80));
      g = Math.min(255, Math.round(g + glow * 210));
      b = Math.min(255, Math.round(b + glow * 255));
    }

    if (starDist < 24.5) {
      const t = Math.min(1, starDist / 24.5);
      r = Math.round(235 - t * 145);
      g = Math.round(252 - t * 65);
      b = 255;
    }

    rgba[idx] = r;
    rgba[idx + 1] = g;
    rgba[idx + 2] = b;
    rgba[idx + 3] = Math.round(alpha * 255);
  }
}

const outPath = path.join(outDir, 'icon.png');
fs.writeFileSync(outPath, encodePng(SIZE, SIZE, rgba));
console.log(`Generated ${outPath} (${SIZE}x${SIZE})`);
