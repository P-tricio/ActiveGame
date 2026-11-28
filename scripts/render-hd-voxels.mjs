import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const OUT_DIR = path.resolve('public/sprites');

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function normalize3(x, y, z) {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

const KEY_LIGHT = normalize3(-0.55, -0.7, 0.45);
const RIM_LIGHT = normalize3(0.68, -0.25, -0.55);
const VIEW_DIR = normalize3(0, 0.25, 0.96);

class VoxelGrid {
  constructor(nx, ny, nz) {
    this.nx = nx;
    this.ny = ny;
    this.nz = nz;
    this.cells = new Array(nx * ny * nz).fill(null);
  }

  idx(x, y, z) {
    return (z * this.ny + y) * this.nx + x;
  }

  inBounds(x, y, z) {
    return x >= 0 && x < this.nx && y >= 0 && y < this.ny && z >= 0 && z < this.nz;
  }

  fillBox(x0, y0, z0, x1, y1, z1, matFn) {
    for (let z = Math.max(0, Math.round(z0)); z <= Math.min(this.nz - 1, Math.round(z1)); z++) {
      for (let y = Math.max(0, Math.round(y0)); y <= Math.min(this.ny - 1, Math.round(y1)); y++) {
        for (let x = Math.max(0, Math.round(x0)); x <= Math.min(this.nx - 1, Math.round(x1)); x++) {
          const mat = typeof matFn === 'function' ? matFn(x, y, z) : matFn;
          if (mat) this.cells[this.idx(x, y, z)] = mat;
        }
      }
    }
  }

  has(x, y, z) {
    if (!this.inBounds(x, y, z)) return false;
    return this.cells[this.idx(x, y, z)] !== null;
  }

  renderToTightRgba(rw, rh, { yaw = 0.06, pitch = 0.2 } = {}) {
    const buf = new Uint8ClampedArray(rw * rh * 4);
    const depthBuf = new Float32Array(rw * rh).fill(-1e9);

    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const cx = (this.nx - 1) * 0.5;
    const cy = (this.ny - 1) * 0.5;
    const cz = (this.nz - 1) * 0.5;

    const voxPx = Math.min((rw * 0.88) / (this.nx + this.nz * 0.25), (rh * 0.88) / (this.ny + this.nz * 0.25));
    const halfS = Math.max(1.2, voxPx * 0.57);

    const project = (vx, vy, vz) => {
      const dx = vx - cx;
      const dy = vy - cy;
      const dz = vz - cz;
      const rx = dx * cosY + dz * sinY;
      const rz1 = -dx * sinY + dz * cosY;
      const ry = dy * cosP - rz1 * sinP;
      const rz = dy * sinP + rz1 * cosP;
      return {
        sx: rw * 0.5 + rx * voxPx,
        sy: rh * 0.5 + ry * voxPx,
        depth: rz
      };
    };

    const sampleAO = (x, y, z, nx, ny, nz) => {
      let occ = 0;
      const ox = Math.round(x + nx);
      const oy = Math.round(y + ny);
      const oz = Math.round(z + nz);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0 && dz === 0) continue;
            if (this.has(ox + dx, oy + dy, oz + dz)) occ += 1;
          }
        }
      }
      return 1 - Math.min(0.58, occ * 0.03);
    };

    const traceShadow = (x, y, z) => {
      for (let step = 1.4; step <= 18; step += 1.2) {
        const sx = Math.round(x - KEY_LIGHT[0] * step);
        const sy = Math.round(y - KEY_LIGHT[1] * step);
        const sz = Math.round(z - KEY_LIGHT[2] * step);
        if (!this.inBounds(sx, sy, sz)) break;
        if (this.has(sx, sy, sz)) return 0.55;
      }
      return 1.0;
    };

    const faces = [
      { n: [0, 0, 1], off: [0, 0, 0.5] },
      { n: [0, -1, 0], off: [0, -0.5, 0] },
      { n: [1, 0, 0], off: [0.5, 0, 0] },
      { n: [-1, 0, 0], off: [-0.5, 0, 0] },
      { n: [0, 1, 0], off: [0, 0.5, 0] }
    ];

    for (let z = 0; z < this.nz; z++) {
      for (let y = 0; y < this.ny; y++) {
        for (let x = 0; x < this.nx; x++) {
          const mat = this.cells[this.idx(x, y, z)];
          if (!mat) continue;

          if (
            this.has(x + 1, y, z) &&
            this.has(x - 1, y, z) &&
            this.has(x, y + 1, z) &&
            this.has(x, y - 1, z) &&
            this.has(x, y, z + 1) &&
            this.has(x, y, z - 1)
          ) {
            continue;
          }

          for (const face of faces) {
            const [fnx, fny, fnz] = face.n;
            if (this.has(x + fnx, y + fny, z + fnz)) continue;

            const rnx = fnx * cosY + fnz * sinY;
            const rnz1 = -fnx * sinY + fnz * cosY;
            const rny = fny * cosP - rnz1 * sinP;
            const rnz = fny * sinP + rnz1 * cosP;
            if (rnz <= -0.05) continue;

            const p = project(x + face.off[0], y + face.off[1], z + face.off[2]);
            const ao = sampleAO(x, y, z, fnx, fny, fnz);
            const shadow = traceShadow(x + fnx * 0.6, y + fny * 0.6, z + fnz * 0.6);

            const nDotKey = Math.max(0, -(rnx * KEY_LIGHT[0] + rny * KEY_LIGHT[1] + rnz * KEY_LIGHT[2]));
            const nDotRim = Math.max(0, -(rnx * RIM_LIGHT[0] + rny * RIM_LIGHT[1] + rnz * RIM_LIGHT[2]));

            const halfVec = normalize3(
              -KEY_LIGHT[0] + VIEW_DIR[0],
              -KEY_LIGHT[1] + VIEW_DIR[1],
              -KEY_LIGHT[2] + VIEW_DIR[2]
            );
            const nDotH = Math.max(0, rnx * halfVec[0] + rny * halfVec[1] + rnz * halfVec[2]);
            const specPower = mat.metallic ? 28 : mat.glass ? 48 : 14;
            const specStrength = mat.metallic ? 0.58 : mat.glass ? 0.72 : 0.16;
            const spec = Math.pow(nDotH, specPower) * specStrength * shadow;

            const grain = (((x * 73 + y * 139 + z * 211) & 15) - 7.5) * (mat.emissive ? 0.45 : 1.05);
            const ambient = 0.3;
            const diffuse = nDotKey * 0.76 * shadow;
            const rim = nDotRim * 0.28;
            const emit = mat.emissive || 0;

            const litR =
              mat.r * (ambient * ao + diffuse + emit) * ao +
              rim * 65 +
              spec * 255 +
              grain +
              (mat.glowR || 0) * emit * 85;
            const litG =
              mat.g * (ambient * ao + diffuse + emit) * ao +
              rim * 215 +
              spec * 255 +
              grain +
              (mat.glowG || 0) * emit * 85;
            const litB =
              mat.b * (ambient * ao + diffuse + emit) * ao +
              rim * 255 +
              spec * 255 +
              grain +
              (mat.glowB || 0) * emit * 85;

            const pxMin = Math.max(0, Math.floor(p.sx - halfS));
            const pxMax = Math.min(rw - 1, Math.ceil(p.sx + halfS));
            const pyMin = Math.max(0, Math.floor(p.sy - halfS));
            const pyMax = Math.min(rh - 1, Math.ceil(p.sy + halfS));

            const outR = clampByte(litR);
            const outG = clampByte(litG);
            const outB = clampByte(litB);
            const outA = clampByte((mat.alpha ?? 1) * 255);

            for (let py = pyMin; py <= pyMax; py++) {
              for (let px = pxMin; px <= pxMax; px++) {
                const di = py * rw + px;
                if (p.depth >= depthBuf[di]) {
                  depthBuf[di] = p.depth;
                  const bi = di * 4;
                  buf[bi] = outR;
                  buf[bi + 1] = outG;
                  buf[bi + 2] = outB;
                  buf[bi + 3] = outA;
                }
              }
            }
          }
        }
      }
    }

    // Tight crop buffer to bounding box + 4px padding
    let minX = rw;
    let minY = rh;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        if (buf[(y * rw + x) * 4 + 3] > 10) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    return { buf, rw, rh, minX, minY, maxX, maxY };
  }
}

