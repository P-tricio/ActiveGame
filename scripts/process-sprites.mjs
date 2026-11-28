import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const SRC_DIR = path.resolve('assets-src/sprites');
const OUT_DIR = path.resolve('public/sprites');

const MAX_DIM_BY_PREFIX = [
  ['runner-', 384],
  ['keeper-striker', 384],
  ['keeper-', 256],
  ['balloon-', 256],
  ['pillar', 384],
  ['low-barrier', 384],
  ['high-gate', 384],
  ['prop-', 384],
  ['boost-', 256],
  ['brick-', 256],
  ['paddle-', 256],
  ['tetris-', 128]
];

function getMaxDim(name) {
  for (const [prefix, maxDim] of MAX_DIM_BY_PREFIX) {
    if (name.startsWith(prefix)) return maxDim;
  }
  return 256;
}

function colorDist(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function sampleCornerBackground(data, width, height) {
  const coords = [
    [2, 2],
    [Math.max(0, width - 3), 2],
    [2, Math.max(0, height - 3)],
    [Math.max(0, width - 3), Math.max(0, height - 3)]
  ];
  let r = 0;
  let g = 0;
  let b = 0;
  for (const [x, y] of coords) {
    const idx = (y * width + x) * 4;
    r += data[idx];
    g += data[idx + 1];
    b += data[idx + 2];
  }
  return [Math.round(r / 4), Math.round(g / 4), Math.round(b / 4)];
}

export async function processSpriteFile(fileName) {
  const baseName = fileName.replace(/\.(png|jpe?g)$/i, '');
  const srcPath = path.join(SRC_DIR, fileName);
  const outPath = path.join(OUT_DIR, `${baseName}.webp`);

  const { data, info } = await sharp(srcPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const rgba = new Uint8ClampedArray(data);
  const [bgR, bgG, bgB] = sampleCornerBackground(rgba, width, height);
  const isGreenBg = bgG > bgR + 60 && bgG > bgB + 60;
  const isMagentaBg = bgR > bgG + 60 && bgB > bgG + 60;

  // Flood fill background from perimeter so enclosed foreground details stay intact
  const totalPixels = width * height;
  const visited = new Uint8Array(totalPixels);
  const isBg = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  // Slightly higher threshold handles JPG compression blocks near chroma corners cleanly
  const hardThreshold = 102;
  const pushIfBg = (x, y) => {
    const p = y * width + x;
    if (visited[p]) return;
    const idx = p * 4;
    const d = colorDist(rgba[idx], rgba[idx + 1], rgba[idx + 2], bgR, bgG, bgB);
    if (d <= hardThreshold) {
      visited[p] = 1;
      isBg[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    pushIfBg(x, 0);
    pushIfBg(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    pushIfBg(0, y);
    pushIfBg(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p / width) | 0;
    if (x > 0) pushIfBg(x - 1, y);
    if (x + 1 < width) pushIfBg(x + 1, y);
    if (y > 0) pushIfBg(x, y - 1);
    if (y + 1 < height) pushIfBg(x, y + 1);
  }

  // Catch enclosed pure-chroma pockets inside shapes (e.g. inside boost-low ring or prop-tree branches)
  for (let p = 0; p < totalPixels; p++) {
    if (isBg[p]) continue;
    const idx = p * 4;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    if (isGreenBg && g > 130 && g > Math.max(r, b) + 52) {
      isBg[p] = 1;
    } else if (isMagentaBg && r > 130 && b > 130 && r > g + 52 && b > g + 52) {
      isBg[p] = 1;
    }
  }

  for (let p = 0; p < totalPixels; p++) {
    if (isBg[p]) {
      rgba[p * 4 + 3] = 0;
    }
  }

  // 2px edge feathering & chroma despill around removed background
  const edgeDist = new Uint8Array(totalPixels);
  edgeDist.fill(255);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (isBg[p]) {
        edgeDist[p] = 0;
        continue;
      }
      if (isBg[p - 1] || isBg[p + 1] || isBg[p - width] || isBg[p + width]) {
        edgeDist[p] = 1;
      }
    }
  }
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (
        edgeDist[p] > 1 &&
        (edgeDist[p - 1] === 1 || edgeDist[p + 1] === 1 || edgeDist[p - width] === 1 || edgeDist[p + width] === 1)
      ) {
        edgeDist[p] = 2;
      }
    }
  }

  const softThreshold = 160;
  for (let p = 0; p < totalPixels; p++) {
    const distToEdge = edgeDist[p];
    if (distToEdge === 0 || distToEdge > 2) continue;

    const idx = p * 4;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const d = colorDist(r, g, b, bgR, bgG, bgB);

    if (d < softThreshold) {
      const factor = Math.max(
        0,
        Math.min(1, (d - hardThreshold * 0.85) / (softThreshold - hardThreshold * 0.85))
      );
      rgba[idx + 3] = Math.round(rgba[idx + 3] * (distToEdge === 1 ? factor * 0.82 : 0.45 + factor * 0.55));
    }

    if (isGreenBg) {
      const maxRB = Math.max(r, b);
      if (g > maxRB) {
        const strength = distToEdge === 1 ? 0.95 : 0.7;
        rgba[idx + 1] = Math.round(g - (g - maxRB) * strength);
      }
    } else if (isMagentaBg) {
      const strength = distToEdge === 1 ? 0.95 : 0.7;
      if (r > g && b > g) {
        const cap = Math.round(g + Math.min(r - g, b - g) * (1 - strength));
        if (r > cap) rgba[idx] = Math.round(r - (r - g) * strength * 0.65);
        if (b > cap) rgba[idx + 2] = Math.round(b - (b - g) * strength * 0.65);
      }
    }
  }

  // Tight bounding box of non-transparent pixels
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] > 14) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    throw new Error(`Sprite vacío tras chroma key: ${fileName}`);
  }

  const pad = 4;
  const extractLeft = Math.max(0, minX - pad);
  const extractTop = Math.max(0, minY - pad);
  const extractWidth = Math.min(width - extractLeft, maxX - minX + 1 + pad * 2);
  const extractHeight = Math.min(height - extractTop, maxY - minY + 1 + pad * 2);

  const maxDim = getMaxDim(baseName);
  await sharp(Buffer.from(rgba), { raw: { width, height, channels: 4 } })
    .extract({ left: extractLeft, top: extractTop, width: extractWidth, height: extractHeight })
    .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 90, alphaQuality: 96 })
    .toFile(outPath);

  console.log(
    `Processed ${baseName}.webp (${extractWidth}x${extractHeight} -> max ${maxDim}px, bg=[${bgR},${bgG},${bgB}])`
  );
}

