import { COLORS, LOGICAL_HEIGHT, LOGICAL_WIDTH, PLAYFIELD_TOP } from './constants';
import {
  GOAL_BOTTOM,
  GOAL_LEFT,
  GOAL_RIGHT,
  GOAL_TOP,
  PENALTY_ORIGIN_X,
  PENALTY_ORIGIN_Y,
  WALL_MODE_STREAK,
  type KeeperEngine,
  type KeeperGloveState,
  type KeeperShot
} from './keeperEngine';
import type { CameraBackgroundOverlay } from './renderer';
import { formatCountdown } from './timeFormat';

export class KeeperRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el contexto Canvas 2D para Portero.');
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
    engine: KeeperEngine,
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
      const mag = engine.shakeTimer * 26;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    this.drawBackdrop(ctx, timeSec, cameraBg);
    this.drawStriker(ctx, engine, timeSec);
    this.drawGoalAndNet(ctx, engine);

    if (engine.activeShot) {
      this.drawTargetReticle(ctx, engine.activeShot, timeSec);
    }

    this.drawKeeper(ctx, engine);

    if (engine.activeShot) {
      this.drawShotBall(ctx, engine.activeShot);
    }

    this.drawParticles(ctx, engine);
    this.drawFloatingTexts(ctx, engine);
    this.drawHud(ctx, engine);

    if (engine.goalFlashTimer > 0) {
      ctx.fillStyle = `rgba(232, 69, 60, ${Math.min(0.38, engine.goalFlashTimer * 0.85)})`;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    } else if (engine.saveFlashTimer > 0) {
      ctx.fillStyle = `rgba(34, 211, 238, ${Math.min(0.2, engine.saveFlashTimer * 0.7)})`;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    }

    ctx.restore();
  }

  private drawBackdrop(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    cameraBg?: CameraBackgroundOverlay
  ): void {
    // Cielo nocturno + focos del estadio
    const skyGrad = ctx.createLinearGradient(0, 0, 0, PENALTY_ORIGIN_Y + 40);
    skyGrad.addColorStop(0, '#070b14');
    skyGrad.addColorStop(0.65, '#11192a');
    skyGrad.addColorStop(1, '#1a2736');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, PENALTY_ORIGIN_Y + 40);

    // Focos laterales superiores
    for (const fx of [210, 1070]) {
      const glow = ctx.createRadialGradient(fx, 130, 8, fx, 130, 165);
      glow.addColorStop(0, 'rgba(254, 249, 195, 0.36)');
      glow.addColorStop(0.45, 'rgba(56, 189, 248, 0.12)');
      glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(fx, 130, 165, 0, Math.PI * 2);
      ctx.fill();
    }

    // Césped en perspectiva desde el punto de penalti hasta la línea de gol
    const grassTop = PENALTY_ORIGIN_Y - 12;
    const turfGrad = ctx.createLinearGradient(0, grassTop, 0, LOGICAL_HEIGHT);
    turfGrad.addColorStop(0, '#133a24');
    turfGrad.addColorStop(0.45, '#174e2d');
    turfGrad.addColorStop(1, '#0f361e');
    ctx.fillStyle = turfGrad;
    ctx.fillRect(0, grassTop, LOGICAL_WIDTH, LOGICAL_HEIGHT - grassTop);

    // Franjas de corte horizontales sutiles
    ctx.fillStyle = 'rgba(105, 222, 110, 0.06)';
    for (let i = 0; i < 6; i++) {
      const t0 = i / 6;
      const t1 = (i + 0.5) / 6;
      const y0 = grassTop + t0 * t0 * (LOGICAL_HEIGHT - grassTop);
      const y1 = grassTop + t1 * t1 * (LOGICAL_HEIGHT - grassTop);
      ctx.fillRect(0, y0, LOGICAL_WIDTH, y1 - y0);
    }

    // Líneas del área y punto de penalti
    ctx.strokeStyle = 'rgba(239, 236, 228, 0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(GOAL_LEFT - 80, GOAL_BOTTOM);
    ctx.lineTo(PENALTY_ORIGIN_X - 180, grassTop + 2);
    ctx.lineTo(PENALTY_ORIGIN_X + 180, grassTop + 2);
    ctx.lineTo(GOAL_RIGHT + 80, GOAL_BOTTOM);
    ctx.stroke();

    ctx.fillStyle = 'rgba(239, 236, 228, 0.45)';
    ctx.beginPath();
    ctx.ellipse(PENALTY_ORIGIN_X, PENALTY_ORIGIN_Y + 12, 10, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cámara difuminada alineada 1:1 con [GOAL_LEFT, GOAL_RIGHT]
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

      const goalSpan = GOAL_RIGHT - GOAL_LEFT;
      const scaleX = goalSpan / (effWidthNorm * vw);
      const drawW = vw * scaleX;
      const drawH = vh * scaleX;
      const drawX = GOAL_LEFT - laneLeftNorm * drawW;
      const drawY = PLAYFIELD_TOP + (LOGICAL_HEIGHT - PLAYFIELD_TOP - drawH) * 0.5;

      ctx.save();
      ctx.globalAlpha = 0.16 + camOpacity * 0.52;
      ctx.translate(drawX + drawW, drawY);
      ctx.scale(-1, 1);
      ctx.drawImage(cameraBg.video, 0, 0, drawW, drawH);
      ctx.restore();

      // Velo sutil para mantener contraste de balón y diana
      ctx.fillStyle = `rgba(14, 20, 30, ${(0.44 - camOpacity * 0.16).toFixed(2)})`;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    }

    // Pulso muy suave en vallas del fondo
    const boardPulse = 0.08 + Math.sin(timeSec * 2) * 0.02;
    ctx.fillStyle = `rgba(255, 82, 27, ${boardPulse.toFixed(3)})`;
    ctx.fillRect(0, grassTop - 16, LOGICAL_WIDTH, 16);
  }

  private drawStriker(
    ctx: CanvasRenderingContext2D,
    engine: KeeperEngine,
    timeSec: number
  ): void {
    const shot = engine.activeShot;
    const windup = shot?.phase === 'windup' ? engine.strikerKickPose : 0;
    const runOffset = shot
      ? shot.phase === 'windup'
        ? (windup - 0.5) * 18
        : 10
      : Math.sin(timeSec * 3) * 3;

    const sx = PENALTY_ORIGIN_X + (shot ? (shot.targetX < PENALTY_ORIGIN_X ? 12 : -12) : 0);
    const sy = PENALTY_ORIGIN_Y - 12 + runOffset * 0.4;

    ctx.save();
    // Sombra
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + 20, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Color de camiseta según tipo de tiro
    const jersey =
      shot?.kind === 'golden'
        ? '#EBB83D'
        : shot?.kind === 'power'
          ? '#FF521B'
          : shot?.kind === 'curve'
            ? '#22D3EE'
            : '#EFECE4';

    // Piernas
    const kickSwing = shot ? Math.sin(engine.strikerKickPose * Math.PI) * 14 : 0;
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx - 6, sy);
    ctx.lineTo(sx - 9, sy + 18);
    ctx.moveTo(sx + 6, sy);
    ctx.lineTo(sx + 9 + kickSwing * 0.5, sy + 17 - kickSwing * 0.4);
    ctx.stroke();

    // Torso
    ctx.fillStyle = jersey;
    ctx.beginPath();
    ctx.roundRect(sx - 12, sy - 24, 24, 26, 5);
    ctx.fill();

    // Cabeza
    ctx.fillStyle = '#F5D0A9';
    ctx.beginPath();
    ctx.arc(sx, sy - 33, 8, 0, Math.PI * 2);
    ctx.fill();

    // Aviso visual en el lanzador mientras prepara el golpeo
    if (shot && shot.phase === 'windup') {
      const chargeR = 14 + windup * 18;
      ctx.strokeStyle = jersey;
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.75;
      ctx.beginPath();
      ctx.arc(sx, sy - 6, chargeR, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawGoalAndNet(ctx: CanvasRenderingContext2D, engine: KeeperEngine): void {
    const ripple = engine.netRipple;
    const cols = 16;
    const rows = 8;

    ctx.save();
    ctx.strokeStyle = 'rgba(239, 236, 228, 0.14)';
    ctx.lineWidth = 1.5;

    const displace = (x: number, y: number): { x: number; y: number } => {
      if (!ripple) return { x, y };
      const dist = Math.hypot(x - ripple.x, y - ripple.y);
      if (dist > 220) return { x, y };
      const force = Math.sin((ripple.timer / 0.55) * Math.PI * 3) * (1 - dist / 220) * 18;
      const ang = Math.atan2(y - ripple.y, x - ripple.x);
      return { x: x + Math.cos(ang) * force, y: y + Math.sin(ang) * force };
    };

    for (let c = 0; c <= cols; c++) {
      const gx = GOAL_LEFT + ((GOAL_RIGHT - GOAL_LEFT) * c) / cols;
      ctx.beginPath();
      for (let r = 0; r <= rows; r++) {
        const gy = GOAL_TOP + ((GOAL_BOTTOM - GOAL_TOP) * r) / rows;
        const p = displace(gx, gy);
        if (r === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }

    for (let r = 0; r <= rows; r++) {
      const gy = GOAL_TOP + ((GOAL_BOTTOM - GOAL_TOP) * r) / rows;
      ctx.beginPath();
      for (let c = 0; c <= cols; c++) {
        const gx = GOAL_LEFT + ((GOAL_RIGHT - GOAL_LEFT) * c) / cols;
        const p = displace(gx, gy);
        if (c === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }

    // Línea de gol en césped
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(GOAL_LEFT, GOAL_BOTTOM);
    ctx.lineTo(GOAL_RIGHT, GOAL_BOTTOM);
    ctx.stroke();

    // Postes y larguero 3D
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(GOAL_LEFT, GOAL_BOTTOM);
    ctx.lineTo(GOAL_LEFT, GOAL_TOP);
    ctx.lineTo(GOAL_RIGHT, GOAL_TOP);
    ctx.lineTo(GOAL_RIGHT, GOAL_BOTTOM);
    ctx.stroke();

    ctx.strokeStyle = engine.wallModeTimer > 0 ? '#EBB83D' : '#F8FAFC';
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(GOAL_LEFT, GOAL_BOTTOM);
    ctx.lineTo(GOAL_LEFT, GOAL_TOP);
    ctx.lineTo(GOAL_RIGHT, GOAL_TOP);
    ctx.lineTo(GOAL_RIGHT, GOAL_BOTTOM);
    ctx.stroke();
    ctx.restore();
  }

  private drawTargetReticle(
    ctx: CanvasRenderingContext2D,
    shot: KeeperShot,
    timeSec: number
  ): void {
    if (shot.phase !== 'windup' && (shot.phase !== 'flight' || shot.progress > 0.72)) {
      return;
    }

    const color =
      shot.kind === 'golden'
        ? COLORS.edgeGold
        : shot.kind === 'power'
          ? COLORS.fireball
          : shot.kind === 'curve'
            ? COLORS.cyan
            : '#F59E0B';

    const ringScale =
      shot.phase === 'windup'
        ? 1.7 - (shot.phaseTimer / shot.windupDuration) * 0.45
        : Math.max(0.75, 1.25 - shot.progress * 0.65);
    const r = 34 * ringScale;
    const alpha =
      shot.phase === 'windup' ? 0.85 : Math.max(0.15, (0.72 - shot.progress) / 0.72);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;

    ctx.beginPath();
    ctx.arc(shot.targetX, shot.targetY, r, 0, Math.PI * 2);
    ctx.stroke();

    // Mira interior rotatoria
    ctx.translate(shot.targetX, shot.targetY);
    ctx.rotate(timeSec * 3.2);
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (Math.PI * 0.5) * i;
      ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 10);
      ctx.lineTo(Math.cos(a) * (r + 7), Math.sin(a) * (r + 7));
    }
    ctx.stroke();

    // Etiqueta del tipo de disparo durante la preparación
    if (shot.phase === 'windup') {
      ctx.rotate(-timeSec * 3.2);
      ctx.fillStyle = color;
      ctx.font = '700 13px "Silkscreen", monospace';
      ctx.textAlign = 'center';
      const tag =
        shot.kind === 'golden'
          ? 'DORADO ×2'
          : shot.kind === 'power'
            ? 'CAÑONAZO'
            : shot.kind === 'curve'
              ? 'CON ROSCA'
              : 'PENALTI';
      ctx.fillText(tag, 0, r + 22);
    }
    ctx.restore();
  }

  private drawKeeper(ctx: CanvasRenderingContext2D, engine: KeeperEngine): void {
    const wallActive = engine.wallModeTimer > 0;
    const gloveRadius = engine.getActiveGloveRadius();

    // Silueta sutil del cuerpo del portero
    ctx.save();
    ctx.fillStyle = wallActive ? 'rgba(235, 184, 61, 0.22)' : 'rgba(56, 189, 248, 0.18)';
    ctx.strokeStyle = wallActive ? 'rgba(235, 184, 61, 0.72)' : 'rgba(56, 189, 248, 0.62)';
    ctx.lineWidth = 3;

    // Torso
    ctx.beginPath();
    ctx.roundRect(engine.bodyX - 42, engine.bodyY - 78, 84, 152, 22);
    ctx.fill();
    ctx.stroke();

    // Cabeza
    ctx.beginPath();
    ctx.arc(engine.bodyX, engine.bodyY - 104, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Brazos conectando hombros con guantes
    ctx.strokeStyle = wallActive ? 'rgba(235, 184, 61, 0.35)' : 'rgba(56, 189, 248, 0.32)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(engine.bodyX - 34, engine.bodyY - 56);
    ctx.lineTo(engine.leftGlove.x, engine.leftGlove.y);
    ctx.moveTo(engine.bodyX + 34, engine.bodyY - 56);
    ctx.lineTo(engine.rightGlove.x, engine.rightGlove.y);
    ctx.stroke();
    ctx.restore();

    this.drawGlove(ctx, engine.leftGlove, gloveRadius, wallActive);
    this.drawGlove(ctx, engine.rightGlove, gloveRadius, wallActive);
  }

  private drawGlove(
    ctx: CanvasRenderingContext2D,
    glove: KeeperGloveState,
    radius: number,
    wallActive: boolean
  ): void {
    const flip = glove.side === 'left' ? -1 : 1;
    const isFlashing = glove.flashTimer > 0;
    const rimColor = isFlashing
      ? '#FFFFFF'
      : wallActive
        ? COLORS.edgeGold
        : glove.tracked
          ? COLORS.cyan
          : '#94A3B8';

    ctx.save();
    ctx.translate(glove.x, glove.y);

    // Aura de alcance del guante
    ctx.fillStyle = wallActive
      ? 'rgba(235, 184, 61, 0.22)'
      : glove.tracked
        ? 'rgba(34, 211, 238, 0.16)'
        : 'rgba(148, 163, 184, 0.12)';
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = isFlashing ? 5 : 3;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Guante estilizado interior
    const s = radius / 62;
    ctx.scale(flip * s, s);

    // Palma
    ctx.fillStyle = wallActive ? '#FEF3C7' : '#F8FAFC';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-24, -18, 48, 46, 14);
    ctx.fill();
    ctx.stroke();

    // 4 dedos superiores + pulgar
    const fingerXs = [-18, -6, 6, 18];
    for (const fx of fingerXs) {
      ctx.beginPath();
      ctx.roundRect(fx - 5, -42, 10, 28, 5);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.roundRect(-34, -10, 14, 24, 6);
    ctx.fill();
    ctx.stroke();

    // Muñequera señal naranja / dorada
    ctx.fillStyle = wallActive ? '#EBB83D' : '#FF521B';
    ctx.beginPath();
    ctx.roundRect(-20, 22, 40, 14, 4);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private drawShotBall(ctx: CanvasRenderingContext2D, shot: KeeperShot): void {
    // Sombra proyectada en el césped durante el vuelo
    if (shot.phase === 'flight') {
      const pClamp = Math.max(0, Math.min(1, shot.progress));
      const groundY = PENALTY_ORIGIN_Y + (GOAL_BOTTOM - PENALTY_ORIGIN_Y) * pClamp;
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(shot.x, groundY, shot.radius * 0.9, shot.radius * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Estela de velocidad
    for (let i = 0; i < shot.trail.length; i++) {
      const pt = shot.trail[i];
      const frac = (i + 1) / shot.trail.length;
      ctx.fillStyle =
        shot.kind === 'golden'
          ? `rgba(235, 184, 61, ${(frac * 0.32).toFixed(2)})`
          : shot.kind === 'power'
            ? `rgba(255, 82, 27, ${(frac * 0.34).toFixed(2)})`
            : `rgba(56, 189, 248, ${(frac * 0.24).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * (0.45 + frac * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }

    // Balón principal
    ctx.save();
    ctx.translate(shot.x, shot.y);
    ctx.rotate(shot.spinAngle);

    const grad = ctx.createRadialGradient(-shot.radius * 0.3, -shot.radius * 0.3, 2, 0, 0, shot.radius);
    if (shot.kind === 'golden') {
      grad.addColorStop(0, '#FEF9C3');
      grad.addColorStop(0.55, '#F59E0B');
      grad.addColorStop(1, '#92400E');
    } else if (shot.kind === 'power') {
      grad.addColorStop(0, '#FFEDD5');
      grad.addColorStop(0.55, '#FF521B');
      grad.addColorStop(1, '#7C2D12');
    } else {
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.75, '#E2E8F0');
      grad.addColorStop(1, '#94A3B8');
    }

    ctx.fillStyle = grad;
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, shot.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Paneles estilizados del balón
    ctx.fillStyle = shot.kind === 'golden' ? 'rgba(120, 53, 15, 0.7)' : 'rgba(15, 23, 42, 0.8)';
    for (let i = 0; i < 5; i++) {
      const a = (Math.PI * 2 * i) / 5;
      ctx.beginPath();
      ctx.arc(
        Math.cos(a) * shot.radius * 0.56,
        Math.sin(a) * shot.radius * 0.56,
        shot.radius * 0.22,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, 0, shot.radius * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, engine: KeeperEngine): void {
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

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, engine: KeeperEngine): void {
    for (const ft of engine.floatingTexts) {
      const alpha = Math.max(0, Math.min(1, ft.life / ft.maxLife));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '700 22px "Silkscreen", monospace';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#070b14';
      ctx.lineWidth = 5;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  private drawHud(ctx: CanvasRenderingContext2D, engine: KeeperEngine): void {
    ctx.save();
    ctx.fillStyle = 'rgba(20, 18, 16, 0.88)';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, 76);
    ctx.fillStyle = 'rgba(255, 82, 27, 0.45)';
    ctx.fillRect(0, 74, LOGICAL_WIDTH, 2);

    // Puntos
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = '700 12px "Chakra Petch", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('PUNTOS', 28, 24);
    ctx.fillStyle = COLORS.textPrimary;
    ctx.font = '700 26px "Silkscreen", monospace';
    ctx.fillText(engine.score.toLocaleString('es-ES'), 28, 56);

    // Paradas y goles
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = '700 12px "Chakra Petch", sans-serif';
    ctx.fillText('PARADAS · GOLES', 250, 24);
    ctx.fillStyle = COLORS.emerald;
    ctx.font = '700 22px "Silkscreen", monospace';
    ctx.fillText(`${engine.saves} - ${engine.goalsConceded}`, 250, 56);

    // Temporizador central
    ctx.textAlign = 'center';
    ctx.fillStyle = engine.remainingTime <= 10 ? COLORS.danger : COLORS.textPrimary;
    ctx.font = '700 32px "Silkscreen", monospace';
    ctx.fillText(formatCountdown(engine.remainingTime), LOGICAL_WIDTH * 0.5, 52);

    // Racha + barra Modo Muro
    const rightX = 820;
    ctx.textAlign = 'left';
    ctx.fillStyle = engine.combo >= 3 ? COLORS.edgeGold : COLORS.textMuted;
    ctx.font = '700 12px "Chakra Petch", sans-serif';
    ctx.fillText(
      engine.wallModeTimer > 0
        ? `MODO MURO · ${engine.wallModeTimer.toFixed(1)}s`
        : `MODO MURO (${engine.wallCharge}/${WALL_MODE_STREAK}) · RACHA x${Math.max(1, engine.combo)}`,
      rightX,
      24
    );

    const segW = 36;
    const gap = 8;
    for (let i = 0; i < WALL_MODE_STREAK; i++) {
      const sx = rightX + i * (segW + gap);
      const active = engine.wallModeTimer > 0 || i < engine.wallCharge;
      ctx.fillStyle = active
        ? engine.wallModeTimer > 0
          ? COLORS.edgeGold
          : COLORS.cyan
        : 'rgba(239, 236, 228, 0.14)';
      ctx.fillRect(sx, 36, segW, 18);
    }

    ctx.restore();
  }
}
