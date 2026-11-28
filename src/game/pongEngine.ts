import type { HostSnapshotMsg } from '../net/protocol';
import type {
  Ball,
  FloatingText,
  GameDurationSec,
  Paddle,
  Particle,
  PongRole,
  PongSessionStats
} from '../types';
import { COLORS, LOGICAL_HEIGHT, LOGICAL_WIDTH } from './constants';

export const HOST_PADDLE_Y = 656;
export const GUEST_PADDLE_Y = 64;
export const PADDLE_WIDTH = 220;
export const PADDLE_HEIGHT = 22;
export const BALL_RADIUS = 13;

const BASE_BALL_SPEED = 560;
const MAX_BALL_SPEED = 1180;
const DASH_VX_THRESHOLD = 420;
const SQUAT_DROP_THRESHOLD = 0.065;
const FIRE_DURATION_SEC = 4.5;
const POWER_COOLDOWN_SEC = 8.0;
const SERVE_PAUSE_SEC = 0.95;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export interface PongCallbacks {
  onPaddleHit?: (isDash: boolean, isFire: boolean, by: 'host' | 'guest') => void;
  onWallHit?: () => void;
  onGoal?: (scorer: 'host' | 'guest') => void;
  onPowerActivate?: (by: 'host' | 'guest') => void;
  onCountdownTick?: () => void;
}

export class PongEngine {
  private readonly callbacks: PongCallbacks;

  role: PongRole = 'solo_ai';
  hostPaddle: Paddle;
  guestPaddle: Paddle;
  ball: Ball;
  particles: Particle[] = [];
  floatingTexts: FloatingText[] = [];

  hostScore = 0;
  guestScore = 0;
  rally = 0;
  maxRally = 0;
  dashStrikes = 0;
  powersUsed = 0;

  hostFireTimer = 0;
  guestFireTimer = 0;
  hostPowerCooldown = 0;
  guestPowerCooldown = 0;

  servePauseTimer = 0;
  shakeTimer = 0;
  goalFlashTimer = 0;
  goalFlashColor: string = COLORS.cyan;

  durationSec: GameDurationSec = 60;
  remainingTime = 60;
  speedScale = 1.0;
  tickCount = 0;

  private guestRttMs = 40;
  private hostControlX = 0.5;
  private guestControlWorldX = 0.5;
  private pendingGuestPowerOut = false;
  private lastCountdownBeep = 4;
  private aiElapsed = 0;
  private lastGuestSeq = 0;
  private lastSnapTick = -1;
  private remoteHostTargetX = (LOGICAL_WIDTH - PADDLE_WIDTH) * 0.5;
  private remoteHostVx = 0;

  constructor(callbacks: PongCallbacks = {}) {
    this.callbacks = callbacks;
    this.hostPaddle = this.createPaddle(HOST_PADDLE_Y);
    this.guestPaddle = this.createPaddle(GUEST_PADDLE_Y);
    this.ball = this.createBall(1);
    this.startNewMatch('solo_ai', 60, 1.0);
  }

  private createPaddle(y: number): Paddle {
    return {
      x: (LOGICAL_WIDTH - PADDLE_WIDTH) * 0.5,
      y,
      width: PADDLE_WIDTH,
      height: PADDLE_HEIGHT,
      vx: 0,
      targetNormX: 0.5
    };
  }

  private createBall(dirY: -1 | 1): Ball {
    const speed = BASE_BALL_SPEED * this.speedScale;
    const angle = (Math.random() - 0.5) * 0.65;
    return {
      x: LOGICAL_WIDTH * 0.5,
      y: LOGICAL_HEIGHT * 0.5,
      vx: Math.sin(angle) * speed,
      vy: Math.cos(angle) * speed * dirY,
      radius: BALL_RADIUS,
      speed,
      trail: []
    };
  }

