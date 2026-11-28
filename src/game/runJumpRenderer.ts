import { COLORS, LOGICAL_HEIGHT, LOGICAL_WIDTH, PLAYFIELD_TOP } from './constants';
import type { CameraBackgroundOverlay } from './renderer';
import type { RunJumpEngine } from './runJumpEngine';
import type { SpriteAtlas, SpriteKey } from './spriteAtlas';

interface ProjectedPoint {
  sx: number;
  sy: number;
  unitPx: number;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

const HORIZON_Y = 230;
const FOCAL = 520;
const Z_OFFSET = 7.5;
const WORLD_SCALE = 2.15;
const GROUND_CAMERA_HEIGHT = 2.75;
const LANE_WORLD_STEP = 2.35;
const MAX_DRAW_Z = 54;

/**
 * Renderer 2.5D HD en Canvas 2D puro para Run & Jump:
 * - Carretera en perspectiva de 3 carriles con marcas animadas y carril activo iluminado.
 * - Decorado lateral infinito y entidades ordenadas por profundidad (algoritmo del pintor).
 * - Sprites micro-voxel HD pre-renderizados desde SpriteAtlas (con respaldo procedural limpio).
 */
export class RunJumpRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: SpriteAtlas | undefined;
  private readonly particles: BurstParticle[] = [];

  constructor(canvas: HTMLCanvasElement, atlas?: SpriteAtlas) {
    this.canvas = canvas;
    this.atlas = atlas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el contexto Canvas 2D para Run & Jump.');
    }
    this.ctx = ctx;
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  private project(worldX: number, worldY: number, z: number): ProjectedPoint {
    const denom = Math.max(1.5, z + Z_OFFSET);
    const unitPx = (FOCAL / denom) * WORLD_SCALE;
    return {
      sx: LOGICAL_WIDTH * 0.5 + worldX * unitPx,
      sy: HORIZON_Y + (GROUND_CAMERA_HEIGHT - worldY) * unitPx,
      unitPx
    };
  }