async function saveGridWebp(grid, outName, maxW, maxH, opts) {
  const ssW = maxW * 3;
  const ssH = maxH * 3;
  const { buf, rw, rh, minX, minY, maxX, maxY } = grid.renderToTightRgba(ssW, ssH, opts);
  const pad = 4;
  const left = Math.max(0, minX - pad);
  const top = Math.max(0, minY - pad);
  const width = Math.min(rw - left, maxX - minX + 1 + pad * 2);
  const height = Math.min(rh - top, maxY - minY + 1 + pad * 2);

  await sharp(Buffer.from(buf), { raw: { width: rw, height: rh, channels: 4 } })
    .extract({ left, top, width, height })
    .resize({ width: maxW, height: maxH, fit: 'inside', kernel: 'lanczos3' })
    .webp({ quality: 92, alphaQuality: 98 })
    .toFile(path.join(OUT_DIR, outName));
  console.log(`Rendered HD voxel sprite ${outName} (fit ${maxW}x${maxH})`);
}

const MAT_TITANIUM = { r: 46, g: 56, b: 78, metallic: true };
const MAT_TITANIUM_DARK = { r: 24, g: 31, b: 46, metallic: true };
const MAT_CHROME = { r: 185, g: 204, b: 226, metallic: true };
const MAT_GOLD = { r: 235, g: 176, b: 44, metallic: true };
const MAT_GOLD_BRIGHT = { r: 255, g: 218, b: 96, metallic: true, emissive: 0.38 };