  startNewMatch(role: PongRole, durationSec: GameDurationSec, speedScale = 1.0): void {
    this.role = role;
    this.durationSec = durationSec;
    this.remainingTime = durationSec;
    this.speedScale = clamp(speedScale, 0.6, 1.5);

    this.hostPaddle = this.createPaddle(HOST_PADDLE_Y);
    this.guestPaddle = this.createPaddle(GUEST_PADDLE_Y);
    this.particles = [];
    this.floatingTexts = [];

    this.hostScore = 0;
    this.guestScore = 0;
    this.rally = 0;
    this.maxRally = 0;
    this.dashStrikes = 0;
    this.powersUsed = 0;

    this.hostFireTimer = 0;
    this.guestFireTimer = 0;
    this.hostPowerCooldown = 0;
    this.guestPowerCooldown = 0;

    this.servePauseTimer = SERVE_PAUSE_SEC * 0.6;
    this.shakeTimer = 0;
    this.goalFlashTimer = 0;
    this.tickCount = 0;
    this.hostControlX = 0.5;
    this.guestControlWorldX = 0.5;
    this.pendingGuestPowerOut = false;
    this.lastCountdownBeep = 4;
    this.aiElapsed = 0;
    this.lastGuestSeq = 0;
    this.lastSnapTick = -1;
    this.remoteHostTargetX = (LOGICAL_WIDTH - PADDLE_WIDTH) * 0.5;
    this.remoteHostVx = 0;

    this.ball = this.createBall(1);
  }

  setSpeedScale(scale: number): void {
    this.speedScale = clamp(scale, 0.6, 1.5);
  }

  private movePaddleDirect(
    paddle: Paddle,
    targetNormX: number,
    dtSec: number,
    responsiveness = 42
  ): void {
    const clampedNorm = clamp(targetNormX, 0, 1);
    const minX = 0;
    const maxX = LOGICAL_WIDTH - paddle.width;
    const targetX = minX + clampedNorm * (maxX - minX);
    const prevX = paddle.x;
    const smooth = 1 - Math.exp(-responsiveness * Math.max(0.004, dtSec));
    paddle.x = clamp(prevX + (targetX - prevX) * smooth, minX, maxX);
    paddle.vx = dtSec > 0.0001 ? (paddle.x - prevX) / dtSec : 0;
    paddle.targetNormX = clampedNorm;
  }

  /** Control corporal o ratón del jugador Host (o jugador local en Solo vs IA). */
  updateHostInput(normX: number, hipDropDelta = 0): void {
    this.hostControlX = clamp(normX, 0, 1);
    if (hipDropDelta >= SQUAT_DROP_THRESHOLD && this.hostPowerCooldown <= 0) {
      this.hostFireTimer = FIRE_DURATION_SEC;
      this.hostPowerCooldown = POWER_COOLDOWN_SEC;
      this.powersUsed += 1;
      this.spawnText(this.hostPaddle.x + this.hostPaddle.width * 0.5, HOST_PADDLE_Y - 26, '¡FUEGO!', COLORS.fireball);
      this.callbacks.onPowerActivate?.('host');
    }
  }

  /** Entrada recibida del Guest remoto por red (Host autoritativo). */
  updateGuestInput(
    normX: number,
    powerTriggered: boolean,
    rttMs = 40,
    guestVx = 0,
    seq = 0
  ): void {
    if (seq > 0) {
      if (seq <= this.lastGuestSeq) return;
      this.lastGuestSeq = seq;
    }
    // El Guest juega viendo su pista espejada (180°), por eso su izquierda (0) equivale a x=1280 en Host
    const worldNormX = 1 - clamp(normX, 0, 1);
    this.guestRttMs = clamp(rttMs, 0, 300);
    const halfRttSec = clamp(this.guestRttMs * 0.0005, 0, 0.075);
    const maxPaddleX = LOGICAL_WIDTH - PADDLE_WIDTH;
    this.guestControlWorldX = clamp(worldNormX + (guestVx * halfRttSec) / maxPaddleX, 0, 1);

    if (powerTriggered && this.guestPowerCooldown <= 0) {
      this.guestFireTimer = FIRE_DURATION_SEC;
      this.guestPowerCooldown = POWER_COOLDOWN_SEC;
      this.spawnText(this.guestPaddle.x + this.guestPaddle.width * 0.5, GUEST_PADDLE_Y + 46, '¡FUEGO!', '#e879f9');
      this.callbacks.onPowerActivate?.('guest');
    }
  }

