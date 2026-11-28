import type { LaneConfig, TrackingSample } from '../types';
import {
  BALL_RESPAWN_DELAY_SEC,
  COLORS,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  PADDLE_Y,
  PLAYFIELD_LEFT,
  PLAYFIELD_RIGHT,
  PLAYFIELD_TOP,
  POWER_COOLDOWN_SEC,
  POWER_DURATION_SEC
} from './constants';
import type { ArkanoidEngine } from './engine';
import type { SpriteAtlas, SpriteKey } from './spriteAtlas';
import { formatCountdown } from './timeFormat';

export interface CameraBackgroundOverlay {
  video: HTMLVideoElement | null;
  cameraReady: boolean;
  lane: LaneConfig;
  sample: TrackingSample;
  opacity: number;
}

export class GameRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: SpriteAtlas | undefined;

  constructor(canvas: HTMLCanvasElement, atlas?: SpriteAtlas) {
    this.canvas = canvas;
    this.atlas = atlas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el contexto Canvas 2D.');
    }
    this.ctx = ctx;
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  render(engine: ArkanoidEngine, cameraBg?: CameraBackgroundOverlay): void {
    this.resize();
    const { ctx, canvas } = this;
    const width = canvas.width;
    const height = canvas.height;

    ctx.save();
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, width, height);

    // Ajuste tipo contain centrado a 1280x720
    const scale = Math.min(width / LOGICAL_WIDTH, height / LOGICAL_HEIGHT);
    const offsetX = (width - LOGICAL_WIDTH * scale) * 0.5;
    const offsetY = (height - LOGICAL_HEIGHT * scale) * 0.5;

    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    if (engine.shakeTimer > 0) {
      const mag = engine.shakeTimer * 28;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    this.drawBackground(ctx, engine, cameraBg);
    this.drawBricks(ctx, engine);
    this.drawParticles(ctx, engine);
    this.drawPaddle(ctx, engine);
    this.drawBall(ctx, engine);
    if (engine.respawnTimer > 0) {
      this.drawServePrompt(ctx, engine);
    }
    this.drawFloatingTexts(ctx, engine);
    this.drawHud(ctx, engine);
    this.drawPowerStatus(ctx, engine);
    this.drawTrackingStatus(ctx, engine);

    if (engine.missFlashTimer > 0) {
      const alpha = Math.min(0.45, engine.missFlashTimer * 1.2);
      const grad = ctx.createLinearGradient(0, LOGICAL_HEIGHT - 90, 0, LOGICAL_HEIGHT);
      grad.addColorStop(0, 'rgba(239, 68, 68, 0)');
      grad.addColorStop(1, `rgba(239, 68, 68, ${alpha})`);
      ctx.fillStyle = grad;
      ctx.fillRect(PLAYFIELD_LEFT, LOGICAL_HEIGHT - 90, PLAYFIELD_RIGHT - PLAYFIELD_LEFT, 90);
    }

    ctx.restore();
  }

  private drawBackground(
    ctx: CanvasRenderingContext2D,
    engine: ArkanoidEngine,
    cameraBg?: CameraBackgroundOverlay
  ): void {
    const playfieldHeight = LOGICAL_HEIGHT - PLAYFIELD_TOP;
    const camOpacity = cameraBg ? Math.max(0, Math.min(1, cameraBg.opacity)) : 0;

    // Fondo de cámara degradado alineado 1:1 con el recorrido real del centro de la pala
    if (
      cameraBg &&
      camOpacity > 0.01 &&
      cameraBg.cameraReady &&
      cameraBg.video &&
      cameraBg.video.readyState >= 2 &&
      cameraBg.video.videoWidth > 0 &&
      cameraBg.video.videoHeight > 0
    ) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, PLAYFIELD_TOP, LOGICAL_WIDTH, playfieldHeight);
      ctx.clip();

      const vw = cameraBg.video.videoWidth;
      const vh = cameraBg.video.videoHeight;

      const laneLeftNorm = Math.max(
        0,
        cameraBg.lane.laneCenter - cameraBg.lane.laneWidth * 0.5
      );
      const laneRightNorm = Math.min(
        1,
        cameraBg.lane.laneCenter + cameraBg.lane.laneWidth * 0.5
      );
      const effWidthNorm = Math.max(0.2, laneRightNorm - laneLeftNorm);

      // Mapea [laneLeftNorm, laneRightNorm] exactamente al recorrido real de la pala dentro del carril
      const paddleHalf = engine.paddle.width * 0.5;
      const spanPx = PLAYFIELD_RIGHT - PLAYFIELD_LEFT - engine.paddle.width;
      const srcSliceW = effWidthNorm * vw;
      const scaleX = spanPx / srcSliceW;
      const drawW = vw * scaleX;
      const drawH = vh * scaleX;
      const drawX = PLAYFIELD_LEFT + paddleHalf - laneLeftNorm * drawW;
      const drawY = PLAYFIELD_TOP + (playfieldHeight - drawH) * 0.5;

      ctx.save();
      ctx.translate(drawX + drawW, drawY);
      ctx.scale(-1, 1);
      ctx.drawImage(cameraBg.video, 0, 0, drawW, drawH);
      ctx.restore();

      // Degradado vertical regulado por camOpacity (mayor opacidad arriba para leer bloques)
      const topAlpha = 1 - camOpacity * 0.34;
      const midAlpha = 1 - camOpacity * 0.88;
      const bottomAlpha = 1 - camOpacity * 0.42;
      const grad = ctx.createLinearGradient(0, PLAYFIELD_TOP, 0, LOGICAL_HEIGHT);
      grad.addColorStop(0, `rgba(7, 11, 20, ${topAlpha.toFixed(2)})`);
      grad.addColorStop(0.32, `rgba(7, 11, 20, ${Math.min(0.95, midAlpha + 0.16).toFixed(2)})`);
      grad.addColorStop(0.58, `rgba(7, 11, 20, ${midAlpha.toFixed(2)})`);
      grad.addColorStop(0.84, `rgba(7, 11, 20, ${Math.min(0.95, bottomAlpha - 0.08).toFixed(2)})`);
      grad.addColorStop(1, `rgba(7, 11, 20, ${bottomAlpha.toFixed(2)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, PLAYFIELD_TOP, LOGICAL_WIDTH, playfieldHeight);

      this.drawCameraReferences(ctx, cameraBg, drawX, drawY, drawW, drawH);
      ctx.restore();
    }

    // Bandas oscuras exteriores y carriles físicos reales de rebote
    ctx.fillStyle = 'rgba(20, 18, 16, 0.72)';
    ctx.fillRect(0, PLAYFIELD_TOP, PLAYFIELD_LEFT, playfieldHeight);
    ctx.fillRect(PLAYFIELD_RIGHT, PLAYFIELD_TOP, LOGICAL_WIDTH - PLAYFIELD_RIGHT, playfieldHeight);

    ctx.save();
    ctx.shadowColor = 'rgba(255, 82, 27, 0.45)';
    ctx.shadowBlur = 10;
    ctx.strokeStyle = COLORS.fireball;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(PLAYFIELD_LEFT, PLAYFIELD_TOP);
    ctx.lineTo(PLAYFIELD_LEFT, LOGICAL_HEIGHT);
    ctx.moveTo(PLAYFIELD_RIGHT, PLAYFIELD_TOP);
    ctx.lineTo(PLAYFIELD_RIGHT, LOGICAL_HEIGHT);
    ctx.stroke();
    ctx.restore();

    // Cabecera superior separada visualmente
    ctx.fillStyle = COLORS.bgPanel;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, PLAYFIELD_TOP);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, PLAYFIELD_TOP);
    ctx.lineTo(LOGICAL_WIDTH, PLAYFIELD_TOP);
    ctx.stroke();

    // Guías sutiles dentro del área útil [PLAYFIELD_LEFT, PLAYFIELD_RIGHT]
    ctx.strokeStyle = COLORS.gridLine;
    ctx.lineWidth = 1.5;
    const playfieldWidth = PLAYFIELD_RIGHT - PLAYFIELD_LEFT;
    for (const frac of [0.25, 0.5, 0.75]) {
      const x = PLAYFIELD_LEFT + playfieldWidth * frac;
      ctx.beginPath();
      ctx.moveTo(x, PLAYFIELD_TOP);
      ctx.lineTo(x, LOGICAL_HEIGHT);
      ctx.stroke();
    }
  }

  private drawCameraReferences(
    ctx: CanvasRenderingContext2D,
    cameraBg: CameraBackgroundOverlay,
    drawX: number,
    drawY: number,
    drawW: number,
    drawH: number
  ): void {
    const toCanvasX = (nx: number) => drawX + nx * drawW;
    const toCanvasY = (ny: number) => drawY + ny * drawH;

    const { overlayPoints, source } = cameraBg.sample;

    // Segmento de referencia de caderas (o hombros en fallback)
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
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    if (source === 'hips') {
      drawSegment(overlayPoints.leftHip, overlayPoints.rightHip, 'rgba(16, 185, 129, 0.85)');
    } else if (source === 'shoulders') {
      drawSegment(
        overlayPoints.leftShoulder,
        overlayPoints.rightShoulder,
        'rgba(245, 158, 11, 0.85)'
      );
    }

    // Retícula principal en el punto que controla la pala + línea guía vertical hacia la pala
    if (overlayPoints.activeMid) {
      const cx = toCanvasX(overlayPoints.activeMid.x);
      const cy = toCanvasY(overlayPoints.activeMid.y);
      const isHips = source === 'hips';
      const accent = isHips ? COLORS.emerald : COLORS.edgeGold;

      ctx.strokeStyle = isHips ? 'rgba(16, 185, 129, 0.45)' : 'rgba(245, 158, 11, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, PADDLE_Y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = accent;
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.9)';
      ctx.lineWidth = 2.5;
      ctx.fillRect(cx - 10, cy - 10, 20, 20);
      ctx.strokeRect(cx - 10, cy - 10, 20, 20);

      ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
      ctx.font = '800 13px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(isHips ? 'CINTURA' : 'HOMBROS', cx, cy - 17);
    }
  }

  private drawBricks(ctx: CanvasRenderingContext2D, engine: ArkanoidEngine): void {
    for (const brick of engine.bricks) {
      ctx.save();
      const spriteKey: SpriteKey = brick.isTarget
        ? 'brick-target'
        : brick.maxHp > 1
          ? 'brick-armored'
          : brick.isEdgeBonus
            ? 'brick-gold'
            : 'brick-cyan';
      const sprite = this.atlas?.get(spriteKey) ?? null;

      if (sprite) {
        ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
        ctx.fillRect(brick.x + 2, brick.y + 5, brick.width, brick.height);
        ctx.drawImage(sprite, brick.x, brick.y, brick.width, brick.height);

        if (brick.maxHp > 1 && brick.hp === 1) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.fillRect(brick.x + brick.width * 0.34, brick.y + 7, 5, 8);
          ctx.fillRect(brick.x + brick.width * 0.44, brick.y + 13, 7, 8);
          ctx.fillRect(brick.x + brick.width * 0.56, brick.y + 18, 5, 7);
        }

        if (brick.hitFlash > 0) {
          ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.75, brick.hitFlash * 2.2)})`;
          ctx.fillRect(brick.x, brick.y, brick.width, brick.height);
        }
        ctx.restore();
        continue;
      }

      const baseColor =
        brick.hitFlash > 0 ? '#FFFFFF' : brick.isTarget ? COLORS.target : brick.color;

      // Extrusión voxel inferior 3D (6 px de canto oscuro)
      ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
      ctx.fillRect(brick.x + 2, brick.y + 6, brick.width, brick.height);

      // Cara principal voxel
      ctx.fillStyle = baseColor;
      ctx.fillRect(brick.x, brick.y, brick.width, brick.height);

      // Bisel superior luminoso
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fillRect(brick.x, brick.y, brick.width, 6);

      // Sombra lateral derecha voxel
      ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
      ctx.fillRect(brick.x + brick.width - 5, brick.y + 6, 5, brick.height - 6);

      if (brick.isTarget) {
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 3;
        ctx.strokeRect(brick.x + 1.5, brick.y + 1.5, brick.width - 3, brick.height - 3);

        ctx.fillStyle = '#FEF08A';
        ctx.font = '900 16px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('★', brick.x + brick.width * 0.5, brick.y + brick.height * 0.5 + 1);
      } else if (brick.isEdgeBonus) {
        ctx.strokeStyle = '#FEF3C7';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(brick.x + 2, brick.y + 2, brick.width - 4, brick.height - 4);
      } else if (brick.maxHp > 1) {
        // Remaches voxel en esquinas o grieta pixelada si ya tiene 1 HP
        if (brick.hp === 1) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
          ctx.fillRect(brick.x + brick.width * 0.34, brick.y + 8, 6, 8);
          ctx.fillRect(brick.x + brick.width * 0.44, brick.y + 14, 8, 8);
          ctx.fillRect(brick.x + brick.width * 0.56, brick.y + 20, 6, 8);
        } else {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.5)';
          for (const [rx, ry] of [
            [brick.x + 5, brick.y + 9],
            [brick.x + brick.width - 10, brick.y + 9],
            [brick.x + 5, brick.y + brick.height - 9],
            [brick.x + brick.width - 10, brick.y + brick.height - 9]
          ]) {
            ctx.fillRect(rx, ry, 5, 5);
          }
        }
      }
      ctx.restore();
    }
  }

  private drawPaddle(ctx: CanvasRenderingContext2D, engine: ArkanoidEngine): void {
    const { paddle } = engine;
    const paddleSprite = this.atlas?.get('paddle-hd') ?? null;

    ctx.save();
    ctx.shadowColor =
      engine.fireballTimer > 0
        ? 'rgba(251, 146, 60, 0.85)'
        : engine.dashCharged
          ? 'rgba(34, 211, 238, 0.9)'
          : COLORS.paddleGlow;
    ctx.shadowBlur = engine.dashCharged || engine.fireballTimer > 0 ? 22 : 14;

    if (paddleSprite) {
      ctx.drawImage(paddleSprite, paddle.x - 4, paddle.y - 4, paddle.width + 8, paddle.height + 10);
      ctx.restore();
      return;
    }

    // Canto inferior voxel
    ctx.fillStyle = '#0369A1';
    ctx.fillRect(paddle.x, paddle.y + 6, paddle.width, paddle.height);

    // Bloque central
    ctx.fillStyle = COLORS.paddle;
    ctx.fillRect(paddle.x, paddle.y, paddle.width, paddle.height);

    // Topes laterales voxel encajados
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#22D3EE';
    ctx.fillRect(paddle.x, paddle.y, 18, paddle.height);
    ctx.fillRect(paddle.x + paddle.width - 18, paddle.y, 18, paddle.height);

    // Bisel superior + núcleo central rectangular
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.fillRect(paddle.x, paddle.y, paddle.width, 5);
    ctx.fillStyle = '#E0F2FE';
    ctx.fillRect(
      paddle.x + paddle.width * 0.36,
      paddle.y + 6,
      paddle.width * 0.28,
      paddle.height - 10
    );
    ctx.restore();
  }

  private drawBall(ctx: CanvasRenderingContext2D, engine: ArkanoidEngine): void {
    const { ball } = engine;
    const isFireball = engine.fireballTimer > 0;
    const trailRgb = isFireball
      ? '251, 146, 60'
      : engine.dashCharged
        ? '34, 211, 238'
        : '56, 189, 248';

    // Estela de cubitos voxel
    for (let i = 0; i < ball.trail.length; i++) {
      const t = ball.trail[i];
      const ratio = (i + 1) / (ball.trail.length + 1);
      const half = ball.radius * ratio * (isFireball ? 1.05 : 0.85);
      ctx.fillStyle = `rgba(${trailRgb}, ${ratio * (isFireball ? 0.45 : 0.28)})`;
      ctx.fillRect(t.x - half, t.y - half, half * 2, half * 2);
    }

    // Bola cubo voxel con brillo superior
    ctx.save();
    ctx.shadowColor = isFireball
      ? 'rgba(251, 146, 60, 0.9)'
      : engine.dashCharged
        ? 'rgba(34, 211, 238, 0.85)'
        : 'rgba(248, 250, 252, 0.7)';
    ctx.shadowBlur = isFireball ? 20 : 12;
    ctx.fillStyle =
      engine.respawnTimer > 0
        ? 'rgba(248, 250, 252, 0.55)'
        : isFireball
          ? COLORS.fireball
          : engine.dashCharged
            ? COLORS.cyan
            : COLORS.ball;
    const size = ball.radius * 2;
    const bx = ball.x - ball.radius;
    const by = ball.y - ball.radius;
    ctx.fillRect(bx, by, size, size);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fillRect(bx, by, size, 5);
    ctx.restore();
  }

  private drawServePrompt(ctx: CanvasRenderingContext2D, engine: ArkanoidEngine): void {
    const secs = Math.max(1, Math.ceil(engine.respawnTimer));
    const ratio = Math.max(0, Math.min(1, engine.respawnTimer / BALL_RESPAWN_DELAY_SEC));
    const pulse = 0.55 + Math.abs(Math.sin(performance.now() * 0.007)) * 0.45;
    const cx = engine.ball.x;
    const cy = engine.ball.y - engine.ball.radius - 16 - pulse * 8;

    ctx.save();
    // Chevrón pulsante sobre la bola acoplada a la pala
    ctx.strokeStyle = COLORS.cyan;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 14, cy + 10);
    ctx.lineTo(cx, cy - 4);
    ctx.lineTo(cx + 14, cy + 10);
    ctx.stroke();

    // Banner legible a 2 m con cuenta atrás de 5 s
    const boxW = 480;
    const boxH = 56;
    const boxX = LOGICAL_WIDTH * 0.5 - boxW * 0.5;
    const boxY = PADDLE_Y - 120;

    ctx.fillStyle = 'rgba(20, 18, 16, 0.9)';
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.strokeStyle = COLORS.cyan;
    ctx.lineWidth = 2;
    ctx.strokeRect(boxX, boxY, boxW, boxH);

    ctx.fillStyle = COLORS.textPrimary;
    ctx.font = '700 20px "Silkscreen", monospace';
    ctx.textAlign = 'center';
    const label =
      engine.trackingSource === 'demo'
        ? `TOCA / ESPACIO PARA SACAR · ${secs}s`
        : `SALTA PARA SACAR · ${secs}s`;
    ctx.fillText(label, LOGICAL_WIDTH * 0.5, boxY + 32);

    // Barra de progreso de 5 s antes del lanzamiento automático
    ctx.fillStyle = 'rgba(168, 161, 148, 0.25)';
    ctx.fillRect(boxX + 16, boxY + 42, boxW - 32, 6);
    ctx.fillStyle = COLORS.cyan;
    ctx.fillRect(boxX + 16, boxY + 42, (boxW - 32) * ratio, 6);
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, engine: ArkanoidEngine): void {
    for (const p of engine.particles) {
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      const size = p.radius * 2.1;
      ctx.fillRect(p.x - size * 0.5, p.y - size * 0.5, size, size);
      ctx.restore();
    }
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, engine: ArkanoidEngine): void {
    ctx.save();
    ctx.font = '700 22px "Silkscreen", monospace';
    ctx.textAlign = 'center';
    for (const ft of engine.floatingTexts) {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }

  private drawHud(ctx: CanvasRenderingContext2D, engine: ArkanoidEngine): void {
    ctx.save();

    // Puntuación izquierda (grande y legible a 2 m)
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = '700 13px "Chakra Petch", system-ui, sans-serif';
    ctx.fillText('PUNTOS', 32, 28);
    ctx.fillStyle = COLORS.textPrimary;
    ctx.font = '700 32px "Silkscreen", monospace';
    ctx.fillText(engine.score.toLocaleString('es-ES'), 32, 68);

    // Multiplicador junto a puntos
    if (engine.combo > 1) {
      ctx.fillStyle = COLORS.edgeGold;
      ctx.font = '700 24px "Silkscreen", monospace';
      ctx.fillText(`x${engine.combo}`, 220, 65);
    }

    // Temporizador central gigante
    const secs = Math.ceil(engine.remainingTime);
    const isUrgent = secs <= 10;
    ctx.textAlign = 'center';
    ctx.fillStyle = isUrgent ? COLORS.danger : COLORS.textPrimary;
    ctx.font = '700 42px "Silkscreen", monospace';
    ctx.fillText(formatCountdown(engine.remainingTime), LOGICAL_WIDTH * 0.5, 62);

    // Oleada a la derecha (dejando hueco en extremo derecho para botones HTML)
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = '700 13px "Chakra Petch", system-ui, sans-serif';
    ctx.fillText('OLEADA', LOGICAL_WIDTH - 290, 28);
    ctx.fillStyle = COLORS.cyan;
    ctx.font = '700 28px "Silkscreen", monospace';
    ctx.fillText(`#${engine.wave}`, LOGICAL_WIDTH - 290, 65);

    ctx.restore();
  }

  private drawPowerStatus(ctx: CanvasRenderingContext2D, engine: ArkanoidEngine): void {
    ctx.save();
    const x = 32;
    const y = LOGICAL_HEIGHT - 36;
    const w = 230;
    const h = 18;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 9);
    ctx.fill();

    if (engine.fireballTimer > 0) {
      const ratio = engine.fireballTimer / POWER_DURATION_SEC;
      ctx.fillStyle = COLORS.fireball;
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(12, w * ratio), h, 9);
      ctx.fill();
      ctx.fillStyle = '#FFF7ED';
      ctx.font = '800 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('¡FUEGO ACTIVO!', x + w * 0.5, y + 13);
    } else if (engine.powerCooldown > 0) {
      const ratio = 1 - engine.powerCooldown / POWER_COOLDOWN_SEC;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(8, w * ratio), h, 9);
      ctx.fill();
      ctx.fillStyle = COLORS.textMuted;
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`RECARGANDO ${Math.ceil(engine.powerCooldown)}s`, x + w * 0.5, y + 13);
    } else {
      ctx.strokeStyle = COLORS.emerald;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 9);
      ctx.stroke();
      ctx.fillStyle = '#6EE7B7';
      ctx.font = '800 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      const label =
        engine.trackingSource === 'demo' ? 'ESPACIO · PODER LISTO' : 'AGÁCHATE · PODER LISTO';
      ctx.fillText(label, x + w * 0.5, y + 13);
    }

    ctx.restore();
  }

  private drawTrackingStatus(ctx: CanvasRenderingContext2D, engine: ArkanoidEngine): void {
    ctx.save();

    // Barra inferior sutil con posición normalizada
    const barW = 360;
    const barH = 6;
    const barX = (LOGICAL_WIDTH - barW) * 0.5;
    const barY = LOGICAL_HEIGHT - 22;

    ctx.fillStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.fillRect(barX, barY, barW, barH);

    const dotColor =
      engine.trackingSource === 'hips'
        ? COLORS.emerald
        : engine.trackingSource === 'shoulders'
          ? COLORS.edgeGold
          : engine.trackingSource === 'demo'
            ? COLORS.cyan
            : COLORS.danger;

    const dotX = barX + engine.paddle.targetNormX * barW;
    ctx.fillStyle = dotColor;
    ctx.fillRect(dotX - 7, barY - 4, 14, 14);

    // Aviso no intrusivo si se detecta balanceo o pérdida de encuadre
    if (engine.trackingSource === 'lost') {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.9)';
      ctx.font = '800 22px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('VUELVE AL ENCUADRE', LOGICAL_WIDTH * 0.5, LOGICAL_HEIGHT - 98);
    } else if (engine.isLeaning) {
      ctx.fillStyle = 'rgba(245, 158, 11, 0.95)';
      ctx.font = '800 20px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DA UN PASO LATERAL · NO INCLINES EL TRONCO', LOGICAL_WIDTH * 0.5, LOGICAL_HEIGHT - 98);
    }

    ctx.restore();
  }
}
