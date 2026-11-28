import type {
  Ball,
  Brick,
  FloatingText,
  GameDurationSec,
  Paddle,
  Particle,
  SessionStats,
  TrackingSource
} from '../types';
import {
  BALL_BASE_SPEED,
  BALL_MAX_SPEED,
  BALL_RADIUS,
  BALL_RESPAWN_DELAY_SEC,
  BALL_SERVE_GRACE_SEC,
  COLORS,
  DASH_BONUS_POINTS,
  DASH_SPEED_THRESHOLD,
  JUMP_SERVE_THRESHOLD,
  LOGICAL_WIDTH,
  MAX_COMBO,
  PADDLE_HEIGHT,
  PADDLE_MAX_WIDTH,
  PADDLE_MIN_WIDTH,
  PADDLE_WIDTH,
  PADDLE_Y,
  PLAYFIELD_LEFT,
  PLAYFIELD_RIGHT,
  POWER_COOLDOWN_SEC,
  POWER_DURATION_SEC,
  POWER_SLOWMO_FACTOR,
  SQUAT_DROP_THRESHOLD,
  TARGET_BRICK_SCORE,
  TARGET_RESPAWN_DELAY_SEC,
  WAVE_CLEAR_BONUS
} from './constants';
import { createWaveBricks } from './levels';
import { stepBallSubsteps } from './physics';

export interface EngineCallbacks {
  onPaddleHit?: () => void;
  onWallHit?: () => void;
  onBrickBreak?: (combo: number, isEdgeBonus: boolean) => void;
  onBrickArmorHit?: () => void;
  onWaveClear?: (wave: number) => void;
  onMiss?: () => void;
  onCountdownTick?: (secondsLeft: number) => void;
  onDashStrike?: () => void;
  onPowerActivate?: () => void;
  onBallLaunch?: () => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function computePaddleWidth(speedScale: number): number {
  const clamped = clamp(speedScale, 0.6, 1.5);
  const t = (clamped - 0.6) / (1.5 - 0.6);
  return Math.round(PADDLE_MAX_WIDTH + (PADDLE_MIN_WIDTH - PADDLE_MAX_WIDTH) * t);
}

export class ArkanoidEngine {
  durationSec: GameDurationSec = 60;
  remainingTime = 60;
  score = 0;
  combo = 1;
  maxCombo = 1;
  wave = 1;
  bricksBroken = 0;
  misses = 0;
  laneCrossings = 0;
  totalDistanceCovered = 0;
  dashStrikes = 0;
  squatsTriggered = 0;

  paddle: Paddle;
  ball: Ball;
  bricks: Brick[] = [];
  particles: Particle[] = [];
  floatingTexts: FloatingText[] = [];

  respawnTimer = 0;
  missFlashTimer = 0;
  shakeTimer = 0;
  fireballTimer = 0;
  powerCooldown = 0;
  dashCharged = false;
  trackingSource: TrackingSource = 'lost';
  isLeaning = false;
  hipDropDelta = 0;

  private lastSideVisited: 'left' | 'right' | null = null;
  private prevNormX = 0.5;
  private lastTickSecond = -1;
  private speedScale = 1.0;
  private targetRespawnTimer = 0;
  private serveGraceTimer = 0;
  private readonly callbacks: EngineCallbacks;

  constructor(callbacks: EngineCallbacks = {}) {
    this.callbacks = callbacks;
    this.paddle = {
      x: PLAYFIELD_LEFT + (PLAYFIELD_RIGHT - PLAYFIELD_LEFT - PADDLE_WIDTH) * 0.5,
      y: PADDLE_Y,
      width: PADDLE_WIDTH,
      height: PADDLE_HEIGHT,
      vx: 0,
      targetNormX: 0.5
    };
    this.ball = this.createLaunchedBall(BALL_BASE_SPEED);
    this.bricks = createWaveBricks(1);
    this.refreshTargetBrick();
  }