  /** En cliente Guest: predicción inmediata 0 ms de su propia pala (y registra disparo de poder). */
  updateLocalGuestPrediction(normX: number, hipDropDelta = 0): void {
    this.guestControlWorldX = 1 - clamp(normX, 0, 1);
    if (hipDropDelta >= SQUAT_DROP_THRESHOLD && this.guestPowerCooldown <= 0) {
      this.pendingGuestPowerOut = true;
      this.guestFireTimer = FIRE_DURATION_SEC;
      this.guestPowerCooldown = POWER_COOLDOWN_SEC;
      this.powersUsed += 1;
      this.callbacks.onPowerActivate?.('guest');
    }
  }

  consumePendingGuestPower(): boolean {
    const val = this.pendingGuestPowerOut;
    this.pendingGuestPowerOut = false;
    return val;
  }

  step(dtSec: number): boolean {
    const dt = Math.min(dtSec, 0.05);
    this.tickCount += 1;
    this.remainingTime = Math.max(0, this.remainingTime - dt);

    if (this.remainingTime > 0 && this.remainingTime <= 3) {
      const whole = Math.ceil(this.remainingTime);
      if (whole !== this.lastCountdownBeep) {
        this.lastCountdownBeep = whole;
        this.callbacks.onCountdownTick?.();
      }
    }

    if (this.hostFireTimer > 0) this.hostFireTimer = Math.max(0, this.hostFireTimer - dt);
    if (this.guestFireTimer > 0) this.guestFireTimer = Math.max(0, this.guestFireTimer - dt);
    if (this.hostPowerCooldown > 0) this.hostPowerCooldown = Math.max(0, this.hostPowerCooldown - dt);
    if (this.guestPowerCooldown > 0) this.guestPowerCooldown = Math.max(0, this.guestPowerCooldown - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.goalFlashTimer > 0) this.goalFlashTimer = Math.max(0, this.goalFlashTimer - dt);

    this.stepParticlesAndTexts(dt);

    if (this.role === 'guest') {
      this.movePaddleDirect(this.guestPaddle, this.guestControlWorldX, dt, 42);
      // Dead-reckoning e interpolación 60 Hz de la pala del Host
      this.remoteHostTargetX = clamp(
        this.remoteHostTargetX + this.remoteHostVx * dt * 0.45,
        0,
        LOGICAL_WIDTH - this.hostPaddle.width
      );
      this.remoteHostVx *= Math.exp(-10 * dt);
      const prevHx = this.hostPaddle.x;
      this.hostPaddle.x = clamp(
        prevHx + (this.remoteHostTargetX - prevHx) * (1 - Math.exp(-34 * dt)),
        0,
        LOGICAL_WIDTH - this.hostPaddle.width
      );
      this.hostPaddle.vx = dt > 0.0001 ? (this.hostPaddle.x - prevHx) / dt : 0;

      this.stepBallVisualOnly(dt);
      return this.remainingTime <= 0;
    }

    // Mover pala Host y pala Guest (remota o IA)
    this.movePaddleDirect(this.hostPaddle, this.hostControlX, dt, 42);
    if (this.role === 'solo_ai') {
      this.stepAiPaddle(dt);
    } else {
      this.movePaddleDirect(this.guestPaddle, this.guestControlWorldX, dt, 52);
    }

    if (this.servePauseTimer > 0) {
      this.servePauseTimer = Math.max(0, this.servePauseTimer - dt);
      return this.remainingTime <= 0;
    }

    // Simulación física en 4 subpasos para evitar tunneling
    const subSteps = 4;
    const subDt = dt / subSteps;

    for (let s = 0; s < subSteps; s++) {
      this.ball.x += this.ball.vx * subDt;
      this.ball.y += this.ball.vy * subDt;

      // Paredes laterales
      if (this.ball.x - this.ball.radius <= 0) {
        this.ball.x = this.ball.radius;
        this.ball.vx = Math.abs(this.ball.vx);
        this.callbacks.onWallHit?.();
      } else if (this.ball.x + this.ball.radius >= LOGICAL_WIDTH) {
        this.ball.x = LOGICAL_WIDTH - this.ball.radius;
        this.ball.vx = -Math.abs(this.ball.vx);
        this.callbacks.onWallHit?.();
      }

      // Pala Host (abajo)
      if (
        this.ball.vy > 0 &&
        this.ball.y + this.ball.radius >= this.hostPaddle.y &&
        this.ball.y - this.ball.radius <= this.hostPaddle.y + this.hostPaddle.height
      ) {
        const margin = 8;
        if (
          this.ball.x >= this.hostPaddle.x - margin &&
          this.ball.x <= this.hostPaddle.x + this.hostPaddle.width + margin
        ) {
          this.handlePaddleBounce(this.hostPaddle, -1, 'host');
        }
      }

      // Pala Guest / IA (arriba) con ligera compensación "favor-the-defender" si es red
      if (
        this.ball.vy < 0 &&
        this.ball.y - this.ball.radius <= this.guestPaddle.y + this.guestPaddle.height &&
        this.ball.y + this.ball.radius >= this.guestPaddle.y
      ) {
        const netMargin =
          this.role === 'host'
            ? clamp(12 + (this.guestRttMs * 0.5) / 8, 12, 34)
            : 8;
        if (
          this.ball.x >= this.guestPaddle.x - netMargin &&
          this.ball.x <= this.guestPaddle.x + this.guestPaddle.width + netMargin
        ) {
          this.handlePaddleBounce(this.guestPaddle, 1, 'guest');
        }
      }

      // Goles
      if (this.ball.y < -this.ball.radius - 6) {
        this.awardGoal('host');
        break;
      } else if (this.ball.y > LOGICAL_HEIGHT + this.ball.radius + 6) {
        this.awardGoal('guest');
        break;
      }
    }

    this.pushTrailPoint();
    return this.remainingTime <= 0;
  }