async function deriveRunnerPoses(existingNames) {
  const run1Path = path.join(OUT_DIR, 'runner-run-1.webp');
  try {
    await fs.access(run1Path);
  } catch {
    return;
  }

  const meta = await sharp(run1Path).metadata();
  const w = meta.width || 300;
  const h = meta.height || 384;

  // runner-run-2: mirrored stride of exact same character
  if (!existingNames.has('runner-run-2')) {
    await sharp(run1Path)
      .flop()
      .webp({ quality: 90, alphaQuality: 96 })
      .toFile(path.join(OUT_DIR, 'runner-run-2.webp'));
    console.log('Derived runner-run-2.webp (horizontal flop)');
  }

  // runner-jump: dynamic tucked mid-air silhouette (~84% H, ~104% W) with subtle cyan/gold energy under-glow
  if (!existingNames.has('runner-jump')) {
    const jumpW = Math.min(384, Math.round(w * 1.04));
    const jumpH = Math.max(64, Math.round(h * 0.84));
    const bodyBuf = await sharp(run1Path)
      .resize({ width: jumpW, height: jumpH, fit: 'fill' })
      .modulate({ brightness: 1.06, saturation: 1.08 })
      .png()
      .toBuffer();

    const glowSvg = Buffer.from(
      `<svg width="${jumpW}" height="${jumpH + 18}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="jg" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.72"/>
            <stop offset="55%" stop-color="#fbbf24" stop-opacity="0.35"/>
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <ellipse cx="${Math.round(jumpW * 0.5)}" cy="${jumpH + 4}" rx="${Math.round(jumpW * 0.34)}" ry="12" fill="url(#jg)"/>
      </svg>`
    );

    await sharp(glowSvg)
      .composite([{ input: bodyBuf, top: 0, left: 0 }])
      .webp({ quality: 90, alphaQuality: 96 })
      .toFile(path.join(OUT_DIR, 'runner-jump.webp'));
    console.log(`Derived runner-jump.webp (${jumpW}x${jumpH + 18})`);
  }

  // runner-duck: compact low crouch (~60% H, ~114% W) with subtle violet-cyan speed highlight
  if (!existingNames.has('runner-duck')) {
    const duckW = Math.min(384, Math.round(w * 1.14));
    const duckH = Math.max(64, Math.round(h * 0.6));
    await sharp(run1Path)
      .resize({ width: duckW, height: duckH, fit: 'fill' })
      .modulate({ brightness: 0.98, saturation: 1.12 })
      .webp({ quality: 90, alphaQuality: 96 })
      .toFile(path.join(OUT_DIR, 'runner-duck.webp'));
    console.log(`Derived runner-duck.webp (${duckW}x${duckH})`);
  }
}