function buildBrick(variant) {
  const nx = 66;
  const ny = 22;
  const nz = 14;
  const g = new VoxelGrid(nx, ny, nz);

  const palettes = {
    cyan: {
      endCap: MAT_TITANIUM,
      rim: { r: 34, g: 211, b: 238, emissive: 0.78, glowB: 1 },
      body: { r: 16, g: 158, b: 208, glass: true, emissive: 0.35 },
      core: { r: 155, g: 245, b: 255, glass: true, emissive: 0.9 }
    },
    gold: {
      endCap: MAT_TITANIUM_DARK,
      rim: MAT_GOLD_BRIGHT,
      body: MAT_GOLD,
      core: { r: 255, g: 228, b: 108, emissive: 0.88, glowR: 1, glowG: 0.75 }
    },
    armored: {
      endCap: MAT_TITANIUM_DARK,
      rim: { r: 168, g: 85, b: 247, emissive: 0.68, glowR: 0.5, glowB: 1 },
      body: { r: 64, g: 75, b: 96, metallic: true },
      core: MAT_CHROME
    },
    target: {
      endCap: MAT_GOLD,
      rim: MAT_GOLD_BRIGHT,
      body: { r: 206, g: 34, b: 70, glass: true, emissive: 0.25 },
      core: { r: 255, g: 234, b: 96, emissive: 1.0, glowR: 1, glowG: 0.85 }
    }
  }[variant];

  g.fillBox(0, 1, 1, nx - 1, ny - 2, nz - 2, (x, y, z) => {
    const isCornerBevel = (y === 1 || y === ny - 2) && (z === 1 || z === nz - 2);
    if (isCornerBevel) return null;
    if (x < 6 || x >= nx - 6) return palettes.endCap;
    if (x === 6 || x === nx - 7) return palettes.rim;
    if ((y === 2 || y === ny - 3) && z >= nz - 3) return palettes.rim;
    if (variant !== 'target' && y >= 7 && y <= ny - 8 && x >= 12 && x <= nx - 13 && z >= 5) {
      return palettes.core;
    }
    return palettes.body;
  });

  g.fillBox(2, 0, 2, nx - 3, ny - 1, nz - 3, (x, y) => {
    if (y !== 0 && y !== ny - 1) return null;
    if (x < 7 || x >= nx - 7) return palettes.endCap;
    return palettes.rim;
  });

  if (variant === 'armored') {
    for (const rx of [3, nx - 4]) {
      for (const ry of [4, ny - 5]) {
        g.fillBox(rx - 1, ry - 1, nz - 2, rx + 1, ry + 1, nz - 1, MAT_CHROME);
      }
    }
    g.fillBox(22, 8, nz - 2, 27, 13, nz - 1, palettes.rim);
    g.fillBox(nx - 28, 8, nz - 2, nx - 23, 13, nz - 1, palettes.rim);
  }

  if (variant === 'target') {
    // Crisp 5-pointed raised gold star in the middle (no bar overlapping it)
    const scx = (nx - 1) * 0.5;
    const scy = (ny - 1) * 0.5;
    const outerR = 7.2;
    const innerR = 3.1;
    for (let y = 3; y <= ny - 4; y++) {
      for (let x = Math.floor(scx - 9); x <= Math.ceil(scx + 9); x++) {
        const dx = x - scx;
        const dy = y - scy;
        const dist = Math.hypot(dx, dy);
        // Point 0 directly UP (screen -Y -> angle -PI/2)
        const pointStep = (Math.PI * 2) / 5;
        let ang = Math.atan2(dy, dx) + Math.PI / 2;
        ang = ((ang % pointStep) + pointStep) % pointStep;
        const t = Math.abs(ang - pointStep * 0.5) / (pointStep * 0.5);
        const maxR = innerR + (outerR - innerR) * t;
        if (dist <= maxR) {
          g.fillBox(x, y, nz - 2, x, y, nz - 1, palettes.core);
        }
      }
    }
  }

  return g;
}