  private stepAiPaddle(dt: number): void {
    this.aiElapsed += dt;
    const wander = Math.sin(this.aiElapsed * 2.1) * 58;
    const desiredCenter =
      this.ball.vy < 0 ? this.ball.x + wander : LOGICAL_WIDTH * 0.5 + wander * 0.7;
    const currentCenter = this.guestPaddle.x + this.guestPaddle.width * 0.5;
    const diff = desiredCenter - currentCenter;
    const maxStep = 510 * this.speedScale * dt;
    const move = clamp(diff, -maxStep, maxStep);
    const prevX = this.guestPaddle.x;
    this.guestPaddle.x = clamp(prevX + move, 0, LOGICAL_WIDTH - this.guestPaddle.width);
    this.guestPaddle.vx = dt > 0.0001 ? (this.guestPaddle.x - prevX) / dt : 0;
  }

  private handlePaddleBounce(paddle: Paddle, outDirY: -1 | 1, by: 'host' | 'guest'): void {
    const center = paddle.x + paddle.width * 0.5;
    const rel = clamp((this.ball.x - center) / (paddle.width * 0.5), -1, 1);

    this.rally += 1;
    if (this.rally > this.maxRally) this.maxRally = this.rally;

    const isDash = Math.abs(paddle.vx) > DASH_VX_THRESHOLD;
    const isFire = by === 'host' ? this.hostFireTimer > 0 : this.guestFireTimer > 0;

    if (isDash && (by === 'host' || this.role === 'host')) {
      this.dashStrikes += 1;
    }

    const rallyMult = Math.min(1.42, 1 + this.rally * 0.032);
    const bonusMult = (isDash ? 1.18 : 1.0) * (isFire ? 1.24 : 1.0);
    const nextSpeed = Math.min(
      MAX_BALL_SPEED,
      BASE_BALL_SPEED * this.speedScale * rallyMult * bonusMult
    );

    const maxAngle = Math.PI * 0.36;
    const spin = clamp(paddle.vx / 1400, -0.22, 0.22);
    const angle = clamp(rel * maxAngle + spin, -maxAngle, maxAngle);

    this.ball.speed = nextSpeed;
    this.ball.vx = Math.sin(angle) * nextSpeed;
    this.ball.vy = Math.cos(angle) * nextSpeed * outDirY;
    this.ball.y =
      outDirY === -1
        ? paddle.y - this.ball.radius - 1
        : paddle.y + paddle.height + this.ball.radius + 1;

    if (isDash || isFire) {
      this.shakeTimer = 0.14;
      this.spawnBurst(
        this.ball.x,
        this.ball.y,
        isFire ? COLORS.fireball : COLORS.cyan,
        isFire ? 14 : 9
      );
      if (isFire) {
        this.spawnText(this.ball.x, this.ball.y + outDirY * 26, '¡TIRO FUEGO!', COLORS.fireball);
      } else {
        this.spawnText(this.ball.x, this.ball.y + outDirY * 26, '¡REMATE!', COLORS.cyan);
      }
    } else {
      this.spawnBurst(this.ball.x, this.ball.y, by === 'host' ? COLORS.paddle : '#e879f9', 6);
    }

    this.callbacks.onPaddleHit?.(isDash, isFire, by);
  }