  private createLaunchedBall(speed: number, paddleVx = 0): Ball {
    const startX = this.paddle.x + this.paddle.width * 0.5;
    const startY = this.paddle.y - BALL_RADIUS - 4;
    const angle =
      Math.abs(paddleVx) > 80
        ? clamp(paddleVx / 1600, -0.45, 0.45)
        : (Math.random() > 0.5 ? 1 : -1) * (0.28 + Math.random() * 0.16);
    return {
      x: startX,
      y: startY,
      vx: Math.sin(angle) * speed,
      vy: -Math.cos(angle) * speed,
      radius: BALL_RADIUS,
      speed,
      trail: []
    };
  }

  startNewGame(
    durationSec: GameDurationSec,
    initialNormX = 0.5,
    ballSpeedScale = 1.0
  ): void {
    this.durationSec = durationSec;
    this.remainingTime = durationSec;
    this.speedScale = clamp(ballSpeedScale, 0.6, 1.5);
    this.score = 0;
    this.combo = 1;
    this.maxCombo = 1;
    this.wave = 1;
    this.bricksBroken = 0;
    this.misses = 0;
    this.laneCrossings = 0;
    this.totalDistanceCovered = 0;
    this.dashStrikes = 0;
    this.squatsTriggered = 0;
    this.respawnTimer = 0;
    this.serveGraceTimer = 0;
    this.missFlashTimer = 0;
    this.shakeTimer = 0;
    this.fireballTimer = 0;
    this.powerCooldown = 0;
    this.dashCharged = false;
    this.targetRespawnTimer = 0;
    this.particles = [];
    this.floatingTexts = [];
    this.lastSideVisited = null;
    this.prevNormX = clamp(initialNormX, 0, 1);
    this.lastTickSecond = -1;

    this.paddle.width = computePaddleWidth(this.speedScale);
    this.paddle.targetNormX = this.prevNormX;
    this.paddle.x =
      PLAYFIELD_LEFT + this.prevNormX * (PLAYFIELD_RIGHT - PLAYFIELD_LEFT - this.paddle.width);
    this.paddle.vx = 0;

    this.bricks = createWaveBricks(1);
    this.refreshTargetBrick();
    this.ball = this.createLaunchedBall(BALL_BASE_SPEED * this.speedScale);
  }

  /** Permite ajustar dificultad en caliente (p. ej. desde pausa) manteniendo la partida. */
  setBallSpeedScale(ballSpeedScale: number): void {
    const prevScale = this.speedScale;
    this.speedScale = clamp(ballSpeedScale, 0.6, 1.5);
    const ratio = prevScale > 0 ? this.speedScale / prevScale : 1;

    const oldCenter = this.paddle.x + this.paddle.width * 0.5;
    this.paddle.width = computePaddleWidth(this.speedScale);
    this.paddle.x = clamp(
      oldCenter - this.paddle.width * 0.5,
      PLAYFIELD_LEFT,
      PLAYFIELD_RIGHT - this.paddle.width
    );

    this.ball.speed = clamp(
      this.ball.speed * ratio,
      BALL_BASE_SPEED * 0.6,
      BALL_MAX_SPEED * this.speedScale
    );
    const mag = Math.hypot(this.ball.vx, this.ball.vy) || 1;
    this.ball.vx = (this.ball.vx / mag) * this.ball.speed;
    this.ball.vy = (this.ball.vy / mag) * this.ball.speed;
  }

  /** Activa el poder de bola perforante + cámara lenta leve (eje Y o Espacio en demo). */
  triggerPower(): boolean {
    if (this.fireballTimer > 0 || this.powerCooldown > 0) return false;
    this.fireballTimer = POWER_DURATION_SEC;
    this.powerCooldown = POWER_COOLDOWN_SEC;
    this.squatsTriggered += 1;
    this.shakeTimer = Math.max(this.shakeTimer, 0.14);
    this.floatingTexts.push({
      x: this.paddle.x + this.paddle.width * 0.5,
      y: this.paddle.y - 36,
      text: '¡PODER FUEGO!',
      color: COLORS.fireball,
      life: 1.0,
      maxLife: 1.0
    });
    this.spawnExplosion(
      this.paddle.x + this.paddle.width * 0.5,
      this.paddle.y,
      COLORS.fireball,
      14
    );
    this.callbacks.onPowerActivate?.();
    return true;
  }

