import {
  BALLOON_FLOOR_Y,
  BALLOON_LEFT,
  BALLOON_RIGHT,
  BALLOON_TOP,
  computeBalloonCameraLayout,
  type BalloonEngine,
  type BalloonEntity,
  type BalloonNodeState,
  type BalloonPlayerState
} from './balloonEngine';
import { COLORS, LOGICAL_HEIGHT, LOGICAL_WIDTH } from './constants';
import type { CameraBackgroundOverlay } from './renderer';
import type { SpriteAtlas } from './spriteAtlas';
import { formatCountdown } from './timeFormat';

export class BalloonRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: SpriteAtlas | undefined;

  constructor(canvas: HTMLCanvasElement, atlas?: SpriteAtlas) {
    this.canvas = canvas;
    this.atlas = atlas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el contexto Canvas 2D para Globos.');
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
    engine: BalloonEngine,
    timeSec: number,
    cameraBg?: CameraBackgroundOverlay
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
      const mag = engine.shakeTimer * 22;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    const hasLiveCamera = Boolean(
      cameraBg &&
        cameraBg.opacity > 0.01 &&
        cameraBg.cameraReady &&
        cameraBg.video &&
        cameraBg.video.readyState >= 2 &&
        cameraBg.video.videoWidth > 0
    );

    this.drawArenaBackdrop(ctx, engine, timeSec);
    if (cameraBg && hasLiveCamera) {
      this.drawCameraBackdrop(ctx, cameraBg);
    }
    this.drawFloorAndBounds(ctx, engine);
    if (engine.windTimer > 0) {
      this.drawWindStreaks(ctx, engine, timeSec);
    }
    this.drawPassArcs(ctx, engine);

    for (const player of engine.players) {
      if (player.active) {
        this.drawPlayerNodes(ctx, player);
      }
    }

    if (engine.star) {
      this.drawStar(ctx, engine, timeSec);
    }

    for (const balloon of engine.balloons) {
      this.drawBalloon(ctx, balloon, timeSec);
    }

    this.drawParticles(ctx, engine);
    this.drawFloatingTexts(ctx, engine);
    this.drawFeetWarning(ctx, engine);
    this.drawHud(ctx, engine);

    if (engine.popFlashTimer > 0) {
      ctx.fillStyle = `rgba(232, 69, 60, ${Math.min(0.28, engine.popFlashTimer * 0.8)})`;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    }

    ctx.restore();
  }

  private drawArenaBackdrop(
    ctx: CanvasRenderingContext2D,
    engine: BalloonEngine,
    timeSec: number
  ): void {
    const grad = ctx.createLinearGradient(0, 76, 0, LOGICAL_HEIGHT);
    grad.addColorStop(0, '#09111f');
    grad.addColorStop(0.58, '#131d31');
    grad.addColorStop(1, '#1a1816');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 76, LOGICAL_WIDTH, LOGICAL_HEIGHT - 76);

    // Rejilla sutil de pista deportiva
    ctx.strokeStyle = 'rgba(239, 236, 228, 0.04)';
    ctx.lineWidth = 1;
    for (let x = BALLOON_LEFT; x <= BALLOON_RIGHT; x += 92) {
      ctx.beginPath();
      ctx.moveTo(x, BALLOON_TOP);
      ctx.lineTo(x, BALLOON_FLOOR_Y);
      ctx.stroke();
    }
    for (let y = BALLOON_TOP + 60; y < BALLOON_FLOOR_Y; y += 84) {
      ctx.beginPath();
      ctx.moveTo(BALLOON_LEFT, y);
      ctx.lineTo(BALLOON_RIGHT, y);
      ctx.stroke();
    }

    // Luces suaves ambientales en esquinas superiores
    const pulse = 0.14 + Math.sin(timeSec * 1.6) * 0.02;
    for (const spot of [
      { x: 180, color: `rgba(255, 82, 27, ${pulse.toFixed(3)})` },
      { x: LOGICAL_WIDTH - 180, color: `rgba(34, 211, 238, ${pulse.toFixed(3)})` }
    ]) {
      const rg = ctx.createRadialGradient(spot.x, 96, 12, spot.x, 96, 240);
      rg.addColorStop(0, spot.color);
      rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(spot.x, 96, 240, 0, Math.PI * 2);
      ctx.fill();
    }
    void engine;
  }

  private drawCameraBackdrop(
    ctx: CanvasRenderingContext2D,
    cameraBg: CameraBackgroundOverlay
  ): void {
    const video = cameraBg.video;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return;

    const camOpacity = Math.max(0, Math.min(1, cameraBg.opacity));
    const layout = computeBalloonCameraLayout(
      cameraBg.lane,
      video.videoWidth / video.videoHeight
    );

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 76, LOGICAL_WIDTH, LOGICAL_HEIGHT - 76);
    ctx.clip();

    ctx.globalAlpha = 0.24 + camOpacity * 0.52;
    ctx.translate(layout.drawX + layout.drawW, layout.drawY);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, layout.drawW, layout.drawH);
    ctx.restore();

    ctx.save();
    ctx.fillStyle = `rgba(12, 17, 26, ${(0.36 - camOpacity * 0.14).toFixed(2)})`;
    ctx.fillRect(0, 76, LOGICAL_WIDTH, LOGICAL_HEIGHT - 76);
    ctx.restore();
  }

  private drawFloorAndBounds(ctx: CanvasRenderingContext2D, engine: BalloonEngine): void {
    // Zona peligrosa del suelo (suelo = límite de explosión)
    const floorGrad = ctx.createLinearGradient(0, BALLOON_FLOOR_Y, 0, LOGICAL_HEIGHT);
    floorGrad.addColorStop(0, engine.popFlashTimer > 0 ? '#5c1816' : '#25211d');
    floorGrad.addColorStop(1, '#141210');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, BALLOON_FLOOR_Y, LOGICAL_WIDTH, LOGICAL_HEIGHT - BALLOON_FLOOR_Y);

    ctx.strokeStyle = engine.popFlashTimer > 0 ? COLORS.danger : '#FF521B';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(BALLOON_LEFT, BALLOON_FLOOR_Y);
    ctx.lineTo(BALLOON_RIGHT, BALLOON_FLOOR_Y);
    ctx.stroke();

    // Guías laterales sutiles
    ctx.strokeStyle = 'rgba(239, 236, 228, 0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(BALLOON_LEFT, BALLOON_TOP);
    ctx.lineTo(BALLOON_LEFT, BALLOON_FLOOR_Y);
    ctx.moveTo(BALLOON_RIGHT, BALLOON_TOP);
    ctx.lineTo(BALLOON_RIGHT, BALLOON_FLOOR_Y);
    ctx.stroke();
  }

  private drawWindStreaks(
    ctx: CanvasRenderingContext2D,
    engine: BalloonEngine,
    timeSec: number
  ): void {
    const dir = engine.windForce >= 0 ? 1 : -1;
    ctx.save();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.24)';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const y = BALLOON_TOP + 65 + i * 82;
      const offset = ((timeSec * 360 * dir + i * 210) % LOGICAL_WIDTH + LOGICAL_WIDTH) % LOGICAL_WIDTH;
      ctx.beginPath();
      ctx.moveTo(offset, y);
      ctx.lineTo(offset + dir * 72, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPassArcs(ctx: CanvasRenderingContext2D, engine: BalloonEngine): void {
    for (const arc of engine.passArcs) {
      const alpha = Math.max(0, Math.min(1, arc.life / arc.maxLife));
      const mx = (arc.x1 + arc.x2) * 0.5;
      const my = Math.min(arc.y1, arc.y2) - 90;
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      const grad = ctx.createLinearGradient(arc.x1, arc.y1, arc.x2, arc.y2);
      grad.addColorStop(0, COLORS.fireball);
      grad.addColorStop(1, COLORS.cyan);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 5;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      ctx.quadraticCurveTo(mx, my, arc.x2, arc.y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawPlayerNodes(ctx: CanvasRenderingContext2D, player: BalloonPlayerState): void {
    const isP1 = player.playerId === 1;
    const baseColor = isP1 ? '#FF521B' : '#22D3EE';
    const fillTint = isP1 ? 'rgba(255, 82, 27, 0.22)' : 'rgba(34, 211, 238, 0.22)';
    const shoeSprite = this.atlas?.get('balloon-shoe');

    for (const node of player.nodes) {
      if (!node.active) continue;
      this.drawSingleNode(ctx, player.playerId, node, baseColor, fillTint, shoeSprite);
    }
  }

  private drawSingleNode(
    ctx: CanvasRenderingContext2D,
    playerId: 1 | 2,
    node: BalloonNodeState,
    baseColor: string,
    fillTint: string,
    shoeSprite: HTMLImageElement | null | undefined
  ): void {
    const flashing = node.flashTimer > 0;
    ctx.save();
    ctx.translate(node.x, node.y);

    if (node.surface === 'foot') {
      ctx.fillStyle = flashing ? 'rgba(255, 255, 255, 0.34)' : fillTint;
      ctx.strokeStyle = flashing ? '#FFFFFF' : baseColor;
      ctx.lineWidth = flashing ? 4 : 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, node.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (shoeSprite) {
        const flip = node.side === 'left' ? -1 : 1;
        const size = node.radius * 2.05;
        const h = (shoeSprite.height / shoeSprite.width) * size;
        ctx.save();
        ctx.scale(flip, 1);
        ctx.drawImage(shoeSprite, -size * 0.5, -h * 0.5, size, h);
        ctx.restore();
      } else {
        ctx.fillStyle = baseColor;
        ctx.beginPath();
        ctx.roundRect(-20, -10, 40, 20, 8);
        ctx.fill();
      }

      ctx.fillStyle = '#EFECE4';
      ctx.font = '700 10px "Silkscreen", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`J${playerId}`, 0, node.radius + 14);
    } else if (node.surface === 'knee') {
      ctx.fillStyle = flashing ? 'rgba(255, 255, 255, 0.28)' : fillTint;
      ctx.strokeStyle = flashing ? '#FFFFFF' : baseColor;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, node.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // Cabeza: aro fino translúcido para no tapar el rostro en vídeo
      ctx.strokeStyle = flashing ? '#FFFFFF' : baseColor;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, node.radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawStar(
    ctx: CanvasRenderingContext2D,
    engine: BalloonEngine,
    timeSec: number
  ): void {
    const star = engine.star;
    if (!star) return;

    const bobY = Math.sin(star.bobPhase) * 8;
    const sx = star.x;
    const sy = star.y + bobY;

    ctx.save();
    ctx.translate(sx, sy);

    const glow = ctx.createRadialGradient(0, 0, 6, 0, 0, star.radius * 1.9);
    glow.addColorStop(0, 'rgba(235, 184, 61, 0.5)');
    glow.addColorStop(1, 'rgba(235, 184, 61, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, star.radius * 1.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(Math.sin(timeSec * 2.2) * 0.16);
    const starSprite = this.atlas?.get('balloon-star');
    if (starSprite) {
      const size = star.radius * 2.3;
      ctx.drawImage(starSprite, -size * 0.5, -size * 0.5, size, size);
    } else {
      ctx.fillStyle = COLORS.edgeGold;
      ctx.strokeStyle = '#FEF3C7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const ang = (Math.PI / 5) * i - Math.PI * 0.5;
        const r = i % 2 === 0 ? star.radius : star.radius * 0.48;
        if (i === 0) ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
        else ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawBalloon(
    ctx: CanvasRenderingContext2D,
    b: BalloonEntity,
    timeSec: number
  ): void {
    // Sombra proyectada en el suelo
    const heightFrac = Math.max(0, Math.min(1, (b.y - BALLOON_TOP) / (BALLOON_FLOOR_Y - BALLOON_TOP)));
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${(0.12 + heightFrac * 0.28).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(
      b.x,
      BALLOON_FLOOR_Y + 4,
      b.radius * (0.45 + heightFrac * 0.45),
      7,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();

    // Estela
    for (let i = 0; i < b.trail.length; i++) {
      const pt = b.trail[i];
      const frac = (i + 1) / b.trail.length;
      ctx.save();
      ctx.globalAlpha = frac * 0.18;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * (0.55 + frac * 0.35), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rotation);

    const sq = b.squashTimer > 0 ? Math.sin((b.squashTimer / 0.2) * Math.PI) * 0.16 : 0;
    ctx.scale(1 + sq, 1 - sq * 0.8);

    // Cuerda ondulante inferior
    ctx.strokeStyle = 'rgba(239, 236, 228, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const rx = b.radius * 0.94;
    const ry = b.radius * 1.12;
    ctx.moveTo(0, ry + 5);
    ctx.quadraticCurveTo(Math.sin(timeSec * 5 + b.id) * 10, ry + 26, Math.cos(timeSec * 3.5 + b.id) * 7, ry + 48);
    ctx.stroke();

    // Cuerpo ovoide brillante del globo
    const grad = ctx.createRadialGradient(-rx * 0.32, -ry * 0.32, b.radius * 0.12, 0, 0, ry * 1.05);
    grad.addColorStop(0, b.highlight);
    grad.addColorStop(0.55, b.color);
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.85)');

    ctx.fillStyle = grad;
    ctx.strokeStyle = b.lastTouchedBy === 2 ? '#22D3EE' : b.lastTouchedBy === 1 ? '#FF521B' : 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Nudo del globo
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.moveTo(-6, ry + 6);
    ctx.lineTo(6, ry + 6);
    ctx.lineTo(0, ry - 1);
    ctx.closePath();
    ctx.fill();

    // Brillo especular
    ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.beginPath();
    ctx.ellipse(-rx * 0.34, -ry * 0.34, rx * 0.16, ry * 0.28, -0.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, engine: BalloonEngine): void {
    for (const p of engine.particles) {
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, engine: BalloonEngine): void {
    for (const ft of engine.floatingTexts) {
      const alpha = Math.max(0, Math.min(1, ft.life / ft.maxLife));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '700 21px "Silkscreen", monospace';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#070b14';
      ctx.lineWidth = 5;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  private drawFeetWarning(ctx: CanvasRenderingContext2D, engine: BalloonEngine): void {
    if (engine.feetWarningSec <= 2.5) return;
    ctx.save();
    ctx.fillStyle = 'rgba(20, 18, 16, 0.82)';
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(LOGICAL_WIDTH * 0.5 - 260, BALLOON_FLOOR_Y + 10, 520, 32, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FDE68A';
    ctx.font = '700 14px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ALÉJATE UN PASO PARA VER TUS PIES · RODILLAS ACTIVAS', LOGICAL_WIDTH * 0.5, BALLOON_FLOOR_Y + 31);
    ctx.restore();
  }

  private drawHud(ctx: CanvasRenderingContext2D, engine: BalloonEngine): void {
    ctx.save();
    ctx.fillStyle = 'rgba(20, 18, 16, 0.9)';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, 76);
    ctx.fillStyle = '#FF521B';
    ctx.fillRect(0, 74, LOGICAL_WIDTH, 2);

    ctx.fillStyle = COLORS.textMuted;
    ctx.font = '700 12px "Chakra Petch", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('PUNTOS', 28, 24);
    ctx.fillStyle = COLORS.textPrimary;
    ctx.font = '700 26px "Silkscreen", monospace';
    ctx.fillText(engine.score.toLocaleString('es-ES'), 28, 56);

    ctx.fillStyle = COLORS.textMuted;
    ctx.font = '700 12px "Chakra Petch", sans-serif';
    ctx.fillText('TOQUES · PASES', 250, 24);
    ctx.fillStyle = COLORS.cyan;
    ctx.font = '700 22px "Silkscreen", monospace';
    ctx.fillText(`${engine.totalTouches} · ${engine.coopPasses}`, 250, 56);

    ctx.textAlign = 'center';
    ctx.fillStyle = engine.remainingTime <= 10 ? COLORS.danger : COLORS.textPrimary;
    ctx.font = '700 32px "Silkscreen", monospace';
    ctx.fillText(formatCountdown(engine.remainingTime), LOGICAL_WIDTH * 0.5, 52);

    const p2Active = engine.players[1].active;
    const rightX = 815;
    ctx.textAlign = 'left';
    ctx.fillStyle = p2Active ? COLORS.emerald : COLORS.textMuted;
    ctx.font = '700 12px "Chakra Petch", sans-serif';
    ctx.fillText(
      p2Active
        ? `COOP 2J ACTIVO · EN EL AIRE ${Math.floor(engine.airTimeCurrentSec)}s`
        : `EN EL AIRE ${Math.floor(engine.airTimeCurrentSec)}s · GLOBOS ${engine.balloons.length}`,
      rightX,
      24
    );

    ctx.fillStyle = engine.combo >= 5 ? COLORS.edgeGold : COLORS.textPrimary;
    ctx.font = '700 20px "Silkscreen", monospace';
    ctx.fillText(`RACHA x${Math.max(1, engine.combo)}`, rightX, 54);

    ctx.restore();
  }
}