  triggerBurst(playerX: number, jumpHeight: number, colorHex: number): void {
    const origin = this.project(playerX * LANE_WORLD_STEP, 0.72 + jumpHeight * 1.25, 0);
    const hexStr = `#${colorHex.toString(16).padStart(6, '0')}`;
    const count = 20;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const speed = 130 + Math.random() * 240;
      const maxLife = 0.38 + Math.random() * 0.28;
      this.particles.push({
        x: origin.sx,
        y: origin.sy,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed - 95,
        size: 5 + Math.random() * 7,
        color: hexStr,
        life: maxLife,
        maxLife
      });
    }
  }

  private stepParticles(dtSec: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dtSec;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += 420 * dtSec;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
    }
  }

  render(
    engine: RunJumpEngine,
    timeSec: number,
    dtSec: number,
    cameraBg?: CameraBackgroundOverlay
  ): void {
    this.stepParticles(dtSec);
    this.resize();

    const { ctx, canvas } = this;
    const width = canvas.width;
    const height = canvas.height;

    ctx.save();
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, width, height);

    const scale = Math.min(width / LOGICAL_WIDTH, height / LOGICAL_HEIGHT);
    const offsetX = (width - LOGICAL_WIDTH * scale) * 0.5;
    const offsetY = (height - LOGICAL_HEIGHT * scale) * 0.5;

    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    if (engine.shakeTimer > 0) {
      const mag = engine.shakeTimer * 24;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    // Capa 1: cielo ciber-neón + vídeo de cámara alineado con carril útil
    this.drawSkyAndBackdrop(ctx, engine, cameraBg);

    // Capa 2: carretera 2.5D de 3 carriles
    this.drawRoad(ctx, engine, timeSec);

    // Capa 3: decorado lateral infinito + entidades + corredor (algoritmo del pintor far-to-near)
    this.drawPainterScene(ctx, engine, timeSec);

    // Capa 4: chispas y flash rojo de impacto
    this.drawParticles(ctx);

    if (engine.missFlashTimer > 0) {
      const alpha = Math.min(0.4, engine.missFlashTimer * 1.15);
      ctx.fillStyle = `rgba(239, 68, 68, ${alpha})`;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    }

    ctx.restore();
  }

  private drawSkyAndBackdrop(
    ctx: CanvasRenderingContext2D,
    engine: RunJumpEngine,
    cameraBg?: CameraBackgroundOverlay
  ): void {
    const skyGrad = ctx.createLinearGradient(0, 0, 0, HORIZON_Y + 60);
    skyGrad.addColorStop(0, '#050814');
    skyGrad.addColorStop(0.65, '#0b1630');
    skyGrad.addColorStop(1, '#132548');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, HORIZON_Y + 60);

    // Resplandor ciber-neón en el horizonte
    const sunGrad = ctx.createRadialGradient(
      LOGICAL_WIDTH * 0.5,
      HORIZON_Y + 8,
      10,
      LOGICAL_WIDTH * 0.5,
      HORIZON_Y + 8,
      460
    );
    sunGrad.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
    sunGrad.addColorStop(0.5, 'rgba(168, 85, 247, 0.14)');
    sunGrad.addColorStop(1, 'rgba(7, 11, 20, 0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, HORIZON_Y + 90);

    // Vídeo degradado de cámara alineado 1:1 con el carril útil del jugador
    this.drawCameraBackdrop(ctx, cameraBg);

    // Neblina horizontal suavizando transición suelo-cielo
    const fogGrad = ctx.createLinearGradient(0, HORIZON_Y - 40, 0, HORIZON_Y + 85);
    fogGrad.addColorStop(0, 'rgba(11, 20, 42, 0)');
    fogGrad.addColorStop(0.45, 'rgba(14, 28, 56, 0.55)');
    fogGrad.addColorStop(1, 'rgba(11, 20, 42, 0)');
    ctx.fillStyle = fogGrad;
    ctx.fillRect(0, HORIZON_Y - 40, LOGICAL_WIDTH, 125);

    // Indicador lateral sutil de trote/intensidad en cielo
    if (engine.jogIntensity > 0.15) {
      ctx.fillStyle = `rgba(34, 211, 238, ${(engine.jogIntensity * 0.08).toFixed(3)})`;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, 6);
    }
  }

  private drawCameraBackdrop(
    ctx: CanvasRenderingContext2D,
    cameraBg?: CameraBackgroundOverlay
  ): void {
    const camOpacity = cameraBg ? Math.max(0, Math.min(1, cameraBg.opacity)) : 0;
    if (
      !cameraBg ||
      camOpacity <= 0.01 ||
      !cameraBg.cameraReady ||
      !cameraBg.video ||
      cameraBg.video.readyState < 2 ||
      cameraBg.video.videoWidth <= 0
    ) {
      return;
    }

    const vw = cameraBg.video.videoWidth;
    const vh = cameraBg.video.videoHeight;
    const laneLeftNorm = Math.max(0, cameraBg.lane.laneCenter - cameraBg.lane.laneWidth * 0.5);
    const laneRightNorm = Math.min(1, cameraBg.lane.laneCenter + cameraBg.lane.laneWidth * 0.5);
    const effWidthNorm = Math.max(0.2, laneRightNorm - laneLeftNorm);

    const scaleX = LOGICAL_WIDTH / (effWidthNorm * vw);
    const drawW = vw * scaleX;
    const drawH = vh * scaleX;
    const drawX = -laneLeftNorm * drawW;
    const drawY = PLAYFIELD_TOP + (LOGICAL_HEIGHT - PLAYFIELD_TOP - drawH) * 0.5;

    ctx.save();
    ctx.globalAlpha = 0.22 + camOpacity * 0.5;
    ctx.translate(drawX + drawW, drawY);
    ctx.scale(-1, 1);
    ctx.drawImage(cameraBg.video, 0, 0, drawW, drawH);
    ctx.restore();

    const topAlpha = 0.88 - camOpacity * 0.35;
    const midAlpha = 0.78 - camOpacity * 0.55;
    const bottomAlpha = 0.9 - camOpacity * 0.35;
    const grad = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    grad.addColorStop(0, `rgba(7, 11, 20, ${topAlpha.toFixed(2)})`);
    grad.addColorStop(0.48, `rgba(7, 11, 20, ${midAlpha.toFixed(2)})`);
    grad.addColorStop(1, `rgba(7, 11, 20, ${bottomAlpha.toFixed(2)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
  }

  private drawRoad(ctx: CanvasRenderingContext2D, engine: RunJumpEngine, timeSec: number): void {
    const halfRoadWorld = LANE_WORLD_STEP * 1.56;
    const farZ = MAX_DRAW_Z;
    const nearZ = -2.2;

    const farL = this.project(-halfRoadWorld, 0, farZ);
    const farR = this.project(halfRoadWorld, 0, farZ);
    const nearL = this.project(-halfRoadWorld, 0, nearZ);
    const nearR = this.project(halfRoadWorld, 0, nearZ);

    // Suelo lateral exterior en horizonte -> abajo
    const terrainGrad = ctx.createLinearGradient(0, farL.sy, 0, LOGICAL_HEIGHT);
    terrainGrad.addColorStop(0, '#0b1426');
    terrainGrad.addColorStop(0.5, '#070d1b');
    terrainGrad.addColorStop(1, '#050812');
    ctx.fillStyle = terrainGrad;
    ctx.fillRect(0, farL.sy, LOGICAL_WIDTH, LOGICAL_HEIGHT - farL.sy);

    // Asfalto principal de 3 carriles
    const roadGrad = ctx.createLinearGradient(0, farL.sy, 0, LOGICAL_HEIGHT);
    roadGrad.addColorStop(0, '#101d36');
    roadGrad.addColorStop(0.38, '#162544');
    roadGrad.addColorStop(1, '#0f172a');

    ctx.beginPath();
    ctx.moveTo(farL.sx, farL.sy);
    ctx.lineTo(farR.sx, farR.sy);
    ctx.lineTo(nearR.sx, nearR.sy);
    ctx.lineTo(nearL.sx, nearL.sy);
    ctx.closePath();
    ctx.fillStyle = roadGrad;
    ctx.fill();

    // Resalte sutil del carril activo bajo el jugador
    const activeLaneIdx = Math.round(engine.playerX);
    const laneHalf = LANE_WORLD_STEP * 0.5;
    const lFar = this.project(activeLaneIdx * LANE_WORLD_STEP - laneHalf, 0, 26);
    const rFar = this.project(activeLaneIdx * LANE_WORLD_STEP + laneHalf, 0, 26);
    const lNear = this.project(activeLaneIdx * LANE_WORLD_STEP - laneHalf, 0, nearZ);
    const rNear = this.project(activeLaneIdx * LANE_WORLD_STEP + laneHalf, 0, nearZ);
    const laneGlow = ctx.createLinearGradient(0, lFar.sy, 0, lNear.sy);
    laneGlow.addColorStop(0, 'rgba(34, 211, 238, 0)');
    laneGlow.addColorStop(1, 'rgba(34, 211, 238, 0.16)');
    ctx.beginPath();
    ctx.moveTo(lFar.sx, lFar.sy);
    ctx.lineTo(rFar.sx, rFar.sy);
    ctx.lineTo(rNear.sx, rNear.sy);
    ctx.lineTo(lNear.sx, lNear.sy);
    ctx.closePath();
    ctx.fillStyle = laneGlow;
    ctx.fill();

    // Bordes luminosos cian de la carretera
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(farL.sx, farL.sy);
    ctx.lineTo(nearL.sx, nearL.sy);
    ctx.moveTo(farR.sx, farR.sy);
    ctx.lineTo(nearR.sx, nearR.sy);
    ctx.stroke();

    // Líneas discontinuas animadas separando los 3 carriles (x = ±LANE_WORLD_STEP * 0.5)
    const dashStep = 5.0;
    const dashLen = 2.2;
    const scrollMod = ((engine.worldScrollZ % dashStep) + dashStep) % dashStep;
    for (let z = farZ - scrollMod; z > nearZ; z -= dashStep) {
      const z0 = Math.max(nearZ, z);
      const z1 = Math.max(nearZ, z - dashLen);
      if (z0 <= z1) continue;
      const fade = Math.max(0.12, Math.min(0.85, 1 - z0 / farZ));
      ctx.strokeStyle = `rgba(148, 163, 184, ${fade.toFixed(2)})`;
      ctx.lineWidth = Math.max(1.2, (1 - z0 / farZ) * 4.5);

      for (const divX of [-LANE_WORLD_STEP * 0.5, LANE_WORLD_STEP * 0.5]) {
        const p0 = this.project(divX, 0, z0);
        const p1 = this.project(divX, 0, z1);
        ctx.beginPath();
        ctx.moveTo(p0.sx, p0.sy);
        ctx.lineTo(p1.sx, p1.sy);
        ctx.stroke();
      }
    }

    // Marcas laterales de velocidad para enfatizar sensación de carrera
    const pulse = 0.35 + Math.sin(timeSec * 5) * 0.1;
    ctx.strokeStyle = `rgba(34, 211, 238, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 2;
    for (let z = farZ - ((engine.worldScrollZ * 1.4) % 7); z > 1; z -= 7) {
      const pL = this.project(-halfRoadWorld - 0.35, 0, z);
      const pR = this.project(halfRoadWorld + 0.35, 0, z);
      const len = Math.max(2, (1 - z / farZ) * 20);
      ctx.beginPath();
      ctx.moveTo(pL.sx - len, pL.sy);
      ctx.lineTo(pL.sx, pL.sy);
      ctx.moveTo(pR.sx, pR.sy);
      ctx.lineTo(pR.sx + len, pR.sy);
      ctx.stroke();
    }
  }

  private drawPainterScene(
    ctx: CanvasRenderingContext2D,
    engine: RunJumpEngine,
    timeSec: number
  ): void {
    type DrawItem = { z: number; render: () => void };
    const items: DrawItem[] = [];

    // Decorado lateral determinista en bucle
    const propSpacing = 8.5;
    const baseIndex = Math.floor(engine.worldScrollZ / propSpacing);
    const subOffset = engine.worldScrollZ - baseIndex * propSpacing;

    for (let slot = 0; slot <= 7; slot++) {
      const z = slot * propSpacing - subOffset;
      if (z < -1.5 || z > MAX_DRAW_Z) continue;
      const worldSlot = baseIndex + slot;
      const leftKind = this.pickPropKind(worldSlot * 2);
      const rightKind = this.pickPropKind(worldSlot * 2 + 1);

      items.push({
        z,
        render: () => {
          this.drawSideProp(ctx, leftKind, -1, z, worldSlot);
          this.drawSideProp(ctx, rightKind, 1, z, worldSlot);
        }
      });
    }

    // Entidades de juego (obstáculos y boosts)
    for (const ent of engine.entities) {
      if (ent.z < -2.2 || ent.z > MAX_DRAW_Z) continue;
      items.push({
        z: ent.z,
        render: () => this.drawEntity(ctx, ent, timeSec)
      });
    }

    // Jugador en z = 0
    items.push({
      z: 0,
      render: () => this.drawRunner(ctx, engine, timeSec)
    });

    items.sort((a, b) => b.z - a.z);
    for (const item of items) {
      item.render();
    }
  }

  private pickPropKind(
    seed: number
  ): 'prop-building' | 'prop-tree' | 'prop-tree-tall' | 'prop-tree-small' | 'prop-lamp' {
    const mod = ((seed % 7) + 7) % 7;
    if (mod === 0 || mod === 4) return 'prop-lamp';
    if (mod === 1) return 'prop-tree';
    if (mod === 2) return 'prop-tree-tall';
    if (mod === 5) return 'prop-tree-small';
    return 'prop-building';
  }

  private drawSideProp(
    ctx: CanvasRenderingContext2D,
    kind: 'prop-building' | 'prop-tree' | 'prop-tree-tall' | 'prop-tree-small' | 'prop-lamp',
    side: -1 | 1,
    z: number,
    seed: number
  ): void {
    if (kind === 'prop-building') {
      this.drawPerspectiveBuilding(ctx, side, z, seed);
      return;
    }

    const isTree =
      kind === 'prop-tree' || kind === 'prop-tree-tall' || kind === 'prop-tree-small';
    const sizeRand = this.hashSeed(seed, side, 9);
    const distRand = this.hashSeed(seed, side, 11);

    const distFromEdge =
      kind === 'prop-lamp' ? 4.6 : 5.4 + distRand * 1.5;
    const worldX = side * distFromEdge;
    const p = this.project(worldX, 0, z);

    const farFade = Math.max(0, Math.min(1, (MAX_DRAW_Z - z) / 14));
    // Fade suave al acercarse mucho las farolas para evitar siluetas gigantes cortadas en los bordes
    const nearFade = kind === 'prop-lamp' ? Math.max(0, Math.min(1, (z - 0.1) / 1.4)) : 1;
    const alpha = farFade * nearFade;
    if (alpha <= 0.02) return;

    const worldHeight =
      kind === 'prop-lamp'
        ? 3.2
        : kind === 'prop-tree-tall'
          ? 3.7 + sizeRand * 1.1
          : kind === 'prop-tree-small'
            ? 1.9 + sizeRand * 0.7
            : 2.7 + sizeRand * 1.0;

    ctx.save();
    ctx.globalAlpha = alpha;

    const drawH = worldHeight * p.unitPx;
    const img = this.atlas?.get(kind) ?? (isTree ? this.atlas?.get('prop-tree') ?? null : null);

    // Sombra de contacto en suelo proporcional al tamaño
    const shadowR =
      kind === 'prop-lamp'
        ? 0.52
        : kind === 'prop-tree-tall'
          ? 0.85 + sizeRand * 0.2
          : kind === 'prop-tree-small'
            ? 0.68 + sizeRand * 0.18
            : 0.95 + sizeRand * 0.25;
    this.drawGroundShadow(ctx, worldX, z, shadowR, 0.42);

    if (kind === 'prop-lamp') {
      // Sutil halo luminoso sobre el borde de calzada bajo la farola
      const glowX = side * (distFromEdge - 0.85);
      const glowPt = this.project(glowX, 0, z);
      const glowR = Math.max(10, 1.35 * glowPt.unitPx);
      const lampGrad = ctx.createRadialGradient(glowPt.sx, glowPt.sy, 2, glowPt.sx, glowPt.sy, glowR);
      lampGrad.addColorStop(0, 'rgba(56, 189, 248, 0.24)');
      lampGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = lampGrad;
      ctx.beginPath();
      ctx.ellipse(glowPt.sx, glowPt.sy, glowR, glowR * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    if (img) {
      const ratio = img.naturalWidth / Math.max(1, img.naturalHeight);
      const drawW = drawH * ratio;
      const flipTree = isTree && Math.floor(distRand * 10) % 2 === 1;
      const shouldFlip = (side === 1 && kind === 'prop-lamp') || flipTree;
      if (shouldFlip) {
        ctx.translate(p.sx, p.sy);
        ctx.scale(-1, 1);
        ctx.drawImage(img, -drawW * 0.5, -drawH, drawW, drawH);
      } else {
        ctx.drawImage(img, p.sx - drawW * 0.5, p.sy - drawH, drawW, drawH);
      }
    } else {
      const w = drawH * (kind === 'prop-lamp' ? 0.22 : 0.48);
      ctx.fillStyle = isTree ? '#15803d' : '#1e293b';
      ctx.fillRect(p.sx - w * 0.5, p.sy - drawH, w, drawH);
    }
    ctx.restore();
  }

  private hashSeed(a: number, b: number, c: number): number {
    let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
    h = ((h ^ (h >> 13)) * 1274126177) | 0;
    return ((h ^ (h >> 16)) >>> 0) / 4294967295;
  }

  private drawPerspectiveBuilding(
    ctx: CanvasRenderingContext2D,
    side: -1 | 1,
    zFront: number,
    seed: number
  ): void {
    if (zFront <= -1.5 || zFront >= MAX_DRAW_Z) return;

    const alpha = Math.max(0, Math.min(1, (MAX_DRAW_Z - zFront) / 14));
    if (alpha <= 0.02) return;

    const style = Math.abs(seed) % 3;
    const hHash = this.hashSeed(seed, side, 1);
    const wHash = this.hashSeed(seed, side, 2);
    const xHash = this.hashSeed(seed, side, 3);
    const dHash = this.hashSeed(seed, side, 4);

    const innerX = 6.2 + xHash * 0.8;
    const widthW = 3.2 + wHash * 1.2;
    const depth = 4.2 + dHash * 1.2;
    const totalH =
      style === 0 ? 7.4 + hHash * 2.0 : style === 1 ? 5.4 + hHash * 1.4 : 6.2 + hHash * 2.0;

    const zF = Math.max(-1.4, zFront);
    const zB = Math.min(MAX_DRAW_Z + 8, zFront + depth);
    const xInner = side * innerX;
    const xOuter = side * (innerX + widthW);
    const neonColor = style === 2 ? '#ec4899' : '#22d3ee';

    ctx.save();
    ctx.globalAlpha = alpha;

    // Sombra/acera de contacto bajo el edificio
    const sFL = this.project(xInner - side * 0.35, 0, zF);
    const sFR = this.project(xOuter + side * 0.2, 0, zF);
    const sBL = this.project(xInner - side * 0.35, 0, zB);
    const sBR = this.project(xOuter + side * 0.2, 0, zB);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
    ctx.beginPath();
    ctx.moveTo(sFL.sx, sFL.sy);
    ctx.lineTo(sFR.sx, sFR.sy);
    ctx.lineTo(sBR.sx, sBR.sy);
    ctx.lineTo(sBL.sx, sBL.sy);
    ctx.closePath();
    ctx.fill();

    const drawBox = (bxInner: number, bxOuter: number, y0: number, y1: number, bzF: number, bzB: number, isCrown: boolean) => {
      const pFI0 = this.project(bxInner, y0, bzF);
      const pFI1 = this.project(bxInner, y1, bzF);
      const pFO0 = this.project(bxOuter, y0, bzF);
      const pBI0 = this.project(bxInner, y0, bzB);
      const pBI1 = this.project(bxInner, y1, bzB);

      // 1) Cara lateral mirando hacia la carretera (fuga real al punto de fuga central)
      const sideGrad = ctx.createLinearGradient(pFI0.sx, 0, pBI0.sx, 0);
      sideGrad.addColorStop(0, '#162238');
      sideGrad.addColorStop(1, '#0c1322');
      ctx.fillStyle = sideGrad;
      ctx.beginPath();
      ctx.moveTo(pFI0.sx, pFI0.sy);
      ctx.lineTo(pFI1.sx, pFI1.sy);
      ctx.lineTo(pBI1.sx, pBI1.sy);
      ctx.lineTo(pBI0.sx, pBI0.sy);
      ctx.closePath();
      ctx.fill();

      // Pilastras y borde de cornisa en cara lateral
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = Math.max(1, 0.05 * pFI0.unitPx);
      ctx.beginPath();
      ctx.moveTo(pFI1.sx, pFI1.sy);
      ctx.lineTo(pBI1.sx, pBI1.sy);
      ctx.stroke();

      // Ventanas micro-voxel en la cara lateral proyectadas en perspectiva
      const floorStep = 0.72;
      const sideCols = 4;
      const floors = Math.floor((y1 - y0 - 0.6) / floorStep);
      for (let f = 0; f < floors; f++) {
        const wy0 = y0 + 0.4 + f * floorStep;
        const wy1 = wy0 + 0.38;
        for (let c = 0; c < sideCols; c++) {
          const lit = this.hashSeed(seed + (isCrown ? 17 : 0), f, c + 10);
          if (lit < 0.36) continue;
          const t0 = 0.1 + (c / sideCols) * 0.8;
          const t1 = t0 + 0.14;
          const wz0 = bzF + (bzB - bzF) * t0;
          const wz1 = bzF + (bzB - bzF) * t1;
          const w00 = this.project(bxInner, wy0, wz0);
          const w01 = this.project(bxInner, wy1, wz0);
          const w11 = this.project(bxInner, wy1, wz1);
          const w10 = this.project(bxInner, wy0, wz1);

          ctx.fillStyle =
            lit > 0.78 ? 'rgba(34, 211, 238, 0.78)' : lit > 0.56 ? 'rgba(251, 191, 36, 0.76)' : 'rgba(51, 65, 85, 0.65)';
          ctx.beginPath();
          ctx.moveTo(w00.sx, w00.sy);
          ctx.lineTo(w01.sx, w01.sy);
          ctx.lineTo(w11.sx, w11.sy);
          ctx.lineTo(w10.sx, w10.sy);
          ctx.closePath();
          ctx.fill();
        }
      }

      // 2) Cara frontal mirando a la cámara (en z = bzF)
      const fLeft = Math.min(pFI0.sx, pFO0.sx);
      const fRight = Math.max(pFI0.sx, pFO0.sx);
      const fW = fRight - fLeft;
      const fTop = pFI1.sy;
      const fBot = pFI0.sy;
      const fH = fBot - fTop;

      const frontGrad = ctx.createLinearGradient(fLeft, fTop, fRight, fBot);
      frontGrad.addColorStop(0, '#24324a');
      frontGrad.addColorStop(0.5, '#1e293b');
      frontGrad.addColorStop(1, '#111827');
      ctx.fillStyle = frontGrad;
      ctx.fillRect(fLeft, fTop, fW, fH);

      // Arista vertical iluminada en la esquina interior hacia la carretera
      const edgeW = Math.max(1.5, 0.11 * pFI0.unitPx);
      ctx.fillStyle = 'rgba(125, 211, 252, 0.35)';
      ctx.fillRect(side === -1 ? fRight - edgeW : fLeft, fTop, edgeW, fH);

      // Cornisa superior y molduras metálicas
      const corniceH = Math.max(2, 0.18 * pFI0.unitPx);
      ctx.fillStyle = '#334155';
      ctx.fillRect(fLeft - 1, fTop, fW + 2, corniceH);

      // Franja neón horizontal cerca del coronamiento (estilo ciber)
      if (style === 2 || isCrown) {
        ctx.fillStyle = neonColor;
        ctx.fillRect(fLeft + 2, fTop + corniceH + 2, Math.max(2, fW - 4), Math.max(2, 0.11 * pFI0.unitPx));
      }

      // Ventanas frontales micro-voxel con marco oscuro
      const frontCols = isCrown ? 3 : 4;
      const colSpan = fW / (frontCols + 0.6);
      for (let f = 0; f < floors; f++) {
        const wy0 = y0 + 0.4 + f * floorStep;
        const wy1 = wy0 + 0.38;
        const pyTop = this.project(bxInner, wy1, bzF).sy;
        const pyBot = this.project(bxInner, wy0, bzF).sy;
        const winH = Math.max(1.5, pyBot - pyTop);
        const winW = Math.max(2, colSpan * 0.58);

        for (let c = 0; c < frontCols; c++) {
          const lit = this.hashSeed(seed + (isCrown ? 31 : 7), f, c);
          const wx = fLeft + colSpan * (0.45 + c);
          ctx.fillStyle = '#090e1a';
          ctx.fillRect(wx - 1, pyTop - 1, winW + 2, winH + 2);
          ctx.fillStyle =
            lit > 0.76
              ? 'rgba(56, 189, 248, 0.9)'
              : lit > 0.46
                ? 'rgba(251, 191, 36, 0.88)'
                : 'rgba(30, 41, 59, 0.9)';
          ctx.fillRect(wx, pyTop, winW, winH);
        }
      }

      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(fLeft, fTop, fW, fH);
    };

    const mainH = style === 0 ? totalH * 0.74 : totalH;
    drawBox(xInner, xOuter, 0, mainH, zF, zB, false);

    // Retranqueo superior en rascacielos (estilo 0) proyectado en misma perspectiva real
    if (style === 0) {
      const crownInner = side * (innerX + widthW * 0.18);
      const crownOuter = side * (innerX + widthW * 0.82);
      const crownFront = zF + depth * 0.16;
      const crownBack = zB - depth * 0.18;
      drawBox(crownInner, crownOuter, mainH, totalH, crownFront, crownBack, true);

      // Antenas voxel en lo alto con baliza luminosa
      const antX = (crownInner + crownOuter) * 0.5;
      const antZ = (crownFront + crownBack) * 0.5;
      const pBase = this.project(antX, totalH, antZ);
      const pTip = this.project(antX, totalH + 1.45, antZ);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1.5, 0.07 * pBase.unitPx);
      ctx.beginPath();
      ctx.moveTo(pBase.sx, pBase.sy);
      ctx.lineTo(pTip.sx, pTip.sy);
      ctx.stroke();

      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(pTip.sx, pTip.sy, Math.max(2, 0.11 * pTip.unitPx), 0, Math.PI * 2);
      ctx.fill();
    }

    // Neblina azulada atmosférica según lejanía
    const haze = Math.max(0, Math.min(0.42, (zFront - 16) / 70));
    if (haze > 0.02) {
      const pH0 = this.project(xInner, 0, zF);
      const pH1 = this.project(xOuter, totalH, zF);
      ctx.fillStyle = `rgba(11, 20, 42, ${haze.toFixed(2)})`;
      ctx.fillRect(Math.min(pH0.sx, pH1.sx) - 2, pH1.sy, Math.abs(pH1.sx - pH0.sx) + 4, pH0.sy - pH1.sy);
    }

    ctx.restore();
  }

  private drawGroundShadow(
    ctx: CanvasRenderingContext2D,
    worldX: number,
    z: number,
    radiusWorld: number,
    alpha = 0.45
  ): void {
    const p = this.project(worldX, 0, z);
    const rx = Math.max(6, radiusWorld * p.unitPx);
    const ry = Math.max(3, rx * 0.28);
    ctx.save();
    ctx.fillStyle = `rgba(2, 6, 23, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(p.sx, p.sy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawEntity(
    ctx: CanvasRenderingContext2D,
    ent: RunJumpEngine['entities'][number],
    timeSec: number
  ): void {
    const worldX = ent.spanAllLanes ? 0 : ent.lane * LANE_WORLD_STEP;
    const fadeIn = Math.max(0, Math.min(1, (MAX_DRAW_Z - ent.z) / 10));
    if (fadeIn <= 0.02) return;

    const pBase = this.project(worldX, 0, ent.z);
    ctx.save();
    ctx.globalAlpha = fadeIn;

    if (ent.kind === 'pillar') {
      this.drawGroundShadow(ctx, worldX, ent.z, 0.72, 0.52);
      const drawH = 2.25 * pBase.unitPx;
      this.drawSpriteOrBox(ctx, 'pillar', pBase.sx, pBase.sy, drawH, 0.36, '#ef4444');
    } else if (ent.kind === 'low_barrier') {
      const drawH = 0.78 * pBase.unitPx;
      const barrierLanes: Array<-1 | 0 | 1> = ent.spanAllLanes ? [-1, 0, 1] : [ent.lane];
      for (const bLane of barrierLanes) {
        const bx = bLane * LANE_WORLD_STEP;
        const pB = this.project(bx, 0, ent.z);
        this.drawGroundShadow(ctx, bx, ent.z, 1.05, 0.48);
        this.drawSpriteOrBox(ctx, 'low-barrier', pB.sx, pB.sy, drawH, 2.05, '#f97316', true);
      }
      if (ent.z > 2 && ent.z < 24) {
        this.drawActionCue(ctx, pBase.sx, pBase.sy - drawH - 12, '▲ SALTA', '#fb923c', pBase.unitPx);
      }
    } else if (ent.kind === 'high_gate') {
      const spanRatio = ent.spanAllLanes ? 6.9 / 2.25 : 2.15 / 2.25;
      const drawH = 2.25 * pBase.unitPx;
      const img = this.atlas?.get('high-gate') ?? null;
      if (img) {
        const naturalRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
        if (ent.spanAllLanes) {
          // 3-slice horizontal: columnas laterales sin deformar + travesaño central estirado
          const iw = img.naturalWidth;
          const ih = img.naturalHeight;
          const sliceSrc = Math.round(iw * 0.2);
          const midSrc = iw - sliceSrc * 2;
          const totalW = drawH * 3.05;
          const colW = drawH * naturalRatio * 0.22;
          const midW = Math.max(4, totalW - colW * 2);
          const leftX = pBase.sx - totalW * 0.5;
          const topY = pBase.sy - drawH;
          ctx.drawImage(img, 0, 0, sliceSrc, ih, leftX, topY, colW, drawH);
          ctx.drawImage(img, sliceSrc, 0, midSrc, ih, leftX + colW, topY, midW, drawH);
          ctx.drawImage(img, iw - sliceSrc, 0, sliceSrc, ih, leftX + colW + midW, topY, colW, drawH);
        } else {
          const targetW = drawH * naturalRatio;
          ctx.drawImage(img, pBase.sx - targetW * 0.5, pBase.sy - drawH, targetW, drawH);
        }
      } else {
        const fallbackW = drawH * (ent.spanAllLanes ? 3.1 : spanRatio);
        ctx.fillStyle = '#334155';
        ctx.fillRect(pBase.sx - fallbackW * 0.5, pBase.sy - drawH, 14, drawH);
        ctx.fillRect(pBase.sx + fallbackW * 0.5 - 14, pBase.sy - drawH, 14, drawH);
        ctx.fillStyle = '#ec4899';
        ctx.fillRect(pBase.sx - fallbackW * 0.5, pBase.sy - drawH, fallbackW, drawH * 0.34);
      }
    } else if (ent.kind === 'boost_coin') {
      const bob = Math.sin(timeSec * 5 + ent.id) * 0.14;
      const pFloat = this.project(worldX, 0.78 + bob, ent.z);
      this.drawGroundShadow(ctx, worldX, ent.z, 0.45, 0.32);
      const drawH = 0.92 * pFloat.unitPx;
      this.drawBoostAura(ctx, pFloat.sx, pFloat.sy - drawH * 0.5, drawH * 0.62, 'rgba(34, 211, 238, 0.35)');
      this.drawSpriteOrBox(ctx, 'boost-coin', pFloat.sx, pFloat.sy, drawH, 0.8, '#22d3ee');
    } else if (ent.kind === 'boost_air') {
      const bob = Math.sin(timeSec * 6 + ent.id) * 0.12;
      const pAir = this.project(worldX, 1.55 + bob, ent.z);
      this.drawGroundShadow(ctx, worldX, ent.z, 0.46, 0.25);

      const drawH = 0.96 * pAir.unitPx;
      this.drawBoostAura(ctx, pAir.sx, pAir.sy - drawH * 0.5, drawH * 0.72, 'rgba(251, 191, 36, 0.45)');
      this.drawSpriteOrBox(ctx, 'boost-air', pAir.sx, pAir.sy, drawH, 1.1, '#f59e0b');
      if (ent.z > 2 && ent.z < 28) {
        this.drawActionCue(ctx, pAir.sx, pAir.sy - drawH - 10, '▲ SALTA', '#fde047', pAir.unitPx);
      }
    } else if (ent.kind === 'boost_low') {
      const bob = Math.sin(timeSec * 5.5 + ent.id) * 0.06;
      const pLow = this.project(worldX, 0.22 + bob, ent.z);
      this.drawGroundShadow(ctx, worldX, ent.z, 0.55, 0.38);
      const drawH = 0.84 * pLow.unitPx;
      this.drawBoostAura(ctx, pLow.sx, pLow.sy - drawH * 0.5, drawH * 0.64, 'rgba(168, 85, 247, 0.42)');
      this.drawSpriteOrBox(ctx, 'boost-low', pLow.sx, pLow.sy, drawH, 1.0, '#a855f7');
      if (ent.z > 2 && ent.z < 26) {
        this.drawActionCue(ctx, pLow.sx, pLow.sy - drawH - 10, '▼ AGÁCHATE', '#e879f9', pLow.unitPx);
      }
    }

    ctx.restore();
  }

  private drawActionCue(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    text: string,
    color: string,
    unitPx: number
  ): void {
    const fontPx = Math.round(Math.max(12, Math.min(20, unitPx * 0.2)));
    ctx.save();
    ctx.font = `900 ${fontPx}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(7, 11, 20, 0.9)';
    ctx.strokeText(text, cx, cy);
    ctx.fillStyle = color;
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  private drawBoostAura(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    color: string
  ): void {
    const grad = ctx.createRadialGradient(cx, cy, radius * 0.1, cx, cy, radius);
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawSpriteOrBox(
    ctx: CanvasRenderingContext2D,
    key: SpriteKey,
    anchorX: number,
    bottomY: number,
    drawH: number,
    fallbackRatio: number,
    fallbackColor: string,
    preferWidthRatio = false
  ): void {
    const img = this.atlas?.get(key) ?? null;
    if (img) {
      const ratio = img.naturalWidth / Math.max(1, img.naturalHeight);
      const drawW = preferWidthRatio
        ? Math.max(drawH * ratio, drawH * fallbackRatio * 0.92)
        : drawH * ratio;
      ctx.drawImage(img, anchorX - drawW * 0.5, bottomY - drawH, drawW, drawH);
      return;
    }

    const w = drawH * fallbackRatio;
    ctx.fillStyle = fallbackColor;
    ctx.fillRect(anchorX - w * 0.5, bottomY - drawH, w, drawH);
  }

  private drawRunner(ctx: CanvasRenderingContext2D, engine: RunJumpEngine, timeSec: number): void {
    const worldX = engine.playerX * LANE_WORLD_STEP;
    const airLift = engine.jumpHeight * 1.42;
    const groundPt = this.project(worldX, 0, 0);
    const runnerPt = this.project(worldX, airLift, 0);

    // Sombra dinámica en suelo según altura del salto
    const shadowScale = Math.max(0.45, 1 - engine.jumpHeight * 0.42);
    this.drawGroundShadow(ctx, worldX, 0, 0.78 * shadowScale, 0.55 * shadowScale);

    // Elegir pose HD del corredor
    let poseKey: SpriteKey;
    if (engine.jumpHeight > 0.14) {
      poseKey = 'runner-jump';
    } else if (engine.isDucking) {
      poseKey = 'runner-duck';
    } else {
      const stride = Math.floor(engine.jogPhase / Math.PI) % 2;
      poseKey = stride === 0 ? 'runner-run-1' : 'runner-run-2';
    }

    const jogBouncePx =
      engine.jumpHeight > 0.14 || engine.isDucking
        ? 0
        : Math.abs(Math.sin(engine.jogPhase)) * (5 + engine.jogIntensity * 8);

    const drawH =
      poseKey === 'runner-duck'
        ? 0.98 * runnerPt.unitPx
        : poseKey === 'runner-jump'
          ? 1.38 * runnerPt.unitPx
          : 1.56 * runnerPt.unitPx;

    ctx.save();
    ctx.translate(runnerPt.sx, runnerPt.sy - jogBouncePx);

    if (engine.stumbleTimer > 0) {
      ctx.rotate(Math.sin(timeSec * 36) * 0.11);
      ctx.globalAlpha = 0.72 + Math.sin(timeSec * 40) * 0.25;
    } else if (engine.invulnTimer > 0) {
      ctx.globalAlpha = Math.floor(timeSec * 16) % 2 === 0 ? 0.55 : 0.95;
    }

    // Aura de Turbo Escudo x2
    if (engine.shieldTimer > 0) {
      const shieldCy = -drawH * 0.52;
      const ringR = drawH * 0.58;
      const glow = ctx.createRadialGradient(0, shieldCy, ringR * 0.3, 0, shieldCy, ringR * 1.15);
      glow.addColorStop(0, 'rgba(251, 191, 36, 0.24)');
      glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, shieldCy, ringR * 1.15, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(251, 191, 36, 0.82)';
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 8]);
      ctx.lineDashOffset = -timeSec * 60;
      ctx.beginPath();
      ctx.arc(0, shieldCy, ringR * 0.95, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const img = this.atlas?.get(poseKey) ?? null;
    if (img) {
      const ratio = img.naturalWidth / Math.max(1, img.naturalHeight);
      const drawW = drawH * ratio;
      ctx.drawImage(img, -drawW * 0.5, -drawH, drawW, drawH);
    } else {
      const w = drawH * 0.48;
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-w * 0.5, -drawH, w, drawH);
    }

    // Pequeño halo de impacto en el suelo cuando choca
    if (engine.stumbleTimer > 0) {
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.75)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(groundPt.sx, groundPt.sy, 68, 18, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      ctx.restore();
    }
  }
}
