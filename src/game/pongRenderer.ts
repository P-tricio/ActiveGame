import { COLORS, LOGICAL_HEIGHT, LOGICAL_WIDTH, PLAYFIELD_TOP } from './constants';
import { PADDLE_HEIGHT, PADDLE_WIDTH, type PongEngine } from './pongEngine';
import type { CameraBackgroundOverlay } from './renderer';
import type { SpriteAtlas } from './spriteAtlas';
import { formatCountdown } from './timeFormat';

export class PongRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: SpriteAtlas;

  constructor(canvas: HTMLCanvasElement, atlas: SpriteAtlas) {
    this.canvas = canvas;
    this.atlas = atlas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el contexto Canvas 2D para Pong.');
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

  render(
    engine: PongEngine,
    cameraBg?: CameraBackgroundOverlay,
    connectionBadge = 'VS IA'
  ): void {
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
      const mag = engine.shakeTimer * 26;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    const isGuest = engine.role === 'guest';
    const viewX = (wx: number) => (isGuest ? LOGICAL_WIDTH - wx : wx);
    const viewY = (wy: number) => (isGuest ? LOGICAL_HEIGHT - wy : wy);

    this.drawBackdrop(ctx, cameraBg);
    this.drawCourt(ctx);

    const myPaddle = isGuest ? engine.guestPaddle : engine.hostPaddle;
    const rivalPaddle = isGuest ? engine.hostPaddle : engine.guestPaddle;
    const myFire = isGuest ? engine.guestFireTimer > 0 : engine.hostFireTimer > 0;
    const rivalFire = isGuest ? engine.hostFireTimer > 0 : engine.guestFireTimer > 0;

    // Coordenadas de pala izquierda en vista propia (al espejar X en guest, el borde derecho del mundo es el izquierdo en vista)
    const myDrawX = isGuest ? LOGICAL_WIDTH - (myPaddle.x + myPaddle.width) : myPaddle.x;
    const myDrawY = isGuest ? LOGICAL_HEIGHT - (myPaddle.y + myPaddle.height) : myPaddle.y;
    const rivalDrawX = isGuest ? LOGICAL_WIDTH - (rivalPaddle.x + rivalPaddle.width) : rivalPaddle.x;
    const rivalDrawY = isGuest ? LOGICAL_HEIGHT - (rivalPaddle.y + rivalPaddle.height) : rivalPaddle.y;

    this.drawPaddle(ctx, rivalDrawX, rivalDrawY, rivalPaddle.width, rivalPaddle.height, '#e879f9', rivalFire);
    this.drawPaddle(ctx, myDrawX, myDrawY, myPaddle.width, myPaddle.height, COLORS.cyan, myFire);

    this.drawBall(ctx, engine, viewX, viewY, myFire || rivalFire);
    this.drawParticles(ctx, engine, viewX, viewY);
    this.drawFloatingTexts(ctx, engine, viewX, viewY);
    this.drawHud(ctx, engine, connectionBadge);
    this.drawPowerBar(ctx, engine, isGuest);

    if (engine.goalFlashTimer > 0) {
      const alpha = Math.min(0.32, engine.goalFlashTimer * 0.7);
      ctx.fillStyle = engine.goalFlashColor;
      ctx.globalAlpha = alpha;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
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

      const paddleHalf = PADDLE_WIDTH * 0.5;
      const spanPx = LOGICAL_WIDTH - PADDLE_WIDTH;
      const scaleX = spanPx / (effWidthNorm * vw);
      const drawW = vw * scaleX;
      const drawH = vh * scaleX;
      const drawX = paddleHalf - laneLeftNorm * drawW;
      const drawY = PLAYFIELD_TOP + (LOGICAL_HEIGHT - PLAYFIELD_TOP - drawH) * 0.5;

      ctx.save();
      ctx.globalAlpha = 0.24 + camOpacity * 0.55;
      ctx.translate(drawX + drawW, drawY);
      ctx.scale(-1, 1);
      ctx.drawImage(cameraBg.video, 0, 0, drawW, drawH);
      ctx.restore();
    }

    const grad = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    const dim = 0.88 - camOpacity * 0.36;
    grad.addColorStop(0, `rgba(7, 11, 20, ${dim.toFixed(2)})`);
    grad.addColorStop(0.5, `rgba(11, 18, 36, ${(dim - 0.1).toFixed(2)})`);
    grad.addColorStop(1, `rgba(7, 11, 20, ${dim.toFixed(2)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
  }

  private drawCourt(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    // Líneas laterales de pista
    ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.fillRect(0, 0, 6, LOGICAL_HEIGHT);
    ctx.fillRect(LOGICAL_WIDTH - 6, 0, 6, LOGICAL_HEIGHT);

    // Línea de medio campo discontinua
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 4;
    ctx.setLineDash([18, 16]);
    ctx.beginPath();
    ctx.moveTo(20, LOGICAL_HEIGHT * 0.5);
    ctx.lineTo(LOGICAL_WIDTH - 20, LOGICAL_HEIGHT * 0.5);
    ctx.stroke();
    ctx.setLineDash([]);

    // Círculo central
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(LOGICAL_WIDTH * 0.5, LOGICAL_HEIGHT * 0.5, 78, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawPaddle(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    accent: string,
    isFire: boolean
  ): void {
    const sprite = this.atlas.get('paddle-hd');
    ctx.save();
    ctx.shadowColor = isFire ? 'rgba(251, 146, 60, 0.9)' : accent;
    ctx.shadowBlur = isFire ? 24 : 16;

    if (sprite) {
      ctx.drawImage(sprite, x - 4, y - 4, w + 8, h + 8);
      if (isFire || accent === '#e879f9') {
        ctx.strokeStyle = isFire ? '#fb923c' : '#e879f9';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(x, y, w, h);
      }
      ctx.restore();
      return;
    }

    ctx.fillStyle = isFire ? COLORS.fireball : accent;
    ctx.fillRect(x, y, w || PADDLE_WIDTH, h || PADDLE_HEIGHT);
    ctx.restore();
  }

  private drawBall(
    ctx: CanvasRenderingContext2D,
    engine: PongEngine,
    viewX: (wx: number) => number,
    viewY: (wy: number) => number,
    isFire: boolean
  ): void {
    const { ball } = engine;
    const rgb = isFire ? '251, 146, 60' : '56, 189, 248';
    for (let i = 0; i < ball.trail.length; i++) {
      const t = ball.trail[i];
      const ratio = (i + 1) / (ball.trail.length + 1);
      const half = ball.radius * ratio * (isFire ? 1.05 : 0.85);
      ctx.fillStyle = `rgba(${rgb}, ${ratio * (isFire ? 0.48 : 0.3)})`;
      ctx.fillRect(viewX(t.x) - half, viewY(t.y) - half, half * 2, half * 2);
    }

    const bx = viewX(ball.x) - ball.radius;
    const by = viewY(ball.y) - ball.radius;
    const size = ball.radius * 2;
    ctx.save();
    ctx.shadowColor = isFire ? 'rgba(251, 146, 60, 0.92)' : 'rgba(248, 250, 252, 0.78)';
    ctx.shadowBlur = isFire ? 20 : 12;
    ctx.fillStyle = isFire ? COLORS.fireball : COLORS.ball;
    ctx.fillRect(bx, by, size, size);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.fillRect(bx, by, size, 5);
    ctx.restore();
  }

  private drawParticles(
    ctx: CanvasRenderingContext2D,
    engine: PongEngine,
    viewX: (wx: number) => number,
    viewY: (wy: number) => number
  ): void {
    for (const p of engine.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.fillStyle = p.color;
      ctx.fillRect(viewX(p.x) - p.radius, viewY(p.y) - p.radius, p.radius * 2, p.radius * 2);
      ctx.restore();
    }
  }

  private drawFloatingTexts(
    ctx: CanvasRenderingContext2D,
    engine: PongEngine,
    viewX: (wx: number) => number,
    viewY: (wy: number) => number
  ): void {
    for (const ft of engine.floatingTexts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.font = '700 24px "Silkscreen", monospace';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(7, 11, 20, 0.88)';
      ctx.strokeText(ft.text, viewX(ft.x), viewY(ft.y));
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, viewX(ft.x), viewY(ft.y));
      ctx.restore();
    }
  }

  private drawHud(
    ctx: CanvasRenderingContext2D,
    engine: PongEngine,
    connectionBadge: string
  ): void {
    const isGuest = engine.role === 'guest';
    const myScore = isGuest ? engine.guestScore : engine.hostScore;
    const rivalScore = isGuest ? engine.hostScore : engine.guestScore;

    ctx.save();
    ctx.textBaseline = 'middle';

    // Marcador Tú (izquierda)
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.cyan;
    ctx.font = '700 28px "Silkscreen", monospace';
    ctx.fillText(`TÚ ${myScore}`, 32, 34);

    // Marcador Rival
    ctx.fillStyle = '#e879f9';
    ctx.font = '700 22px "Silkscreen", monospace';
    ctx.fillText(`RIVAL ${rivalScore}`, 175, 34);

    // Reloj centrado
    const secs = Math.ceil(engine.remainingTime);
    ctx.textAlign = 'center';
    ctx.fillStyle = secs <= 10 ? COLORS.danger : COLORS.textPrimary;
    ctx.font = '700 38px "Silkscreen", monospace';
    ctx.fillText(formatCountdown(engine.remainingTime), LOGICAL_WIDTH * 0.5, 34);

    // Badge de red / modo
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = '700 15px "Chakra Petch", system-ui, sans-serif';
    ctx.fillText(connectionBadge, LOGICAL_WIDTH - 290, 34);
    ctx.restore();
  }

  private drawPowerBar(
    ctx: CanvasRenderingContext2D,
    engine: PongEngine,
    isGuest: boolean
  ): void {
    const fireTimer = isGuest ? engine.guestFireTimer : engine.hostFireTimer;
    const cooldown = isGuest ? engine.guestPowerCooldown : engine.hostPowerCooldown;
    const ready = fireTimer <= 0 && cooldown <= 0;

    ctx.save();
    const x = 32;
    const y = LOGICAL_HEIGHT - 34;
    const w = 230;
    const h = 14;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(x, y, w, h);

    const ratio =
      fireTimer > 0 ? fireTimer / 4.5 : ready ? 1 : Math.max(0, 1 - cooldown / 8.0);
    ctx.fillStyle = fireTimer > 0 ? COLORS.fireball : ready ? COLORS.cyan : COLORS.textMuted;
    ctx.fillRect(x, y, w * ratio, h);

    ctx.font = '700 12px "Chakra Petch", system-ui, sans-serif';
    ctx.fillStyle = fireTimer > 0 ? COLORS.fireball : ready ? COLORS.textPrimary : COLORS.textMuted;
    ctx.fillText(
      fireTimer > 0
        ? `TIRO FUEGO (${fireTimer.toFixed(1)}s)`
        : ready
          ? 'PODER LISTO (AGÁCHATE / ESPACIO)'
          : `RECARGANDO ${Math.ceil(cooldown)}s`,
      x,
      y - 7
    );
    ctx.restore();
  }
}