  private awardGoal(scorer: 'host' | 'guest'): void {
    if (scorer === 'host') {
      this.hostScore += 1;
      this.goalFlashColor = COLORS.cyan;
    } else {
      this.guestScore += 1;
      this.goalFlashColor = '#e879f9';
    }
    this.rally = 0;
    this.goalFlashTimer = 0.45;
    this.shakeTimer = 0.22;
    this.servePauseTimer = SERVE_PAUSE_SEC;

    const mySideScored =
      (this.role === 'guest' && scorer === 'guest') ||
      (this.role !== 'guest' && scorer === 'host');
    this.spawnText(
      LOGICAL_WIDTH * 0.5,
      LOGICAL_HEIGHT * 0.5,
      mySideScored ? '¡GOL!' : '¡PUNTO RIVAL!',
      mySideScored ? COLORS.emerald : COLORS.danger
    );

    // Saca hacia quien encajó el gol
    this.ball = this.createBall(scorer === 'host' ? -1 : 1);
    this.callbacks.onGoal?.(scorer);
  }

  createSnapshot(): HostSnapshotMsg {
    return {
      t: 'sn',
      tick: this.tickCount,
      bx: Math.round(this.ball.x * 10) / 10,
      by: Math.round(this.ball.y * 10) / 10,
      bvx: Math.round(this.ball.vx),
      bvy: Math.round(this.ball.vy),
      hx: Math.round(this.hostPaddle.x * 10) / 10,
      hvx: Math.round(this.hostPaddle.vx),
      gx: Math.round(this.guestPaddle.x * 10) / 10,
      hs: this.hostScore,
      gs: this.guestScore,
      rem: Math.round(this.remainingTime * 10) / 10,
      hFire: Math.round(this.hostFireTimer * 10) / 10,
      gFire: Math.round(this.guestFireTimer * 10) / 10,
      rally: this.rally,
      sentAt: Date.now()
    };
  }

  applyHostSnapshot(snap: HostSnapshotMsg, rttMs: number): void {
    if (snap.tick <= this.lastSnapTick) return;
    this.lastSnapTick = snap.tick;

    const scoredByHost = snap.hs > this.hostScore;
    const scoredByGuest = snap.gs > this.guestScore;

    this.hostScore = snap.hs;
    this.guestScore = snap.gs;
    this.remainingTime = Math.max(0, snap.rem);
    this.hostFireTimer = snap.hFire;
    this.guestFireTimer = snap.gFire;
    this.rally = snap.rally;
    if (snap.rally > this.maxRally) this.maxRally = snap.rally;

    const paddleHalfRttSec = clamp(rttMs * 0.0005, 0, 0.08);
    this.remoteHostVx = snap.hvx ?? 0;
    this.remoteHostTargetX = clamp(
      snap.hx + this.remoteHostVx * paddleHalfRttSec,
      0,
      LOGICAL_WIDTH - this.hostPaddle.width
    );
    if (Math.abs(this.remoteHostTargetX - this.hostPaddle.x) > 260 || scoredByHost || scoredByGuest) {
      this.hostPaddle.x = this.remoteHostTargetX;
    }

    // Extrapolar bola RTT/2 adelante y corregir suavemente salvo salto de saque
    const halfRttSec = clamp(rttMs * 0.0005, 0, 0.12);
    const targetBx = clamp(snap.bx + snap.bvx * halfRttSec, this.ball.radius, LOGICAL_WIDTH - this.ball.radius);
    const targetBy = snap.by + snap.bvy * halfRttSec;

    this.ball.vx = snap.bvx;
    this.ball.vy = snap.bvy;

    const dist = Math.hypot(targetBx - this.ball.x, targetBy - this.ball.y);
    if (dist > 140 || scoredByHost || scoredByGuest) {
      this.ball.x = targetBx;
      this.ball.y = targetBy;
      this.ball.trail = [];
    } else {
      this.ball.x += (targetBx - this.ball.x) * 0.55;
      this.ball.y += (targetBy - this.ball.y) * 0.55;
    }

    if (scoredByHost || scoredByGuest) {
      this.goalFlashTimer = 0.45;
      this.goalFlashColor = scoredByGuest ? COLORS.cyan : '#e879f9';
      this.shakeTimer = 0.2;
      this.spawnText(
        LOGICAL_WIDTH * 0.5,
        LOGICAL_HEIGHT * 0.5,
        scoredByGuest ? '¡GOL!' : '¡PUNTO RIVAL!',
        scoredByGuest ? COLORS.emerald : COLORS.danger
      );
      this.callbacks.onGoal?.(scoredByHost ? 'host' : 'guest');
    }
  }

