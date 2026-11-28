import type { TetrominoKind } from '../types';
import { COLORS, LOGICAL_HEIGHT, LOGICAL_WIDTH, PLAYFIELD_TOP } from './constants';
import type { CameraBackgroundOverlay } from './renderer';
import type { SpriteAtlas, SpriteKey } from './spriteAtlas';
import { BOARD_COLS, BOARD_ROWS, getPieceCells, type TetrisEngine } from './tetrisEngine';
import { formatCountdown } from './timeFormat';

const CELL_SIZE = 30;
const BOARD_W = BOARD_COLS * CELL_SIZE; // 300
const BOARD_H = BOARD_ROWS * CELL_SIZE; // 600
const BOARD_X = (LOGICAL_WIDTH - BOARD_W) * 0.5; // 490
const BOARD_Y = 72;

const PIECE_COLOR: Record<TetrominoKind, string> = {
  I: '#22d3ee',
  O: '#facc15',
  T: '#a855f7',
  S: '#22c55e',
  Z: '#ef4444',
  J: '#3b82f6',
  L: '#f97316'
};

const PIECE_SPRITE: Record<TetrominoKind, SpriteKey> = {
  I: 'tetris-i',
  O: 'tetris-o',
  T: 'tetris-t',
  S: 'tetris-s',
  Z: 'tetris-z',
  J: 'tetris-j',
  L: 'tetris-l'
};

interface LineParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

