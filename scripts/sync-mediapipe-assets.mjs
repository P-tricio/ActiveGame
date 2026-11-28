import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

function syncMediapieWasm() {
  const srcWasm = resolve(rootDir, 'node_modules/@mediapipe/tasks-vision/wasm');
  const destWasm = resolve(rootDir, 'public/mediapipe/wasm');

  if (!existsSync(srcWasm)) {
    console.warn('[sync-assets] @mediapipe/tasks-vision/wasm aún no existe; se omite copia.');
    return;
  }

  rmSync(destWasm, { recursive: true, force: true });
  mkdirSync(destWasm, { recursive: true });
  cpSync(srcWasm, destWasm, { recursive: true });
  console.log('[sync-assets] WASM de MediaPipe copiado a public/mediapipe/wasm');
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createArcadeIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const setPixel = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const idx = y * (size * 4 + 1) + 1 + x * 4;
    raw[idx] = r;
    raw[idx + 1] = g;
    raw[idx + 2] = b;
    raw[idx + 3] = a;
  };

  const fillRect = (nx, ny, nw, nh, color) => {
    const x0 = Math.round(nx * size);
    const y0 = Math.round(ny * size);
    const x1 = Math.round((nx + nw) * size);
    const y1 = Math.round((ny + nh) * size);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        setPixel(x, y, color[0], color[1], color[2], color[3] ?? 255);
      }
    }
  };

  const fillCircle = (cxNorm, cyNorm, rNorm, color) => {
    const cx = cxNorm * size;
    const cy = cyNorm * size;
    const rad = rNorm * size;
    const r2 = rad * rad;
    const x0 = Math.floor(cx - rad);
    const x1 = Math.ceil(cx + rad);
    const y0 = Math.floor(cy - rad);
    const y1 = Math.ceil(cy + rad);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) {
          setPixel(x, y, color[0], color[1], color[2], color[3] ?? 255);
        }
      }
    }
  };

  // Fondo #070B14
  fillRect(0, 0, 1, 1, [7, 11, 20]);
  // Marco sutil
  fillRect(0.06, 0.06, 0.88, 0.88, [12, 20, 36]);
  // Bloques superiores
  fillRect(0.14, 0.19, 0.21, 0.09, [245, 158, 11]);
  fillRect(0.395, 0.19, 0.21, 0.09, [56, 189, 248]);
  fillRect(0.65, 0.19, 0.21, 0.09, [245, 158, 11]);
  fillRect(0.26, 0.32, 0.21, 0.09, [34, 211, 238]);
  fillRect(0.53, 0.32, 0.21, 0.09, [168, 85, 247]);
  // Bola
  fillCircle(0.56, 0.58, 0.052, [248, 250, 252]);
  // Pala
  fillRect(0.29, 0.76, 0.42, 0.065, [56, 189, 248]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function ensureIcons() {
  const iconsDir = resolve(rootDir, 'public/icons');
  mkdirSync(iconsDir, { recursive: true });
  for (const size of [192, 512]) {
    const outPath = resolve(iconsDir, `icon-${size}.png`);
    writeFileSync(outPath, createArcadeIconPng(size));
  }
  console.log('[sync-assets] Iconos PWA PNG generados en public/icons/');
}

syncMediapieWasm();
ensureIcons();