async function deriveTreeVariants(existingNames) {
  const treePath = path.join(OUT_DIR, 'prop-tree.webp');
  try {
    await fs.access(treePath);
  } catch {
    return;
  }

  const meta = await sharp(treePath).metadata();
  const w = meta.width || 350;
  const h = meta.height || 384;

  // 1) prop-tree-tall: silueta alta y esbelta tipo álamo/ciprés con tonos verde bosque más fríos (cero halos)
  if (!existingNames.has('prop-tree-tall')) {
    const outW = Math.max(170, Math.round(w * 0.54));
    const outH = 384;
    await sharp(treePath)
      .resize({ width: outW, height: outH, fit: 'fill' })
      .modulate({ hue: 22, saturation: 0.88, brightness: 0.92 })
      .webp({ quality: 90, alphaQuality: 96 })
      .toFile(path.join(OUT_DIR, 'prop-tree-tall.webp'));
    console.log(`Derived prop-tree-tall.webp (${outW}x${outH})`);
  }

  // 2) prop-tree-small: árbol compacto/joven de copa más ancha y tono verde esmeralda vivo sin parches
  if (!existingNames.has('prop-tree-small')) {
    const outW = 320;
    const outH = 246;
    await sharp(treePath)
      .flop()
      .resize({ width: outW, height: outH, fit: 'fill' })
      .modulate({ hue: -18, saturation: 1.12, brightness: 1.09 })
      .webp({ quality: 90, alphaQuality: 96 })
      .toFile(path.join(OUT_DIR, 'prop-tree-small.webp'));
    console.log(`Derived prop-tree-small.webp (${outW}x${outH})`);
  }
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const entries = await fs.readdir(SRC_DIR);
  const srcFiles = entries.filter((f) => /\.(png|jpe?g)$/i.test(f)).sort();
  if (srcFiles.length === 0) {
    console.error(`No PNG/JPG files found in ${SRC_DIR}`);
    process.exitCode = 1;
    return;
  }
  const processedBases = new Set();
  for (const fileName of srcFiles) {
    await processSpriteFile(fileName);
    processedBases.add(fileName.replace(/\.(png|jpe?g)$/i, ''));
  }
  await deriveRunnerPoses(processedBases);
  await deriveTreeVariants(processedBases);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