  refreshTargetBrick(): void {
    if (this.bricks.some((b) => b.isTarget && b.hp > 0)) return;
    const alive = this.bricks.filter((b) => b.hp > 0);
    if (alive.length < 2) return;

    const paddleCenter = this.paddle.x + this.paddle.width * 0.5;
    let best = alive[0];
    let bestDist = -1;
    for (const brick of alive) {
      const dist = Math.abs(brick.x + brick.width * 0.5 - paddleCenter);
      if (dist > bestDist) {
        bestDist = dist;
        best = brick;
      }
    }

    best.isTarget = true;
    best.score = Math.max(best.score, TARGET_BRICK_SCORE);
  }

  /** Lanza la bola si está esperando saque sobre la pala. */
  triggerServe(isAuto = false): boolean {
    if (this.respawnTimer <= 0) return false;
    this.respawnTimer = 0;
    this.serveGraceTimer = 0;
    this.ball = this.createLaunchedBall(this.ball.speed, this.paddle.vx);
    this.floatingTexts.push({
      x: this.paddle.x + this.paddle.width * 0.5,
      y: this.paddle.y - 32,
      text: isAuto ? '¡SAQUE AUTO!' : '¡SAQUE!',
      color: COLORS.cyan,
      life: 0.65,
      maxLife: 0.65
    });
    this.spawnExplosion(
      this.paddle.x + this.paddle.width * 0.5,
      this.paddle.y - 6,
      COLORS.cyan,
      8
    );
    this.callbacks.onBallLaunch?.();
    return true;
  }

  updateControl(
    normX: number,
    source: TrackingSource,
    isLeaning: boolean,
    hipDropDelta = 0,
    verticalDelta = 0
  ): void {
    const clamped = clamp(normX, 0, 1);
    this.paddle.targetNormX = clamped;
    this.trackingSource = source;
    this.isLeaning = isLeaning;
    this.hipDropDelta = hipDropDelta;

    if (this.respawnTimer > 0) {
      if (this.serveGraceTimer <= 0 && verticalDelta <= JUMP_SERVE_THRESHOLD) {
        this.triggerServe(false);
      }
      return;
    }

    if (source === 'hips' && hipDropDelta >= SQUAT_DROP_THRESHOLD) {
      this.triggerPower();
    }
  }