  private stepBallVisualOnly(dt: number): void {
    this.ball.x += this.ball.vx * dt;
    this.ball.y += this.ball.vy * dt;
    if (this.ball.x - this.ball.radius <= 0) {
      this.ball.x = this.ball.radius;
      this.ball.vx = Math.abs(this.ball.vx);
    } else if (this.ball.x + this.ball.radius >= LOGICAL_WIDTH) {
      this.ball.x = LOGICAL_WIDTH - this.ball.radius;
      this.ball.vx = -Math.abs(this.ball.vx);
    }
    if (
      this.ball.vy < 0 &&
      this.ball.y - this.ball.radius <= this.guestPaddle.y + this.guestPaddle.height &&
      this.ball.y + this.ball.radius >= this.guestPaddle.y &&
      this.ball.x >= this.guestPaddle.x - 16 &&
      this.ball.x <= this.guestPaddle.x + this.guestPaddle.width + 16
    ) {
      const center = this.guestPaddle.x + this.guestPaddle.width * 0.5;
      const rel = clamp((this.ball.x - center) / (this.guestPaddle.width * 0.5), -1, 1);
      const speed = Math.hypot(this.ball.vx, this.ball.vy) || this.ball.speed;
      const maxAngle = Math.PI * 0.36;
      const spin = clamp(this.guestPaddle.vx / 1400, -0.22, 0.22);
      const angle = clamp(rel * maxAngle + spin, -maxAngle, maxAngle);
      this.ball.vx = Math.sin(angle) * speed;
      this.ball.vy = Math.abs(Math.cos(angle) * speed);
      this.ball.y = this.guestPaddle.y + this.guestPaddle.height + this.ball.radius + 1;
    }
    this.pushTrailPoint();
  }

  private pushTrailPoint(): void {
    this.ball.trail.push({ x: this.ball.x, y: this.ball.y });
    if (this.ball.trail.length > 9) {
      this.ball.trail.shift();
    }
  }

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 210;
      const maxLife = 0.28 + Math.random() * 0.22;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        radius: 3 + Math.random() * 4,
        color,
        alpha: 1,
        life: maxLife,
        maxLife
      });
    }
  }

  private spawnText(x: number, y: number, text: string, color: string): void {
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 0.9,
      maxLife: 0.9
    });
  }

  private stepParticlesAndTexts(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.alpha = p.life / p.maxLife;
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y -= 42 * dt;
    }
  }

  getSummary(isNewRecord: boolean, rttMs: number, transportLabel: string): PongSessionStats {
    const isGuest = this.role === 'guest';
    const myScore = isGuest ? this.guestScore : this.hostScore;
    const rivalScore = isGuest ? this.hostScore : this.guestScore;
    const outcome =
      myScore > rivalScore ? 'win' : myScore < rivalScore ? 'lose' : 'draw';

    return {
      myScore,
      rivalScore,
      durationSec: this.durationSec,
      maxRally: this.maxRally,
      dashStrikes: this.dashStrikes,
      powersUsed: this.powersUsed,
      outcome,
      rttMs: Math.round(rttMs),
      transportLabel,
      isNewRecord
    };
  }
}
