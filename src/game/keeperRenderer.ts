import { COLORS, LOGICAL_HEIGHT, LOGICAL_WIDTH } from './constants';
import {
  GOAL_BOTTOM,
  GOAL_LEFT,
  GOAL_RIGHT,
  GOAL_TOP,
  PENALTY_ORIGIN_X,
  PENALTY_ORIGIN_Y,
  WALL_MODE_STREAK,
  computeKeeperCameraLayout,
  type KeeperEngine,
  type KeeperGloveState,
  type KeeperShot
} from './keeperEngine';
import type { CameraBackgroundOverlay } from './renderer';
import type { SpriteAtlas } from './spriteAtlas';
import { formatCountdown } from './timeFormat';

export class KeeperRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: SpriteAtlas | undefined;

  constructor(canvas: HTMLCanvasElement, atlas?: SpriteAtlas) {
    this.canvas = canvas;
    this.atlas = atlas;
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

    const hasLiveCamera = Boolean(
      cameraBg &&
        cameraBg.opacity > 0.01 &&
        cameraBg.cameraReady &&
        cameraBg.video &&
        cameraBg.video.readyState >= 2 &&
        cameraBg.video.videoWidth > 0
    );

    this.drawStadiumBackdrop(ctx, engine, timeSec);
    this.drawPitch(ctx);
    if (cameraBg && hasLiveCamera) {
      this.drawScaledCameraBackdrop(ctx, cameraBg);
    }
    this.drawStriker(ctx, engine, timeSec);
    this.drawGoal3D(ctx, engine);

    if (engine.activeShot) {
      this.drawTargetReticle(ctx, engine.activeShot, timeSec);
    }

    this.drawKeeper(ctx, engine, hasLiveCamera);

    if (engine.activeShot) {
      this.drawShotBall(ctx, engine.activeShot);
    }

    this.drawImpactRings(ctx, engine);
    this.drawParticles(ctx, engine);
    this.drawFloatingTexts(ctx, engine);
    this.drawHud(ctx, engine);

    if (engine.goalFlashTimer > 0) {
      ctx.fillStyle = `rgba(232, 69, 60, ${Math.min(0.36, engine.goalFlashTimer * 0.85)})`;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    } else if (engine.saveFlashTimer > 0) {
      ctx.fillStyle = `rgba(34, 211, 238, ${Math.min(0.18, engine.saveFlashTimer * 0.7)})`;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    }

    ctx.restore();
  }

  private drawStadiumBackdrop(
    ctx: CanvasRenderingContext2D,
    engine: KeeperEngine,
    timeSec: number
  ): void {
    const horizonY = PENALTY_ORIGIN_Y - 14;

    // Cielo nocturno atmosférico
    const skyGrad = ctx.createLinearGradient(0, 76, 0, horizonY);
    skyGrad.addColorStop(0, '#050811');
    skyGrad.addColorStop(0.55, '#0d1526');
    skyGrad.addColorStop(1, '#162238');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, horizonY);

    // Anillo superior e inferior de gradas
    ctx.fillStyle = '#090e1a';
    ctx.beginPath();
    ctx.moveTo(0, 170);
    ctx.quadraticCurveTo(LOGICAL_WIDTH * 0.5, 138, LOGICAL_WIDTH, 170);
    ctx.lineTo(LOGICAL_WIDTH, horizonY);
    ctx.lineTo(0, horizonY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#111a2c';
    ctx.beginPath();
    ctx.moveTo(0, 260);
    ctx.quadraticCurveTo(LOGICAL_WIDTH * 0.5, 224, LOGICAL_WIDTH, 260);
    ctx.lineTo(LOGICAL_WIDTH, horizonY);
    ctx.lineTo(0, horizonY);
    ctx.closePath();
    ctx.fill();

    // Filas de público + flashes fotográficos ocasionales
    for (let row = 0; row < 4; row++) {
      const baseY = 198 + row * 38;
      for (let i = 0; i < 42; i++) {
        const px = 18 + i * 30 + ((row % 2) * 14);
        const curveDip = -Math.sin((px / LOGICAL_WIDTH) * Math.PI) * 20;
        const py = baseY + curveDip;
        const hash = Math.sin(i * 19.3 + row * 7.1);
        const cheerOffset =
          engine.goalFlashTimer > 0 || engine.saveFlashTimer > 0
            ? Math.sin(timeSec * 18 + i) * 3
            : Math.sin(timeSec * 2.5 + i * 0.8) * 1.2;

        ctx.fillStyle =
          hash > 0.4
            ? 'rgba(56, 189, 248, 0.22)'
            : hash < -0.45
              ? 'rgba(255, 82, 27, 0.22)'
              : 'rgba(226, 232, 240, 0.14)';
        ctx.beginPath();
        ctx.arc(px, py + cheerOffset, 4.2, 0, Math.PI * 2);
        ctx.fill();

        const flashVal = Math.sin(timeSec * 4.7 + i * 3.1 + row * 5.7);
        if (flashVal > 0.975) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.beginPath();
          ctx.arc(px, py - 2, 5.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 4 torres de focos con haces volumétricos diagonales
    const towers = [
      { x: 118, dir: 1 },
      { x: 326, dir: 0.45 },
      { x: 954, dir: -0.45 },
      { x: 1162, dir: -1 }
    ];
    for (const t of towers) {
      const ty = 118;
      // Haz volumétrico
      const beamGrad = ctx.createLinearGradient(t.x, ty, t.x + t.dir * 260, horizonY + 120);
      beamGrad.addColorStop(0, 'rgba(254, 249, 195, 0.2)');
      beamGrad.addColorStop(0.5, 'rgba(186, 230, 253, 0.06)');
      beamGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(t.x - 24, ty + 8);
      ctx.lineTo(t.x + 24, ty + 8);
      ctx.lineTo(t.x + t.dir * 290 + 110, horizonY + 120);
      ctx.lineTo(t.x + t.dir * 290 - 110, horizonY + 120);
      ctx.closePath();
      ctx.fill();

      // Carcasa + halo foco
      const glow = ctx.createRadialGradient(t.x, ty, 6, t.x, ty, 92);
      glow.addColorStop(0, 'rgba(255, 255, 240, 0.72)');
      glow.addColorStop(0.35, 'rgba(186, 230, 253, 0.22)');
      glow.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(t.x, ty, 92, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0F172A';
      ctx.fillRect(t.x - 28, ty - 11, 56, 20);
      ctx.fillStyle = '#FEF9C3';
      for (let lx = -20; lx <= 20; lx += 10) {
        ctx.fillRect(t.x + lx - 3, ty - 6, 6, 10);
      }
    }

    // Valla LED perimetral animada y reactiva
    const ledY = horizonY - 22;
    const ledColor =
      engine.wallModeTimer > 0
        ? '#EBB83D'
        : engine.goalFlashTimer > 0
          ? '#E8453C'
          : engine.saveFlashTimer > 0
            ? '#22D3EE'
            : '#FF521B';
    ctx.fillStyle = '#090D16';
    ctx.fillRect(0, ledY, LOGICAL_WIDTH, 22);
    ctx.fillStyle = ledColor;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(0, ledY, LOGICAL_WIDTH, 22);
    ctx.globalAlpha = 0.85;
    const scroll = (timeSec * 90) % 72;
    for (let x = -72 + scroll; x < LOGICAL_WIDTH + 72; x += 72) {
      ctx.fillRect(x, ledY + 6, 32, 10);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = ledColor;
    ctx.fillRect(0, ledY, LOGICAL_WIDTH, 2);
  }

  private drawPitch(ctx: CanvasRenderingContext2D): void {
    const grassTop = PENALTY_ORIGIN_Y - 14;
    const turfGrad = ctx.createLinearGradient(0, grassTop, 0, LOGICAL_HEIGHT);
    turfGrad.addColorStop(0, '#103720');
    turfGrad.addColorStop(0.42, '#164d2c');
    turfGrad.addColorStop(1, '#0d311b');
    ctx.fillStyle = turfGrad;
    ctx.fillRect(0, grassTop, LOGICAL_WIDTH, LOGICAL_HEIGHT - grassTop);

    // Franjas de corte horizontales escorzadas
    ctx.fillStyle = 'rgba(105, 222, 110, 0.065)';
    for (let i = 0; i < 7; i++) {
      const t0 = i / 7;
      const t1 = (i + 0.5) / 7;
      const y0 = grassTop + t0 * t0 * (LOGICAL_HEIGHT - grassTop);
      const y1 = grassTop + t1 * t1 * (LOGICAL_HEIGHT - grassTop);
      ctx.fillRect(0, y0, LOGICAL_WIDTH, y1 - y0);
    }

    // Franjas radiales convergentes al punto de fuga superior
    const vanishY = grassTop - 150;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
    for (let s = -4; s <= 4; s += 2) {
      const topX0 = PENALTY_ORIGIN_X + s * 65;
      const topX1 = PENALTY_ORIGIN_X + (s + 1) * 65;
      const botX0 = PENALTY_ORIGIN_X + (topX0 - PENALTY_ORIGIN_X) * 2.7;
      const botX1 = PENALTY_ORIGIN_X + (topX1 - PENALTY_ORIGIN_X) * 2.7;
      ctx.beginPath();
      ctx.moveTo(topX0, grassTop);
      ctx.lineTo(topX1, grassTop);
      ctx.lineTo(botX1, LOGICAL_HEIGHT);
      ctx.lineTo(botX0, LOGICAL_HEIGHT);
      ctx.closePath();
      ctx.fill();
    }
    void vanishY;

    // Área grande + área pequeña en perspectiva
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.34)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, LOGICAL_HEIGHT - 12);
    ctx.lineTo(PENALTY_ORIGIN_X - 270, grassTop + 4);
    ctx.lineTo(PENALTY_ORIGIN_X + 270, grassTop + 4);
    ctx.lineTo(LOGICAL_WIDTH, LOGICAL_HEIGHT - 12);
    ctx.stroke();

    // Área pequeña frente a portería
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.42)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(GOAL_LEFT - 24, GOAL_BOTTOM);
    ctx.lineTo(GOAL_LEFT + 76, GOAL_BOTTOM - 94);
    ctx.lineTo(GOAL_RIGHT - 76, GOAL_BOTTOM - 94);
    ctx.lineTo(GOAL_RIGHT + 24, GOAL_BOTTOM);
    ctx.stroke();

    // Punto de penalti + desgaste sutil alrededor
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.beginPath();
    ctx.ellipse(PENALTY_ORIGIN_X, PENALTY_ORIGIN_Y + 14, 24, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(248, 250, 252, 0.65)';
    ctx.beginPath();
    ctx.ellipse(PENALTY_ORIGIN_X, PENALTY_ORIGIN_Y + 14, 10, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawScaledCameraBackdrop(
    ctx: CanvasRenderingContext2D,
    cameraBg: CameraBackgroundOverlay
  ): void {
    const video = cameraBg.video;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return;

    const camOpacity = Math.max(0, Math.min(1, cameraBg.opacity));
    const layout = computeKeeperCameraLayout(
      cameraBg.lane,
      video.videoWidth / video.videoHeight
    );

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 76, LOGICAL_WIDTH, LOGICAL_HEIGHT - 76);
    ctx.clip();

    ctx.globalAlpha = 0.2 + camOpacity * 0.52;
    ctx.translate(layout.drawX + layout.drawW, layout.drawY);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, layout.drawW, layout.drawH);
    ctx.restore();

    // Velo sutil de contraste dentro del área de juego
    ctx.save();
    ctx.fillStyle = `rgba(10, 16, 26, ${(0.34 - camOpacity * 0.14).toFixed(2)})`;
    ctx.fillRect(0, 76, LOGICAL_WIDTH, LOGICAL_HEIGHT - 76);
    ctx.restore();
  }

  private drawStriker(
    ctx: CanvasRenderingContext2D,
    engine: KeeperEngine,
    timeSec: number
  ): void {
    const shot = engine.activeShot;
    const windup = shot?.phase === 'windup' ? engine.strikerKickPose : 0;
    const runStep = shot
      ? shot.phase === 'windup'
        ? (windup - 0.5) * 14
        : 8
      : Math.sin(timeSec * 3.2) * 2.5;

    const sx = PENALTY_ORIGIN_X + (shot ? (shot.targetX < PENALTY_ORIGIN_X ? 14 : -14) : 0);
    const sy = PENALTY_ORIGIN_Y + 10 + runStep * 0.45;
    const kindColor =
      shot?.kind === 'golden'
        ? COLORS.edgeGold
        : shot?.kind === 'power'
          ? COLORS.fireball
          : shot?.kind === 'curve'
            ? COLORS.cyan
            : '#EFECE4';

    ctx.save();
    // Sombra en césped
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + 6, 26, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Aura de carga durante la preparación
    if (shot && shot.phase === 'windup') {
      const chargeR = 26 + windup * 26;
      ctx.strokeStyle = kindColor;
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.35 + windup * 0.5;
      ctx.beginPath();
      ctx.arc(sx, sy - 34, chargeR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    const strikerSprite = this.atlas?.get('keeper-striker');
    if (strikerSprite) {
      const drawH = 98;
      const drawW = (strikerSprite.width / strikerSprite.height) * drawH;
      const kickTilt = shot
        ? shot.phase === 'windup'
          ? (windup - 0.5) * 0.16
          : Math.sin(engine.strikerKickPose * Math.PI) * 0.18
        : 0;
      const flip = shot && shot.targetX > PENALTY_ORIGIN_X ? -1 : 1;

      ctx.translate(sx, sy);
      ctx.scale(flip, 1);
      ctx.rotate(kickTilt);
      ctx.drawImage(strikerSprite, -drawW * 0.5, -drawH + 6, drawW, drawH);
    } else {
      // Fallback vectorial limpio
      const kickSwing = shot ? Math.sin(engine.strikerKickPose * Math.PI) * 14 : 0;
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx - 7, sy - 22);
      ctx.lineTo(sx - 11, sy);
      ctx.moveTo(sx + 7, sy - 22);
      ctx.lineTo(sx + 10 + kickSwing * 0.5, sy - kickSwing * 0.4);
      ctx.stroke();

      ctx.fillStyle = kindColor;
      ctx.beginPath();
      ctx.roundRect(sx - 14, sy - 50, 28, 30, 6);
      ctx.fill();

      ctx.fillStyle = '#F5D0A9';
      ctx.beginPath();
      ctx.arc(sx, sy - 60, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    if (shot && shot.phase === 'flight' && shot.phaseTimer < 0.16) {
      const alpha = 1 - shot.phaseTimer / 0.16;
      ctx.save();
      ctx.strokeStyle = kindColor;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(PENALTY_ORIGIN_X, PENALTY_ORIGIN_Y, 18 + shot.phaseTimer * 240, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawGoal3D(ctx: CanvasRenderingContext2D, engine: KeeperEngine): void {
    const backLeft = GOAL_LEFT + 54;
    const backRight = GOAL_RIGHT - 54;
    const backTop = GOAL_TOP + 34;
    const backBottom = GOAL_BOTTOM - 56;
    const ripple = engine.netRipple;

    const displace = (x: number, y: number): { x: number; y: number } => {
      if (!ripple) return { x, y };
      const dist = Math.hypot(x - ripple.x, y - ripple.y);
      if (dist > 250) return { x, y };
      const force = Math.sin((ripple.timer / 0.55) * Math.PI * 3) * (1 - dist / 250) * 22;
      const ang = Math.atan2(y - ripple.y, x - ripple.x);
      return { x: x + Math.cos(ang) * force, y: y + Math.sin(ang) * force };
    };

    ctx.save();
    // Sombra interior de la portería
    ctx.fillStyle = 'rgba(4, 8, 16, 0.24)';
    ctx.beginPath();
    ctx.moveTo(GOAL_LEFT, GOAL_TOP);
    ctx.lineTo(GOAL_RIGHT, GOAL_TOP);
    ctx.lineTo(GOAL_RIGHT, GOAL_BOTTOM);
    ctx.lineTo(GOAL_LEFT, GOAL_BOTTOM);
    ctx.closePath();
    ctx.fill();

    // Redes laterales y techo en perspectiva
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      // Lateral izquierdo
      const ly = GOAL_TOP + (GOAL_BOTTOM - GOAL_TOP) * t;
      const bly = backTop + (backBottom - backTop) * t;
      ctx.beginPath();
      ctx.moveTo(GOAL_LEFT, ly);
      ctx.lineTo(backLeft, bly);
      ctx.stroke();

      // Lateral derecho
      ctx.beginPath();
      ctx.moveTo(GOAL_RIGHT, ly);
      ctx.lineTo(backRight, bly);
      ctx.stroke();

      // Profundidad vertical en lados
      const lx = GOAL_LEFT + (backLeft - GOAL_LEFT) * t;
      const topY = GOAL_TOP + (backTop - GOAL_TOP) * t;
      const botY = GOAL_BOTTOM + (backBottom - GOAL_BOTTOM) * t;
      ctx.beginPath();
      ctx.moveTo(lx, topY);
      ctx.lineTo(lx, botY);
      ctx.stroke();

      const rx = GOAL_RIGHT + (backRight - GOAL_RIGHT) * t;
      ctx.beginPath();
      ctx.moveTo(rx, topY);
      ctx.lineTo(rx, botY);
      ctx.stroke();
    }

    // Malla trasera deformable al encajar gol
    const cols = 20;
    const rows = 10;
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.17)';
    for (let c = 0; c <= cols; c++) {
      const gx = backLeft + ((backRight - backLeft) * c) / cols;
      ctx.beginPath();
      for (let r = 0; r <= rows; r++) {
        const gy = backTop + ((backBottom - backTop) * r) / rows;
        const p = displace(gx, gy);
        if (r === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
    for (let r = 0; r <= rows; r++) {
      const gy = backTop + ((backBottom - backTop) * r) / rows;
      ctx.beginPath();
      for (let c = 0; c <= cols; c++) {
        const gx = backLeft + ((backRight - backLeft) * c) / cols;
        const p = displace(gx, gy);
        if (c === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }

    // Armazón trasero oscuro
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(backLeft, backBottom);
    ctx.lineTo(backLeft, backTop);
    ctx.lineTo(backRight, backTop);
    ctx.lineTo(backRight, backBottom);
    ctx.stroke();

    // Línea de gol blanca nítida
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(GOAL_LEFT, GOAL_BOTTOM);
    ctx.lineTo(GOAL_RIGHT, GOAL_BOTTOM);
    ctx.stroke();

    // Postes y larguero frontales cilíndricos
    const postColor = engine.wallModeTimer > 0 ? '#EBB83D' : '#F8FAFC';
    const postHighlight = engine.wallModeTimer > 0 ? '#FEF3C7' : '#FFFFFF';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.strokeStyle = '#090E1A';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(GOAL_LEFT, GOAL_BOTTOM);
    ctx.lineTo(GOAL_LEFT, GOAL_TOP);
    ctx.lineTo(GOAL_RIGHT, GOAL_TOP);
    ctx.lineTo(GOAL_RIGHT, GOAL_BOTTOM);
    ctx.stroke();

    ctx.strokeStyle = postColor;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(GOAL_LEFT, GOAL_BOTTOM);
    ctx.lineTo(GOAL_LEFT, GOAL_TOP);
    ctx.lineTo(GOAL_RIGHT, GOAL_TOP);
    ctx.lineTo(GOAL_RIGHT, GOAL_BOTTOM);
    ctx.stroke();

    ctx.strokeStyle = postHighlight;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(GOAL_LEFT - 3, GOAL_BOTTOM);
    ctx.lineTo(GOAL_LEFT - 3, GOAL_TOP - 3);
    ctx.lineTo(GOAL_RIGHT + 3, GOAL_TOP - 3);
    ctx.stroke();

    // Brillo de escuadras
    for (const cx of [GOAL_LEFT, GOAL_RIGHT]) {
      ctx.fillStyle = postColor;
      ctx.fillRect(cx - 10, GOAL_TOP - 10, 20, 20);
    }

    ctx.restore();
  }

  private drawTargetReticle(
    ctx: CanvasRenderingContext2D,
    shot: KeeperShot,
    timeSec: number
  ): void {
    if (shot.phase !== 'windup' && (shot.phase !== 'flight' || shot.progress > 0.76)) {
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

    ctx.save();
    // Guía curva punteada durante la preparación de un tiro con rosca
    if (shot.kind === 'curve' && shot.phase === 'windup') {
      ctx.strokeStyle = COLORS.cyan;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        const arcSin = Math.sin(t * Math.PI);
        const px = shot.originX + (shot.targetX - shot.originX) * t + arcSin * shot.curvePx;
        const py = shot.originY + (shot.targetY - shot.originY) * t - arcSin * shot.arcHeight;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const ringScale =
      shot.phase === 'windup'
        ? 1.75 - (shot.phaseTimer / shot.windupDuration) * 0.5
        : Math.max(0.7, 1.25 - shot.progress * 0.7);
    const r = 34 * ringScale;
    const alpha =
      shot.phase === 'windup' ? 0.9 : Math.max(0.15, (0.76 - shot.progress) / 0.76);

    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;

    ctx.beginPath();
    ctx.arc(shot.targetX, shot.targetY, r, 0, Math.PI * 2);
    ctx.stroke();

    // Escuadras tácticas giratorias
    ctx.translate(shot.targetX, shot.targetY);
    ctx.rotate(timeSec * 3.0);
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (Math.PI * 0.5) * i;
      ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 10);
      ctx.lineTo(Math.cos(a) * (r + 8), Math.sin(a) * (r + 8));
    }
    ctx.stroke();

    if (shot.phase === 'windup') {
      ctx.rotate(-timeSec * 3.0);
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
      ctx.fillText(tag, 0, r + 24);
    }
    ctx.restore();
  }

  private drawKeeper(
    ctx: CanvasRenderingContext2D,
    engine: KeeperEngine,
    hasLiveCamera: boolean
  ): void {
    const wallActive = engine.wallModeTimer > 0;
    const gloveRadius = engine.getActiveGloveRadius();

    ctx.save();
    if (hasLiveCamera) {
      // Con cámara en vivo: guía táctica ligera sin tapar la silueta real del jugador
      ctx.fillStyle = wallActive ? 'rgba(235, 184, 61, 0.12)' : 'rgba(56, 189, 248, 0.08)';
      ctx.strokeStyle = wallActive ? 'rgba(235, 184, 61, 0.55)' : 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.roundRect(engine.bodyX - 34, engine.bodyY - 68, 68, 136, 18);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // Sin cámara (demo): silueta atlética estilizada del portero
      ctx.fillStyle = wallActive ? 'rgba(235, 184, 61, 0.24)' : 'rgba(56, 189, 248, 0.2)';
      ctx.strokeStyle = wallActive ? 'rgba(235, 184, 61, 0.8)' : 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 3;

      ctx.beginPath();
      ctx.roundRect(engine.bodyX - 36, engine.bodyY - 68, 72, 136, 20);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(engine.bodyX, engine.bodyY - 94, 21, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = wallActive ? 'rgba(235, 184, 61, 0.32)' : 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(engine.bodyX - 28, engine.bodyY - 48);
      ctx.lineTo(engine.leftGlove.x, engine.leftGlove.y);
      ctx.moveTo(engine.bodyX + 28, engine.bodyY - 48);
      ctx.lineTo(engine.rightGlove.x, engine.rightGlove.y);
      ctx.stroke();
    }
    ctx.restore();

    this.drawGlove(ctx, engine, engine.leftGlove, gloveRadius, wallActive);
    this.drawGlove(ctx, engine, engine.rightGlove, gloveRadius, wallActive);
  }

  private drawGlove(
    ctx: CanvasRenderingContext2D,
    engine: KeeperEngine,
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

    const outwardTilt =
      Math.max(-0.22, Math.min(0.22, (glove.x - engine.bodyX) / 900)) + flip * 0.08;

    ctx.save();
    ctx.translate(glove.x, glove.y);

    // Anillo fino de área de parada
    ctx.fillStyle = wallActive
      ? 'rgba(235, 184, 61, 0.2)'
      : isFlashing
        ? 'rgba(255, 255, 255, 0.28)'
        : glove.tracked
          ? 'rgba(34, 211, 238, 0.14)'
          : 'rgba(148, 163, 184, 0.1)';
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = isFlashing ? 4.5 : 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const gloveSprite = this.atlas?.get('keeper-glove');
    if (gloveSprite) {
      ctx.rotate(outwardTilt);
      const targetH = radius * 2.25;
      const targetW = (gloveSprite.width / gloveSprite.height) * targetH;
      ctx.scale(flip, 1);
      ctx.drawImage(gloveSprite, -targetW * 0.5, -targetH * 0.52, targetW, targetH);

      if (isFlashing) {
        ctx.globalAlpha = Math.min(0.7, glove.flashTimer * 2.5);
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Fallback vectorial limpio
      const s = radius / 48;
      ctx.scale(flip * s, s);
      ctx.fillStyle = wallActive ? '#FEF3C7' : '#F8FAFC';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.roundRect(-20, -14, 40, 38, 11);
      ctx.fill();
      ctx.stroke();

      for (const fx of [-15, -5, 5, 15]) {
        ctx.beginPath();
        ctx.roundRect(fx - 4, -34, 8, 22, 4);
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.roundRect(-28, -8, 11, 20, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = wallActive ? '#EBB83D' : '#FF521B';
      ctx.beginPath();
      ctx.roundRect(-16, 18, 32, 11, 3);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawShotBall(ctx: CanvasRenderingContext2D, shot: KeeperShot): void {
    if (shot.phase === 'flight') {
      const pClamp = Math.max(0, Math.min(1, shot.progress));
      const groundY = PENALTY_ORIGIN_Y + (GOAL_BOTTOM - PENALTY_ORIGIN_Y) * pClamp;
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
      ctx.beginPath();
      ctx.ellipse(shot.x, groundY, shot.radius * 0.92, shot.radius * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (let i = 0; i < shot.trail.length; i++) {
      const pt = shot.trail[i];
      const frac = (i + 1) / shot.trail.length;
      ctx.fillStyle =
        shot.kind === 'golden'
          ? `rgba(235, 184, 61, ${(frac * 0.36).toFixed(2)})`
          : shot.kind === 'power'
            ? `rgba(255, 82, 27, ${(frac * 0.38).toFixed(2)})`
            : `rgba(56, 189, 248, ${(frac * 0.26).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * (0.45 + frac * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.translate(shot.x, shot.y);

    // Aura de potencia / dorado detrás del balón
    if (shot.kind === 'golden' || shot.kind === 'power') {
      const auraColor =
        shot.kind === 'golden' ? 'rgba(235, 184, 61, 0.48)' : 'rgba(255, 82, 27, 0.48)';
      const aura = ctx.createRadialGradient(0, 0, shot.radius * 0.4, 0, 0, shot.radius * 1.65);
      aura.addColorStop(0, auraColor);
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, shot.radius * 1.65, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.rotate(shot.spinAngle);

    const ballSprite = this.atlas?.get('keeper-ball');
    if (ballSprite) {
      const size = shot.radius * 2.15;
      ctx.drawImage(ballSprite, -size * 0.5, -size * 0.5, size, size);

      if (shot.kind === 'golden') {
        ctx.fillStyle = 'rgba(235, 184, 61, 0.28)';
        ctx.beginPath();
        ctx.arc(0, 0, shot.radius, 0, Math.PI * 2);
        ctx.fill();
      } else if (shot.kind === 'power') {
        ctx.strokeStyle = 'rgba(255, 82, 27, 0.72)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, shot.radius + 1, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else {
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
    }

    ctx.restore();
  }

  private drawImpactRings(ctx: CanvasRenderingContext2D, engine: KeeperEngine): void {
    for (const ring of engine.impactRings) {
      const alpha = Math.max(0, Math.min(1, ring.life / ring.maxLife));
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 4 * alpha + 1;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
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
    ctx.fillStyle = 'rgba(20, 18, 16, 0.9)';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, 76);
    ctx.fillStyle = engine.wallModeTimer > 0 ? '#EBB83D' : '#FF521B';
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
    ctx.fillText('PARADAS · GOLES', 250, 24);
    ctx.fillStyle = COLORS.emerald;
    ctx.font = '700 22px "Silkscreen", monospace';
    ctx.fillText(`${engine.saves} - ${engine.goalsConceded}`, 250, 56);

    ctx.textAlign = 'center';
    ctx.fillStyle = engine.remainingTime <= 10 ? COLORS.danger : COLORS.textPrimary;
    ctx.font = '700 32px "Silkscreen", monospace';
    ctx.fillText(formatCountdown(engine.remainingTime), LOGICAL_WIDTH * 0.5, 52);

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