  /**
   * Avanza la simulación un paso de tiempo dtSec (en segundos).
   * Devuelve `true` cuando el cronómetro llega a 0.
   */
  step(dtSec: number): boolean {
    const dt = Math.min(dtSec, 0.05);
    this.remainingTime = Math.max(0, this.remainingTime - dt);

    const wholeSec = Math.ceil(this.remainingTime);
    if (wholeSec <= 5 && wholeSec >= 1 && wholeSec !== this.lastTickSecond) {
      this.lastTickSecond = wholeSec;
      this.callbacks.onCountdownTick?.(wholeSec);
    }

    if (this.fireballTimer > 0) {
      this.fireballTimer = Math.max(0, this.fireballTimer - dt);
    } else if (this.powerCooldown > 0) {
      this.powerCooldown = Math.max(0, this.powerCooldown - dt);
    }

    if (this.targetRespawnTimer > 0) {
      this.targetRespawnTimer = Math.max(0, this.targetRespawnTimer - dt);
      if (this.targetRespawnTimer === 0) {
        this.refreshTargetBrick();
      }
    }

    // Actualiza posición y velocidad de la pala dentro del carril real
    const prevPaddleX = this.paddle.x;
    const minPaddleX = PLAYFIELD_LEFT;
    const maxPaddleX = PLAYFIELD_RIGHT - this.paddle.width;
    const desiredX = minPaddleX + this.paddle.targetNormX * (maxPaddleX - minPaddleX);
    const followFactor = 1 - Math.exp(-26 * dt);
    this.paddle.x += (desiredX - this.paddle.x) * followFactor;
    this.paddle.vx = dt > 0 ? (this.paddle.x - prevPaddleX) / dt : 0;

    // Telemetría de desplazamiento lateral real
    const normDelta = Math.abs(this.paddle.targetNormX - this.prevNormX);
    if (normDelta > 0.002) {
      this.totalDistanceCovered += normDelta;
    }
    this.prevNormX = this.paddle.targetNormX;

    if (this.paddle.targetNormX < 0.25) {
      if (this.lastSideVisited === 'right') {
        this.laneCrossings += 1;
      }
      this.lastSideVisited = 'left';
    } else if (this.paddle.targetNormX > 0.75) {
      if (this.lastSideVisited === 'left') {
        this.laneCrossings += 1;
      }
      this.lastSideVisited = 'right';
    }

    if (this.missFlashTimer > 0) this.missFlashTimer = Math.max(0, this.missFlashTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);

    this.updateEffects(dt);

    // Respawn de bola sobre la pala si cayó previamente (salto o timeout de 5 s)
    if (this.respawnTimer > 0) {
      if (this.serveGraceTimer > 0) {
        this.serveGraceTimer = Math.max(0, this.serveGraceTimer - dt);
      }
      this.respawnTimer = Math.max(0, this.respawnTimer - dt);
      this.ball.x = this.paddle.x + this.paddle.width * 0.5;
      this.ball.y = this.paddle.y - BALL_RADIUS - 4;
      this.ball.trail = [];
      if (this.respawnTimer === 0) {
        this.triggerServe(true);
      }
      return this.remainingTime <= 0;
    }

    this.ball.trail.push({ x: this.ball.x, y: this.ball.y });
    if (this.ball.trail.length > 7) {
      this.ball.trail.shift();
    }

    const isFireball = this.fireballTimer > 0;
    const ballDt = isFireball ? dt * POWER_SLOWMO_FACTOR : dt;
    const events = stepBallSubsteps(
      this.ball,
      this.paddle,
      this.bricks,
      ballDt,
      4,
      isFireball,
      { left: PLAYFIELD_LEFT, right: PLAYFIELD_RIGHT }
    );

    if (events.paddleHit) {
      if (Math.abs(this.paddle.vx) >= DASH_SPEED_THRESHOLD) {
        this.dashStrikes += 1;
        this.dashCharged = true;
        const dashPoints = DASH_BONUS_POINTS * this.combo;
        this.score += dashPoints;
        this.floatingTexts.push({
          x: this.paddle.x + this.paddle.width * 0.5,
          y: this.paddle.y - 24,
          text: `¡CARRERA +${dashPoints}!`,
          color: COLORS.cyan,
          life: 0.75,
          maxLife: 0.75
        });
        this.spawnExplosion(this.ball.x, this.paddle.y, COLORS.cyan, 8);
        this.callbacks.onDashStrike?.();
      } else {
        this.callbacks.onPaddleHit?.();
      }
    } else if (events.wallHit) {
      this.callbacks.onWallHit?.();
    }

    if (events.hitBrickIds.length > 0) {
      let brokeTarget = false;
      for (const brickId of events.hitBrickIds) {
        const brick = this.bricks.find((b) => b.id === brickId);
        if (!brick) continue;

        if (brick.hp > 0 && this.dashCharged) {
          brick.hp = 0;
        }
        this.dashCharged = false;

        if (brick.hp <= 0) {
          this.bricksBroken += 1;
          if (brick.isTarget) brokeTarget = true;
          const gained = brick.score * this.combo;
          this.score += gained;
          this.combo = Math.min(MAX_COMBO, this.combo + 1);
          this.maxCombo = Math.max(this.maxCombo, this.combo);
          this.spawnExplosion(
            brick.x + brick.width * 0.5,
            brick.y + brick.height * 0.5,
            brick.isTarget ? COLORS.target : brick.color,
            brick.isEdgeBonus || brick.isTarget ? 16 : 10
          );
          this.floatingTexts.push({
            x: brick.x + brick.width * 0.5,
            y: brick.y + brick.height * 0.5,
            text: brick.isTarget
              ? `★ +${gained}`
              : `+${gained}${this.combo > 2 ? ` x${this.combo - 1}` : ''}`,
            color: brick.isTarget
              ? COLORS.target
              : brick.isEdgeBonus
                ? COLORS.edgeGold
                : COLORS.textPrimary,
            life: 0.8,
            maxLife: 0.8
          });
          this.callbacks.onBrickBreak?.(this.combo, brick.isEdgeBonus || Boolean(brick.isTarget));
        } else {
          this.score += 40;
          this.spawnExplosion(
            brick.x + brick.width * 0.5,
            brick.y + brick.height * 0.5,
            '#E9D5FF',
            6
          );
          this.callbacks.onBrickArmorHit?.();
        }
      }

      this.bricks = this.bricks.filter((b) => b.hp > 0);
      if (brokeTarget && this.bricks.length > 0) {
        this.targetRespawnTimer = TARGET_RESPAWN_DELAY_SEC;
      }

      if (this.bricks.length === 0) {
        this.wave += 1;
        this.score += WAVE_CLEAR_BONUS;
        this.targetRespawnTimer = 0;
        this.floatingTexts.push({
          x: LOGICAL_WIDTH * 0.5,
          y: 280,
          text: `OLEADA ${this.wave}  +${WAVE_CLEAR_BONUS}`,
          color: COLORS.cyan,
          life: 1.2,
          maxLife: 1.2
        });
        this.bricks = createWaveBricks(this.wave);
        this.refreshTargetBrick();
        this.ball.speed = Math.min(BALL_MAX_SPEED * this.speedScale, this.ball.speed * 1.05);
        const mag = Math.hypot(this.ball.vx, this.ball.vy) || 1;
        this.ball.vx = (this.ball.vx / mag) * this.ball.speed;
        this.ball.vy = (this.ball.vy / mag) * this.ball.speed;
        this.callbacks.onWaveClear?.(this.wave);
      }
    }

    if (events.missed) {
      this.misses += 1;
      this.combo = 1;
      this.dashCharged = false;
      this.missFlashTimer = 0.35;
      this.shakeTimer = 0.2;
      this.respawnTimer = BALL_RESPAWN_DELAY_SEC;
      this.serveGraceTimer = BALL_SERVE_GRACE_SEC;
      this.callbacks.onMiss?.();
    }

    return this.remainingTime <= 0;
  }

  private spawnExplosion(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 90 + Math.random() * 210;
      const life = 0.32 + Math.random() * 0.25;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 2.5 + Math.random() * 3,
        color,
        alpha: 1,
        life,
        maxLife: life
      });
    }
  }

  private updateEffects(dt: number): void {
    for (const brick of this.bricks) {
      if (brick.hitFlash > 0) {
        brick.hitFlash = Math.max(0, brick.hitFlash - dt);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 320 * dt;
      p.life -= dt;
      p.alpha = clamp(p.life / p.maxLife, 0, 1);
      if (p.life <= 0) {
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y -= 48 * dt;
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
      }
    }
  }

  getSummary(isNewRecord: boolean): SessionStats {
    return {
      score: this.score,
      durationSec: this.durationSec,
      wave: this.wave,
      bricksBroken: this.bricksBroken,
      maxCombo: this.maxCombo,
      misses: this.misses,
      laneCrossings: this.laneCrossings,
      totalDistanceCovered: Number(this.totalDistanceCovered.toFixed(1)),
      dashStrikes: this.dashStrikes,
      squatsTriggered: this.squatsTriggered,
      isNewRecord
    };
  }
}