export class TetrisRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: SpriteAtlas;
  private readonly particles: LineParticle[] = [];

  constructor(canvas: HTMLCanvasElement, atlas: SpriteAtlas) {
    this.canvas = canvas;
    this.atlas = atlas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el contexto Canvas 2D para Tetris.');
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

  triggerLineParticles(rows: number[]): void {
    for (const row of rows) {
      const py = BOARD_Y + (row + 0.5) * CELL_SIZE;
      for (let col = 0; col < BOARD_COLS; col++) {
        const px = BOARD_X + (col + 0.5) * CELL_SIZE;
        for (let i = 0; i < 2; i++) {
          const ang = (Math.random() - 0.5) * Math.PI * 1.4;
          const speed = 110 + Math.random() * 190;
          const maxLife = 0.4 + Math.random() * 0.25;
          this.particles.push({
            x: px,
            y: py,
            vx: Math.cos(ang) * speed,
            vy: -Math.abs(Math.sin(ang)) * speed - 60,
            size: 6 + Math.random() * 6,
            color: i % 2 === 0 ? '#38bdf8' : '#fbbf24',
            life: maxLife,
            maxLife
          });
        }
      }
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
      p.vy += 450 * dtSec;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
    }
  }

  render(
    engine: TetrisEngine,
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

    this.drawBackdrop(ctx, cameraBg);
    this.drawBoard(ctx, engine, timeSec);
    this.drawLeftHud(ctx, engine);
    this.drawRightHud(ctx, engine);
    this.drawBodyTrackIndicator(ctx, engine);
    this.drawParticles(ctx);

    if (engine.lastFeedback) {
      const alpha = Math.min(1, engine.lastFeedback.timer * 1.8);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '700 28px "Silkscreen", monospace';
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(7, 11, 20, 0.9)';
      ctx.strokeText(engine.lastFeedback.text, BOARD_X + BOARD_W * 0.5, BOARD_Y + 72);
      ctx.fillStyle = engine.lastFeedback.color;
      ctx.fillText(engine.lastFeedback.text, BOARD_X + BOARD_W * 0.5, BOARD_Y + 72);
      ctx.restore();
    }

    if (engine.topOutFlashTimer > 0) {
      const alpha = Math.min(0.35, engine.topOutFlashTimer * 0.8);
      ctx.fillStyle = `rgba(239, 68, 68, ${alpha})`;
      ctx.fillRect(BOARD_X, BOARD_Y, BOARD_W, BOARD_H);
    }

    ctx.restore();
  }

  private drawBackdrop(ctx: CanvasRenderingContext2D, cameraBg?: CameraBackgroundOverlay): void {
    const camOpacity = cameraBg ? Math.max(0, Math.min(1, cameraBg.opacity)) : 0;
    if (
      cameraBg &&
      camOpacity > 0.01 &&
      cameraBg.cameraReady &&
      cameraBg.video &&
      cameraBg.video.readyState >= 2 &&
      cameraBg.video.videoWidth > 0
    ) {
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
      ctx.globalAlpha = 0.22 + camOpacity * 0.48;
      ctx.translate(drawX + drawW, drawY);
      ctx.scale(-1, 1);
      ctx.drawImage(cameraBg.video, 0, 0, drawW, drawH);
      ctx.restore();
    }

    const grad = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    const dim = 0.88 - camOpacity * 0.36;
    grad.addColorStop(0, `rgba(20, 18, 16, ${dim.toFixed(2)})`);
    grad.addColorStop(0.5, `rgba(29, 27, 24, ${(dim - 0.08).toFixed(2)})`);
    grad.addColorStop(1, `rgba(20, 18, 16, ${dim.toFixed(2)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    if (
      cameraBg &&
      camOpacity > 0.01 &&
      cameraBg.cameraReady &&
      cameraBg.video &&
      cameraBg.video.readyState >= 2 &&
      cameraBg.video.videoWidth > 0
    ) {
      this.drawCameraReferences(ctx, cameraBg);
    }
  }

  private drawCameraReferences(ctx: CanvasRenderingContext2D, cameraBg: CameraBackgroundOverlay): void {
    const vw = cameraBg.video!.videoWidth;
    const vh = cameraBg.video!.videoHeight;
    const laneLeftNorm = Math.max(0, cameraBg.lane.laneCenter - cameraBg.lane.laneWidth * 0.5);
    const laneRightNorm = Math.min(1, cameraBg.lane.laneCenter + cameraBg.lane.laneWidth * 0.5);
    const effWidthNorm = Math.max(0.2, laneRightNorm - laneLeftNorm);

    const scaleX = LOGICAL_WIDTH / (effWidthNorm * vw);
    const drawW = vw * scaleX;
    const drawH = vh * scaleX;
    const drawX = -laneLeftNorm * drawW;
    const drawY = PLAYFIELD_TOP + (LOGICAL_HEIGHT - PLAYFIELD_TOP - drawH) * 0.5;

    const toCanvasX = (nx: number) => drawX + nx * drawW;
    const toCanvasY = (ny: number) => drawY + ny * drawH;

    // Guías discontinuas de los límites útiles mapeados a los bordes del tablero
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 82, 27, 0.36)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(BOARD_X, BOARD_Y);
    ctx.lineTo(BOARD_X, BOARD_Y + BOARD_H);
    ctx.moveTo(BOARD_X + BOARD_W, BOARD_Y);
    ctx.lineTo(BOARD_X + BOARD_W, BOARD_Y + BOARD_H);
    ctx.stroke();
    ctx.setLineDash([]);

    const { overlayPoints, source } = cameraBg.sample;
    const drawSegment = (
      a: { x: number; y: number } | null,
      b: { x: number; y: number } | null,
      color: string
    ) => {
      if (!a || !b) return;
      const ax = toCanvasX(a.x);
      const ay = toCanvasY(a.y);
      const bx = toCanvasX(b.x);
      const by = toCanvasY(b.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      for (const [px, py] of [
        [ax, ay],
        [bx, by]
      ]) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(px, py, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    if (source === 'hips') {
      drawSegment(overlayPoints.leftHip, overlayPoints.rightHip, 'rgba(105, 222, 110, 0.8)');
    } else if (source === 'shoulders') {
      drawSegment(overlayPoints.leftShoulder, overlayPoints.rightShoulder, 'rgba(235, 184, 61, 0.8)');
    }

    if (overlayPoints.activeMid) {
      const cx = toCanvasX(overlayPoints.activeMid.x);
      const cy = toCanvasY(overlayPoints.activeMid.y);
      ctx.fillStyle = source === 'hips' ? '#69DE6E' : '#EBB83D';
      ctx.strokeStyle = '#EFECE4';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawCell(
    ctx: CanvasRenderingContext2D,
    px: number,
    py: number,
    size: number,
    kind: TetrominoKind,
    alpha = 1
  ): void {
    const sprite = this.atlas.get(PIECE_SPRITE[kind]);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (sprite) {
      ctx.drawImage(sprite, px, py, size, size);
    } else {
      ctx.fillStyle = PIECE_COLOR[kind];
      ctx.fillRect(px + 1, py + 1, size - 2, size - 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fillRect(px + 1, py + 1, size - 2, 4);
    }
    ctx.restore();
  }

  private drawBoard(ctx: CanvasRenderingContext2D, engine: TetrisEngine, timeSec: number): void {
    // Marco exterior neón cepillado
    ctx.save();
    ctx.fillStyle = 'rgba(9, 15, 30, 0.92)';
    ctx.fillRect(BOARD_X - 8, BOARD_Y - 8, BOARD_W + 16, BOARD_H + 16);

    ctx.strokeStyle = engine.isFastDropping
      ? 'rgba(249, 115, 22, 0.85)'
      : 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = 3;
    ctx.strokeRect(BOARD_X - 4, BOARD_Y - 4, BOARD_W + 8, BOARD_H + 8);

    // Columnas resaltadas bajo la pieza activa para guiar colocación
    const activeCells = getPieceCells(engine.active.kind, engine.active.rotation);
    const activeCols = new Set(activeCells.map(([cx]) => engine.active.x + cx));
    for (const col of activeCols) {
      if (col < 0 || col >= BOARD_COLS) continue;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.05)';
      ctx.fillRect(BOARD_X + col * CELL_SIZE, BOARD_Y, CELL_SIZE, BOARD_H);
    }

    // Rejilla sutil
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    for (let c = 1; c < BOARD_COLS; c++) {
      const x = BOARD_X + c * CELL_SIZE;
      ctx.beginPath();
      ctx.moveTo(x, BOARD_Y);
      ctx.lineTo(x, BOARD_Y + BOARD_H);
      ctx.stroke();
    }
    for (let r = 1; r < BOARD_ROWS; r++) {
      const y = BOARD_Y + r * CELL_SIZE;
      ctx.beginPath();
      ctx.moveTo(BOARD_X, y);
      ctx.lineTo(BOARD_X + BOARD_W, y);
      ctx.stroke();
    }

    // Bloques fijados en tablero
    for (let r = 0; r < BOARD_ROWS; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        const kind = engine.board[r][c];
        if (!kind) continue;
        this.drawCell(ctx, BOARD_X + c * CELL_SIZE, BOARD_Y + r * CELL_SIZE, CELL_SIZE, kind);
      }
    }

    // Ghost piece en ghostY
    if (engine.ghostY > engine.active.y) {
      const ghostColor = PIECE_COLOR[engine.active.kind];
      for (const [cx, cy] of activeCells) {
        const gx = BOARD_X + (engine.active.x + cx) * CELL_SIZE;
        const gy = BOARD_Y + (engine.ghostY + cy) * CELL_SIZE;
        ctx.fillStyle = 'rgba(248, 250, 252, 0.08)';
        ctx.fillRect(gx + 2, gy + 2, CELL_SIZE - 4, CELL_SIZE - 4);
        ctx.strokeStyle = ghostColor;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 2;
        ctx.strokeRect(gx + 2, gy + 2, CELL_SIZE - 4, CELL_SIZE - 4);
        ctx.globalAlpha = 1;
      }
    }

    // Pieza activa
    for (const [cx, cy] of activeCells) {
      const row = engine.active.y + cy;
      if (row < 0) continue;
      const px = BOARD_X + (engine.active.x + cx) * CELL_SIZE;
      const py = BOARD_Y + row * CELL_SIZE;
      this.drawCell(ctx, px, py, CELL_SIZE, engine.active.kind);
    }

    // Flash de líneas limpiadas
    if (engine.clearFlashTimer > 0) {
      const alpha = (engine.clearFlashTimer / 0.28) * (0.65 + Math.sin(timeSec * 40) * 0.25);
      ctx.fillStyle = `rgba(224, 242, 254, ${Math.min(0.85, Math.max(0, alpha))})`;
      for (const row of engine.clearFlashRows) {
        ctx.fillRect(BOARD_X, BOARD_Y + row * CELL_SIZE, BOARD_W, CELL_SIZE);
      }
    }

    ctx.restore();
  }

  private drawBodyTrackIndicator(ctx: CanvasRenderingContext2D, engine: TetrisEngine): void {
    const barY = BOARD_Y + BOARD_H + 16;
    const barH = 14;
    ctx.save();

    // Rail graduado de 10 columnas
    ctx.fillStyle = 'rgba(20, 18, 16, 0.94)';
    ctx.fillRect(BOARD_X, barY, BOARD_W, barH);

    // Resaltar columnas ocupadas por la pieza activa
    const activeCells = getPieceCells(engine.active.kind, engine.active.rotation);
    const activeCols = new Set(activeCells.map(([cx]) => engine.active.x + cx));
    for (const col of activeCols) {
      if (col < 0 || col >= BOARD_COLS) continue;
      ctx.fillStyle = engine.isFastDropping
        ? 'rgba(255, 82, 27, 0.28)'
        : 'rgba(56, 189, 248, 0.24)';
      ctx.fillRect(BOARD_X + col * CELL_SIZE + 1, barY + 1, CELL_SIZE - 2, barH - 2);
    }

    // Marcas de división por columna
    ctx.strokeStyle = 'rgba(168, 161, 148, 0.28)';
    ctx.lineWidth = 1;
    for (let c = 1; c < BOARD_COLS; c++) {
      const gx = BOARD_X + c * CELL_SIZE;
      ctx.beginPath();
      ctx.moveTo(gx, barY);
      ctx.lineTo(gx, barY + barH);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(168, 161, 148, 0.45)';
    ctx.strokeRect(BOARD_X, barY, BOARD_W, barH);

    // Guía vertical tenue desde el cursor corporal hasta la base del tablero
    const markerX = BOARD_X + engine.playerBoardCol * CELL_SIZE;
    const accent = engine.isFastDropping ? '#FF521B' : '#22d3ee';
    ctx.strokeStyle = engine.isFastDropping
      ? 'rgba(255, 82, 27, 0.45)'
      : 'rgba(34, 211, 238, 0.45)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(markerX, BOARD_Y + BOARD_H);
    ctx.lineTo(markerX, barY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Cursor corporal 1:1 en unidades de columna
    ctx.fillStyle = accent;
    ctx.fillRect(markerX - 10, barY - 2, 20, barH + 4);
    ctx.strokeStyle = '#EFECE4';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(markerX - 10, barY - 2, 20, barH + 4);
    ctx.restore();
  }

  private drawPanelBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.26)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
  }

  private drawLeftHud(ctx: CanvasRenderingContext2D, engine: TetrisEngine): void {
    const px = 130;
    const pw = 300;
    this.drawPanelBox(ctx, px, BOARD_Y, pw, 405);

    ctx.save();
    ctx.textAlign = 'left';

    ctx.fillStyle = '#A8A194';
    ctx.font = '700 13px "Chakra Petch", system-ui, sans-serif';
    ctx.fillText('PUNTOS', px + 22, BOARD_Y + 34);
    ctx.fillStyle = '#EFECE4';
    ctx.font = '700 32px "Silkscreen", monospace';
    ctx.fillText(engine.score.toLocaleString('es-ES'), px + 22, BOARD_Y + 76);

    const secs = Math.ceil(engine.remainingTime);
    ctx.fillStyle = '#A8A194';
    ctx.font = '700 13px "Chakra Petch", system-ui, sans-serif';
    ctx.fillText('TIEMPO', px + 22, BOARD_Y + 122);
    ctx.fillStyle = secs <= 10 ? '#E8453C' : '#FF521B';
    ctx.font = '700 30px "Silkscreen", monospace';
    ctx.fillText(formatCountdown(engine.remainingTime), px + 22, BOARD_Y + 160);

    ctx.fillStyle = '#A8A194';
    ctx.font = '700 13px "Chakra Petch", system-ui, sans-serif';
    ctx.fillText('LÍNEAS · NIVEL', px + 22, BOARD_Y + 206);
    ctx.fillStyle = '#EFECE4';
    ctx.font = '700 20px "Silkscreen", monospace';
    ctx.fillText(`${engine.linesCleared}  ·  Nv.${engine.level}`, px + 22, BOARD_Y + 236);

    // Píldoras de gestos corporales activos
    const drawPill = (py: number, label: string, active: boolean, activeColor: string) => {
      ctx.fillStyle = active ? activeColor : 'rgba(39, 36, 32, 0.85)';
      ctx.fillRect(px + 20, py, pw - 40, 36);
      ctx.strokeStyle = active ? '#EFECE4' : 'rgba(96, 89, 79, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 20, py, pw - 40, 36);
      ctx.fillStyle = active ? '#141210' : '#EFECE4';
      ctx.font = '700 13px "Chakra Petch", system-ui, sans-serif';
      ctx.fillText(label, px + 34, py + 23);
    };

    drawPill(BOARD_Y + 262, '◀ ▶ DESPLÁZATE · MOVER', false, '#38bdf8');
    drawPill(BOARD_Y + 306, '▲ SALTA · GIRAR PIEZA', engine.jumpVisualTimer > 0, '#38bdf8');
    drawPill(BOARD_Y + 350, '▼ AGÁCHATE · CAÍDA RÁPIDA', engine.isFastDropping, '#f97316');

    ctx.restore();
  }

  private drawRightHud(ctx: CanvasRenderingContext2D, engine: TetrisEngine): void {
    const px = BOARD_X + BOARD_W + 60; // 850
    const pw = 280;
    this.drawPanelBox(ctx, px, BOARD_Y, pw, 365);

    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#A8A194';
    ctx.font = '700 13px "Chakra Petch", system-ui, sans-serif';
    ctx.fillText('SIGUIENTES PIEZAS', px + 22, BOARD_Y + 34);

    // Dibujar las 2 próximas piezas en micro-voxel HD
    for (let idx = 0; idx < 2; idx++) {
      const kind = engine.nextQueue[idx];
      if (!kind) continue;
      const boxY = BOARD_Y + 54 + idx * 108;
      ctx.fillStyle = 'rgba(7, 11, 20, 0.55)';
      ctx.fillRect(px + 22, boxY, pw - 44, 92);

      const cells = getPieceCells(kind, 0);
      let maxC = 0;
      let maxR = 0;
      for (const [c, r] of cells) {
        if (c > maxC) maxC = c;
        if (r > maxR) maxR = r;
      }
      const previewSize = 24;
      const pieceW = (maxC + 1) * previewSize;
      const pieceH = (maxR + 1) * previewSize;
      const startX = px + pw * 0.5 - pieceW * 0.5;
      const startY = boxY + 46 - pieceH * 0.5;
      for (const [c, r] of cells) {
        this.drawCell(ctx, startX + c * previewSize, startY + r * previewSize, previewSize, kind);
      }
    }

    ctx.fillStyle = '#A8A194';
    ctx.font = '700 13px "Chakra Petch", system-ui, sans-serif';
    ctx.fillText('PUNTUACIÓN', px + 22, BOARD_Y + 294);
    ctx.fillStyle = '#EFECE4';
    ctx.font = '600 14px "Chakra Petch", system-ui, sans-serif';
    ctx.fillText('1 línea = 100 · Doble = 300', px + 22, BOARD_Y + 318);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('Triple = 500 · TETRIS = 800', px + 22, BOARD_Y + 340);

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      ctx.restore();
    }
  }
}