function buildTetrisCell(rgb) {
  const n = 32;
  const g = new VoxelGrid(n, n, 14);
  const frameMat = {
    r: clampByte(rgb[0] * 0.35 + 24),
    g: clampByte(rgb[1] * 0.35 + 28),
    b: clampByte(rgb[2] * 0.35 + 38),
    metallic: true
  };
  const bodyMat = {
    r: rgb[0],
    g: rgb[1],
    b: rgb[2],
    glass: true,
    emissive: 0.3
  };
  const rimGlow = {
    r: clampByte(rgb[0] * 0.55 + 115),
    g: clampByte(rgb[1] * 0.55 + 115),
    b: clampByte(rgb[2] * 0.55 + 115),
    emissive: 0.85,
    glowR: rgb[0] / 255,
    glowG: rgb[1] / 255,
    glowB: rgb[2] / 255
  };

  g.fillBox(0, 0, 1, n - 1, n - 1, 12, (x, y, z) => {
    const edgeCount =
      (x <= 1 || x >= n - 2 ? 1 : 0) +
      (y <= 1 || y >= n - 2 ? 1 : 0) +
      (z <= 1 || z >= 12 ? 1 : 0);
    if (edgeCount >= 3) return null;
    if (x <= 2 || x >= n - 3 || y <= 2 || y >= n - 3) return frameMat;
    if (x >= 9 && x <= n - 10 && y >= 9 && y <= n - 10 && z >= 7) return rimGlow;
    if ((x === 4 || x === n - 5 || y === 4 || y === n - 5) && z >= 10) return rimGlow;
    return bodyMat;
  });

  for (const bx of [1, n - 4]) {
    for (const by of [1, n - 4]) {
      g.fillBox(bx, by, 10, bx + 2, by + 2, 13, MAT_TITANIUM);
    }
  }

  return g;
}

async function renderBoostAirHd() {
  const w = 512;
  const h = 448;
  const svg = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="goldTop" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fef08a"/>
        <stop offset="45%" stop-color="#f59e0b"/>
        <stop offset="100%" stop-color="#92400e"/>
      </linearGradient>
      <linearGradient id="goldDark" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#d97706"/>
        <stop offset="100%" stop-color="#451a03"/>
      </linearGradient>
      <linearGradient id="titanium" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#475569"/>
        <stop offset="50%" stop-color="#1e293b"/>
        <stop offset="100%" stop-color="#0f172a"/>
      </linearGradient>
      <radialGradient id="coreGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="40%" stop-color="#fde047"/>
        <stop offset="85%" stop-color="#f59e0b" stop-opacity="0.7"/>
        <stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="cyanJet" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#e0f2fe"/>
        <stop offset="45%" stop-color="#22d3ee"/>
        <stop offset="100%" stop-color="#0284c7" stop-opacity="0"/>
      </radialGradient>
    </defs>

    <!-- Plumas metálicas aladas izquierda -->
    <g>
      <polygon points="210,235 42,102 36,142 192,265" fill="url(#goldTop)" stroke="#78350f" stroke-width="4"/>
      <polygon points="198,255 58,158 54,195 186,282" fill="url(#goldDark)" stroke="#451a03" stroke-width="3"/>
      <polygon points="190,275 82,208 80,242 182,298" fill="url(#goldTop)" stroke="#78350f" stroke-width="3"/>
      <polygon points="184,292 114,252 114,282 178,314" fill="url(#goldDark)" stroke="#451a03" stroke-width="3"/>
      <!-- Borde luminoso y acento cian en punta izquierda -->
      <polyline points="42,102 210,235" stroke="#fef9c3" stroke-width="5" fill="none" stroke-linecap="round"/>
      <polygon points="34,116 62,90 74,104 46,130" fill="#22d3ee"/>
      <circle cx="52" cy="110" r="24" fill="url(#cyanJet)"/>
    </g>

    <!-- Plumas metálicas aladas derecha -->
    <g>
      <polygon points="302,235 470,102 476,142 320,265" fill="url(#goldTop)" stroke="#78350f" stroke-width="4"/>
      <polygon points="314,255 454,158 458,195 326,282" fill="url(#goldDark)" stroke="#451a03" stroke-width="3"/>
      <polygon points="322,275 430,208 432,242 330,298" fill="url(#goldTop)" stroke="#78350f" stroke-width="3"/>
      <polygon points="328,292 398,252 398,282 334,314" fill="url(#goldDark)" stroke="#451a03" stroke-width="3"/>
      <polyline points="470,102 302,235" stroke="#fef9c3" stroke-width="5" fill="none" stroke-linecap="round"/>
      <polygon points="478,116 450,90 438,104 466,130" fill="#22d3ee"/>
      <circle cx="460" cy="110" r="24" fill="url(#cyanJet)"/>
    </g>

    <!-- Carcasa central diamante titanio cepillado -->
    <polygon points="256,118 358,236 256,356 154,236" fill="url(#titanium)" stroke="#64748b" stroke-width="5"/>
    <polygon points="256,140 336,236 256,334 176,236" fill="url(#goldTop)" stroke="#fef08a" stroke-width="3"/>
    <polygon points="256,162 314,236 256,312 198,236" fill="#0f172a" stroke="#f59e0b" stroke-width="3"/>

    <!-- Núcleo cristalino brillante -->
    <circle cx="256" cy="236" r="76" fill="url(#coreGlow)"/>
    <polygon points="256,178 298,236 256,294 214,236" fill="#fef08a"/>
    <polygon points="256,178 298,236 256,236" fill="#ffffff" opacity="0.72"/>
    <polygon points="256,178 214,236 256,236" fill="#fde047" opacity="0.88"/>
    <polygon points="256,294 298,236 256,236" fill="#d97706" opacity="0.82"/>
  </svg>`;

  await sharp(Buffer.from(svg))
    .resize(256, 224, { fit: 'inside', kernel: 'lanczos3' })
    .webp({ quality: 92, alphaQuality: 98 })
    .toFile(path.join(OUT_DIR, 'boost-air.webp'));
  console.log('Rendered Ultra-HD boost-air.webp (256x224)');
}

async function renderPropLampHd() {
  const w = 448;
  const h = 768;
  const svg = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="metalPost" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#475569"/>
        <stop offset="35%" stop-color="#273244"/>
        <stop offset="80%" stop-color="#111827"/>
        <stop offset="100%" stop-color="#22d3ee" stop-opacity="0.45"/>
      </linearGradient>
      <linearGradient id="metalCap" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#64748b"/>
        <stop offset="45%" stop-color="#1e293b"/>
        <stop offset="100%" stop-color="#090d16"/>
      </linearGradient>
      <linearGradient id="cyanStripe" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#e0f2fe"/>
        <stop offset="30%" stop-color="#22d3ee"/>
        <stop offset="100%" stop-color="#0284c7"/>
      </linearGradient>
      <radialGradient id="lampHalo" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.95"/>
        <stop offset="40%" stop-color="#67e8f9" stop-opacity="0.65"/>
        <stop offset="100%" stop-color="#22d3ee" stop-opacity="0"/>
      </radialGradient>
    </defs>

    <!-- Pedestal escalonado industrial -->
    <polygon points="88,738 228,738 214,690 102,690" fill="url(#metalCap)" stroke="#334155" stroke-width="3"/>
    <rect x="108" y="646" width="100" height="46" rx="4" fill="url(#metalPost)" stroke="#475569" stroke-width="3"/>
    <rect x="122" y="612" width="72" height="36" rx="3" fill="url(#metalCap)" stroke="#475569" stroke-width="2"/>
    <!-- Remaches base -->
    <circle cx="122" cy="668" r="4" fill="#94a3b8"/>
    <circle cx="194" cy="668" r="4" fill="#94a3b8"/>

    <!-- Mástil principal biselado + ranura emisiva cian -->
    <rect x="136" y="138" width="44" height="476" rx="4" fill="url(#metalPost)" stroke="#334155" stroke-width="3"/>
    <rect x="152" y="176" width="12" height="410" rx="4" fill="url(#cyanStripe)"/>
    <line x1="176" y1="146" x2="176" y2="606" stroke="#38bdf8" stroke-width="3" opacity="0.55"/>

    <!-- Collar superior articulado -->
    <rect x="128" y="120" width="60" height="24" rx="4" fill="url(#metalCap)" stroke="#64748b" stroke-width="2"/>

    <!-- Brazo curvo aerodinámico apuntando a la derecha -->
    <path d="M 146 122 C 154 70, 206 54, 306 54 L 306 86 C 218 86, 182 96, 174 124 Z" fill="url(#metalPost)" stroke="#475569" stroke-width="3"/>
    <path d="M 164 106 C 178 76, 218 68, 294 68" stroke="#67e8f9" stroke-width="4" fill="none" opacity="0.7"/>

    <!-- Luminaria superior LED cian/blanca -->
    <circle cx="332" cy="116" r="88" fill="url(#lampHalo)" opacity="0.5"/>
    <polygon points="274,44 404,48 416,74 268,78" fill="url(#metalCap)" stroke="#64748b" stroke-width="3"/>
    <polygon points="282,48 396,51 392,58 286,56" fill="#94a3b8" opacity="0.55"/>
    <rect x="284" y="76" width="114" height="16" rx="6" fill="#ecfeff" stroke="#22d3ee" stroke-width="3"/>
  </svg>`;

  await sharp(Buffer.from(svg))
    .resize(224, 384, { fit: 'inside', kernel: 'lanczos3' })
    .webp({ quality: 92, alphaQuality: 98 })
    .toFile(path.join(OUT_DIR, 'prop-lamp.webp'));
  console.log('Rendered Ultra-HD prop-lamp.webp (224x384)');
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });

  await saveGridWebp(buildBrick('cyan'), 'brick-cyan.webp', 256, 96, { yaw: 0.03, pitch: 0.14 });
  await saveGridWebp(buildBrick('gold'), 'brick-gold.webp', 256, 96, { yaw: 0.03, pitch: 0.14 });
  await saveGridWebp(buildBrick('armored'), 'brick-armored.webp', 256, 96, { yaw: 0.03, pitch: 0.14 });
  await saveGridWebp(buildBrick('target'), 'brick-target.webp', 256, 96, { yaw: 0.03, pitch: 0.14 });

  await renderBoostAirHd();
  await renderPropLampHd();

  const tetrisColors = {
    i: [34, 211, 238],
    o: [250, 204, 21],
    t: [168, 85, 247],
    s: [34, 197, 94],
    z: [239, 68, 68],
    j: [59, 130, 246],
    l: [249, 115, 22]
  };
  for (const [k, rgb] of Object.entries(tetrisColors)) {
    await saveGridWebp(buildTetrisCell(rgb), `tetris-${k}.webp`, 128, 128, {
      yaw: 0.02,
      pitch: 0.1
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
