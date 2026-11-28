import type {
  FloatingText,
  GameDurationSec,
  KeeperSessionStats,
  LaneConfig,
  Particle,
  TrackingSample
} from '../types';
import { COLORS, LOGICAL_WIDTH } from './constants';

export const GOAL_LEFT = 56;
export const GOAL_RIGHT = 1224;
export const GOAL_TOP = 92;
export const GOAL_BOTTOM = 678;
export const PENALTY_ORIGIN_X = 640;
export const PENALTY_ORIGIN_Y = 398;

export const BASE_GLOVE_RADIUS = 48;
export const WALL_GLOVE_RADIUS = 72;
export const WALL_MODE_STREAK = 5;
export const WALL_MODE_DURATION_SEC = 7.0;

export interface KeeperCameraLayout {
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  keeperSpan: number;
  keeperLeft: number;
}

export interface KeeperImpactRing {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  life: number;
  maxLife: number;
}

export type KeeperShotKind = 'normal' | 'curve' | 'power' | 'golden';
export type KeeperShotZone =
  | 'top_left'
  | 'top_right'
  | 'mid_left'
  | 'mid_right'
  | 'low_left'
  | 'low_right'
  | 'center_high'
  | 'center_low';

export interface KeeperGloveState {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  tracked: boolean;
  lostTimer: number;
  flashTimer: number;
  side: 'left' | 'right';
}

export interface KeeperShot {
  id: number;
  kind: KeeperShotKind;
  zone: KeeperShotZone;
  phase: 'windup' | 'flight' | 'saved' | 'goal';
  phaseTimer: number;
  windupDuration: number;
  flightDuration: number;
  progress: number;
  originX: number;
  originY: number;
  targetX: number;
  targetY: number;
  curvePx: number;
  arcHeight: number;
  x: number;
  y: number;
  radius: number;
  spinAngle: number;
  deflectVx: number;
  deflectVy: number;
  trail: Array<{ x: number; y: number; r: number }>;
}

export interface KeeperCallbacks {
  onSave?: (combo: number, isTopCorner: boolean, isGolden: boolean) => void;
  onGoal?: () => void;
  onWallMode?: () => void;
  onKick?: (kind: KeeperShotKind) => void;
  onCountdownTick?: (sec: number) => void;
}

const SHOT_ZONES: Array<{ zone: KeeperShotZone; x: number; y: number; isTop: boolean; arc: number }> = [
  { zone: 'top_left', x: GOAL_LEFT + 82, y: GOAL_TOP + 76, isTop: true, arc: 86 },
  { zone: 'top_right', x: GOAL_RIGHT - 82, y: GOAL_TOP + 76, isTop: true, arc: 86 },
  { zone: 'mid_left', x: GOAL_LEFT + 115, y: (GOAL_TOP + GOAL_BOTTOM) * 0.5 - 10, isTop: false, arc: 52 },
  { zone: 'mid_right', x: GOAL_RIGHT - 115, y: (GOAL_TOP + GOAL_BOTTOM) * 0.5 - 10, isTop: false, arc: 52 },
  { zone: 'low_left', x: GOAL_LEFT + 110, y: GOAL_BOTTOM - 68, isTop: false, arc: 24 },
  { zone: 'low_right', x: GOAL_RIGHT - 110, y: GOAL_BOTTOM - 68, isTop: false, arc: 24 },
  { zone: 'center_high', x: PENALTY_ORIGIN_X, y: GOAL_TOP + 92, isTop: true, arc: 76 },
  { zone: 'center_low', x: PENALTY_ORIGIN_X, y: GOAL_BOTTOM - 78, isTop: false, arc: 26 }
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Calcula el rectángulo de cámara escalado para que la portería amplia cubra casi
 * todo el encuadre y el jugador deba desplazarse hasta los extremos reales.
 */
export function computeKeeperCameraLayout(
  lane: LaneConfig,
  videoAspect = 16 / 9
): KeeperCameraLayout {
  const safeAspect = clamp(videoAspect || 16 / 9, 0.5, 2.5);
  const keeperSpan = clamp(lane.laneWidth * 1.55, 0.94, 1.0);
  const keeperLeft = clamp(lane.laneCenter - keeperSpan * 0.5, 0, 1 - keeperSpan);
  const goalW = GOAL_RIGHT - GOAL_LEFT;
  const goalH = GOAL_BOTTOM - GOAL_TOP;
  const drawW = goalW / keeperSpan;
  const drawH = Math.min(drawW / safeAspect, goalH * 1.42);
  const drawX = GOAL_LEFT - keeperLeft * drawW;
  const drawY = GOAL_TOP - (drawH - goalH) * 0.46;
  return { drawX, drawY, drawW, drawH, keeperSpan, keeperLeft };
}

/**
 * Mapea una coordenada normalizada ya espejada [0, 1] al espacio 1:1 del lienzo de portería.
 */
export function mapKeeperCameraPoint(
  rawMirroredX: number,
  rawY: number,
  lane: LaneConfig,
  videoAspect = 16 / 9
): { x: number; y: number } {
  const layout = computeKeeperCameraLayout(lane, videoAspect);
  return {
    x: layout.drawX + clamp(rawMirroredX, 0, 1) * layout.drawW,
    y: layout.drawY + clamp(rawY, 0, 1) * layout.drawH
  };
}

function createGlove(side: 'left' | 'right'): KeeperGloveState {
  const x = side === 'left' ? PENALTY_ORIGIN_X - 76 : PENALTY_ORIGIN_X + 76;
  const y = 418;
  return {
    x,
    y,
    targetX: x,
    targetY: y,
    tracked: false,
    lostTimer: 1,
    flashTimer: 0,
    side
  };
}

export class KeeperEngine {
  private readonly callbacks: KeeperCallbacks;

  durationSec: GameDurationSec = 60;
  remainingTime = 60;
  speedScale = 1.0;

  score = 0;
  saves = 0;
  goalsConceded = 0;
  combo = 0;
  maxCombo = 0;
  topCornerSaves = 0;
  wallCharge = 0;
  wallModeTimer = 0;
  wallModesTriggered = 0;

  bodyX = PENALTY_ORIGIN_X;
  bodyY = 430;
  bodyDropOffset = 0;
  private bodyTargetX = PENALTY_ORIGIN_X;
  private bodyTargetY = 430;

  leftGlove: KeeperGloveState = createGlove('left');
  rightGlove: KeeperGloveState = createGlove('right');

  activeShot: KeeperShot | null = null;
  nextShotCooldown = 0.75;
  private nextShotId = 1;
  private lastZoneIndex = -1;

  particles: Particle[] = [];
  floatingTexts: FloatingText[] = [];
  impactRings: KeeperImpactRing[] = [];
  shakeTimer = 0;
  goalFlashTimer = 0;
  saveFlashTimer = 0;
  netRipple: { x: number; y: number; timer: number } | null = null;
  strikerKickPose = 0;

  private lastCountdownBeep = -1;

  constructor(callbacks: KeeperCallbacks = {}) {
    this.callbacks = callbacks;
  }

  getActiveGloveRadius(): number {
    return this.wallModeTimer > 0 ? WALL_GLOVE_RADIUS : BASE_GLOVE_RADIUS;
  }

  startNewGame(durationSec: GameDurationSec, speedScale = 1.0): void {
    this.durationSec = durationSec;
    this.remainingTime = durationSec;
    this.setSpeedScale(speedScale);

    this.score = 0;
    this.saves = 0;
    this.goalsConceded = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.topCornerSaves = 0;
    this.wallCharge = 0;
    this.wallModeTimer = 0;
    this.wallModesTriggered = 0;

    this.bodyX = PENALTY_ORIGIN_X;
    this.bodyY = 430;
    this.bodyDropOffset = 0;
    this.bodyTargetX = PENALTY_ORIGIN_X;
    this.bodyTargetY = 430;

    this.leftGlove = createGlove('left');
    this.rightGlove = createGlove('right');

    this.activeShot = null;
    this.nextShotCooldown = 0.75;
    this.nextShotId = 1;
    this.lastZoneIndex = -1;

    this.particles = [];
    this.floatingTexts = [];
    this.impactRings = [];
    this.shakeTimer = 0;
    this.goalFlashTimer = 0;
    this.saveFlashTimer = 0;
    this.netRipple = null;
    this.strikerKickPose = 0;
    this.lastCountdownBeep = -1;
  }

  setSpeedScale(scale: number): void {
    this.speedScale = clamp(scale, 0.6, 1.5);
  }

  updateFromSample(
    sample: TrackingSample,
    lane: LaneConfig,
    dtSec: number,
    videoAspect = 16 / 9
  ): void {
    const bodyMapped = mapKeeperCameraPoint(sample.rawMirroredX, 0.52, lane, videoAspect);
    this.bodyTargetX = clamp(bodyMapped.x, GOAL_LEFT + 28, GOAL_RIGHT - 28);

    let yOffset = 0;
    if (sample.hipDropDelta > 0.03) {
      yOffset += clamp((sample.hipDropDelta - 0.03) * 1450, 0, 140);
    }
    if (sample.verticalDelta < -0.025) {
      yOffset -= clamp((-sample.verticalDelta - 0.025) * 1800, 0, 130);
    }
    this.bodyDropOffset = yOffset;
    this.bodyTargetY = clamp(442 + yOffset, 305, 595);

    const mapWrist = (
      pt: { x: number; y: number } | null,
      glove: KeeperGloveState,
      restOffsetX: number
    ) => {
      if (pt) {
        const mapped = mapKeeperCameraPoint(pt.x, pt.y, lane, videoAspect);
        glove.targetX = clamp(mapped.x, GOAL_LEFT - 18, GOAL_RIGHT + 18);
        glove.targetY = clamp(mapped.y, GOAL_TOP + 16, GOAL_BOTTOM - 16);
        glove.tracked = true;
        glove.lostTimer = 0;
      } else {
        glove.lostTimer += dtSec;
        if (glove.lostTimer > 0.35) {
          glove.tracked = false;
          glove.targetX = clamp(this.bodyTargetX + restOffsetX, GOAL_LEFT + 20, GOAL_RIGHT - 20);
          glove.targetY = clamp(this.bodyTargetY - 12, GOAL_TOP + 22, GOAL_BOTTOM - 22);
        }
      }
    };

    mapWrist(sample.overlayPoints.leftWrist, this.leftGlove, -68);
    mapWrist(sample.overlayPoints.rightWrist, this.rightGlove, 68);

    this.smoothPoseTargets(dtSec);
  }

  updateFromDemoPointer(normX: number, normY: number, dtSec: number): void {
    const px = clamp(GOAL_LEFT + clamp(normX, 0, 1) * (GOAL_RIGHT - GOAL_LEFT), GOAL_LEFT, GOAL_RIGHT);
    const py = clamp(
      GOAL_TOP + 24 + clamp(normY, 0, 1) * (GOAL_BOTTOM - GOAL_TOP - 48),
      GOAL_TOP + 24,
      GOAL_BOTTOM - 24
    );

    this.bodyTargetX = this.bodyTargetX * 0.72 + px * 0.28;
    this.bodyTargetY = clamp(430 + (py - 410) * 0.32, 330, 540);
    this.bodyDropOffset = this.bodyTargetY - 430;

    this.leftGlove.tracked = true;
    this.leftGlove.lostTimer = 0;
    this.leftGlove.targetX = clamp(px - 42, GOAL_LEFT - 18, GOAL_RIGHT + 18);
    this.leftGlove.targetY = py;

    this.rightGlove.tracked = true;
    this.rightGlove.lostTimer = 0;
    this.rightGlove.targetX = clamp(px + 42, GOAL_LEFT - 18, GOAL_RIGHT + 18);
    this.rightGlove.targetY = py;

    this.smoothPoseTargets(dtSec);
  }

  private smoothPoseTargets(dtSec: number): void {
    const alpha = 1 - Math.exp(-20 * Math.max(0.001, dtSec));
    this.bodyX += (this.bodyTargetX - this.bodyX) * alpha;
    this.bodyY += (this.bodyTargetY - this.bodyY) * alpha;

    this.leftGlove.x += (this.leftGlove.targetX - this.leftGlove.x) * alpha;
    this.leftGlove.y += (this.leftGlove.targetY - this.leftGlove.y) * alpha;
    this.rightGlove.x += (this.rightGlove.targetX - this.rightGlove.x) * alpha;
    this.rightGlove.y += (this.rightGlove.targetY - this.rightGlove.y) * alpha;
  }

  step(dtSec: number): boolean {
    const dt = Math.max(0, Math.min(dtSec, 0.05));
    this.remainingTime = Math.max(0, this.remainingTime - dt);

    const ceilSec = Math.ceil(this.remainingTime);
    if (ceilSec > 0 && ceilSec <= 5 && ceilSec !== this.lastCountdownBeep) {
      this.lastCountdownBeep = ceilSec;
      this.callbacks.onCountdownTick?.(ceilSec);
    }

    if (this.wallModeTimer > 0) {
      this.wallModeTimer = Math.max(0, this.wallModeTimer - dt);
    }
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.goalFlashTimer > 0) this.goalFlashTimer = Math.max(0, this.goalFlashTimer - dt);
    if (this.saveFlashTimer > 0) this.saveFlashTimer = Math.max(0, this.saveFlashTimer - dt);
    if (this.leftGlove.flashTimer > 0) {
      this.leftGlove.flashTimer = Math.max(0, this.leftGlove.flashTimer - dt);
    }
    if (this.rightGlove.flashTimer > 0) {
      this.rightGlove.flashTimer = Math.max(0, this.rightGlove.flashTimer - dt);
    }
    if (this.netRipple) {
      this.netRipple.timer = Math.max(0, this.netRipple.timer - dt);
      if (this.netRipple.timer <= 0) this.netRipple = null;
    }

    this.updateParticles(dt);
    this.updateFloatingTexts(dt);
    this.updateImpactRings(dt);

    if (!this.activeShot) {
      this.strikerKickPose = Math.max(0, this.strikerKickPose - dt * 2.4);
      this.nextShotCooldown -= dt;
      if (this.nextShotCooldown <= 0 && this.remainingTime > 0.35) {
        this.spawnNextShot();
      }
    } else {
      this.stepActiveShot(dt);
    }

    return this.remainingTime <= 0;
  }

  private spawnNextShot(): void {
    const id = this.nextShotId++;
    let zoneIdx = Math.floor(Math.random() * SHOT_ZONES.length);
    if (zoneIdx === this.lastZoneIndex) {
      zoneIdx = (zoneIdx + 1 + Math.floor(Math.random() * (SHOT_ZONES.length - 1))) % SHOT_ZONES.length;
    }
    this.lastZoneIndex = zoneIdx;
    const preset = SHOT_ZONES[zoneIdx];

    const roll = Math.random();
    let kind: KeeperShotKind = 'normal';
    if (id >= 3) {
      if (roll < 0.14) kind = 'golden';
      else if (roll < 0.38) kind = 'power';
      else if (roll < 0.68) kind = 'curve';
    }

    const jitterX = (Math.random() - 0.5) * 34;
    const jitterY = (Math.random() - 0.5) * 26;
    const targetX = clamp(preset.x + jitterX, GOAL_LEFT + 76, GOAL_RIGHT - 76);
    const targetY = clamp(preset.y + jitterY, GOAL_TOP + 68, GOAL_BOTTOM - 56);

    const windupBase =
      kind === 'power' ? 0.62 : kind === 'golden' ? 0.66 : kind === 'curve' ? 0.76 : 0.70;
    const flightBase =
      kind === 'power' ? 0.68 : kind === 'golden' ? 0.76 : kind === 'curve' ? 0.94 : 0.86;

    const curveSign = targetX >= PENALTY_ORIGIN_X ? -1 : 1;
    const curvePx = kind === 'curve' ? curveSign * (95 + Math.random() * 45) : 0;

    this.activeShot = {
      id,
      kind,
      zone: preset.zone,
      phase: 'windup',
      phaseTimer: 0,
      windupDuration: clamp(windupBase / this.speedScale, 0.42, 1.1),
      flightDuration: clamp(flightBase / this.speedScale, 0.46, 1.35),
      progress: 0,
      originX: PENALTY_ORIGIN_X,
      originY: PENALTY_ORIGIN_Y,
      targetX,
      targetY,
      curvePx,
      arcHeight: preset.arc,
      x: PENALTY_ORIGIN_X,
      y: PENALTY_ORIGIN_Y,
      radius: 12,
      spinAngle: 0,
      deflectVx: 0,
      deflectVy: 0,
      trail: []
    };
  }

  private stepActiveShot(dt: number): void {
    const shot = this.activeShot;
    if (!shot) return;

    shot.phaseTimer += dt;

    if (shot.phase === 'windup') {
      this.strikerKickPose = clamp(shot.phaseTimer / shot.windupDuration, 0, 1);
      if (shot.phaseTimer >= shot.windupDuration) {
        shot.phase = 'flight';
        shot.phaseTimer = 0;
        shot.progress = 0;
        this.strikerKickPose = 1;
        this.callbacks.onKick?.(shot.kind);
      }
      return;
    }

    if (shot.phase === 'flight') {
      this.strikerKickPose = Math.max(0, 1 - shot.phaseTimer * 3.2);
      shot.progress = shot.phaseTimer / shot.flightDuration;
      const t = clamp(shot.progress, 0, 1.06);
      const persp = t * t * 0.55 + t * 0.45;
      const arcSin = Math.sin(Math.min(1, t) * Math.PI);

      shot.x =
        shot.originX + (shot.targetX - shot.originX) * t + arcSin * shot.curvePx;
      shot.y =
        shot.originY + (shot.targetY - shot.originY) * t - arcSin * shot.arcHeight;
      shot.radius = 12 + persp * 30;
      shot.spinAngle += dt * (shot.kind === 'curve' ? 14 : shot.kind === 'power' ? 18 : 9);

      shot.trail.push({ x: shot.x, y: shot.y, r: shot.radius });
      if (shot.trail.length > 8) {
        shot.trail.shift();
      }

      if (shot.progress >= 0.88 && shot.progress <= 1.03) {
        const hit = this.checkSaveCollision(shot);
        if (hit) {
          this.resolveSave(shot, hit);
          return;
        }
      }

      if (shot.progress > 1.03) {
        this.resolveGoal(shot);
      }
      return;
    }

    if (shot.phase === 'saved') {
      shot.x += shot.deflectVx * dt;
      shot.y += shot.deflectVy * dt;
      shot.deflectVy += 920 * dt;
      shot.radius = Math.max(10, shot.radius - dt * 22);
      shot.spinAngle += dt * 16;
      if (shot.phaseTimer >= 0.52) {
        this.finishShotCycle();
      }
      return;
    }

    if (shot.phase === 'goal') {
      shot.radius = Math.max(14, shot.radius - dt * 8);
      if (shot.phaseTimer >= 0.55) {
        this.finishShotCycle();
      }
    }
  }

  private checkSaveCollision(
    shot: KeeperShot
  ): { source: 'left_glove' | 'right_glove' | 'torso'; cx: number; cy: number } | null {
    const gloveR = this.getActiveGloveRadius();
    const reach = gloveR + shot.radius * 0.72;

    if (Math.hypot(shot.x - this.leftGlove.x, shot.y - this.leftGlove.y) <= reach) {
      return { source: 'left_glove', cx: this.leftGlove.x, cy: this.leftGlove.y };
    }
    if (Math.hypot(shot.x - this.rightGlove.x, shot.y - this.rightGlove.y) <= reach) {
      return { source: 'right_glove', cx: this.rightGlove.x, cy: this.rightGlove.y };
    }
    if (
      Math.abs(shot.x - this.bodyX) <= 36 + shot.radius * 0.55 &&
      Math.abs(shot.y - this.bodyY) <= 72 + shot.radius * 0.55
    ) {
      return { source: 'torso', cx: this.bodyX, cy: this.bodyY };
    }
    return null;
  }

  private resolveSave(
    shot: KeeperShot,
    hit: { source: 'left_glove' | 'right_glove' | 'torso'; cx: number; cy: number }
  ): void {
    shot.phase = 'saved';
    shot.phaseTimer = 0;

    const dx = shot.x - hit.cx;
    const dy = shot.y - hit.cy;
    const len = Math.hypot(dx, dy) || 1;
    const sideSign = Math.abs(dx) > 8 ? Math.sign(dx) : shot.x < LOGICAL_WIDTH * 0.5 ? -1 : 1;
    shot.deflectVx = (dx / len) * 620 + sideSign * 260;
    shot.deflectVy = Math.min(-260, (dy / len) * 520 - 240);

    if (hit.source === 'left_glove') this.leftGlove.flashTimer = 0.28;
    else if (hit.source === 'right_glove') this.rightGlove.flashTimer = 0.28;

    this.saves += 1;
    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);

    const isTopCorner = shot.zone === 'top_left' || shot.zone === 'top_right';
    if (isTopCorner) {
      this.topCornerSaves += 1;
    }

    const basePts =
      shot.kind === 'golden'
        ? 240
        : shot.kind === 'power'
          ? 150
          : shot.kind === 'curve'
            ? 130
            : 100;
    const comboMult = 1 + Math.min(this.combo, 8) * 0.15;
    const cornerMult = isTopCorner ? 1.5 : 1;
    const points = Math.round(basePts * comboMult * cornerMult);
    this.score += points;

    if (this.wallModeTimer <= 0) {
      this.wallCharge += 1;
      if (this.wallCharge >= WALL_MODE_STREAK) {
        this.wallCharge = 0;
        this.wallModeTimer = WALL_MODE_DURATION_SEC;
        this.wallModesTriggered += 1;
        this.callbacks.onWallMode?.();
        this.spawnFloatingText(PENALTY_ORIGIN_X, GOAL_TOP + 54, '¡MODO MURO ACTIVADO!', COLORS.edgeGold);
      }
    }

    this.saveFlashTimer = 0.22;
    this.shakeTimer = shot.kind === 'power' ? 0.16 : 0.09;

    const label =
      shot.kind === 'golden'
        ? `¡DORADO! +${points}`
        : isTopCorner
          ? `¡ESCUADRA! +${points}`
          : hit.source === 'torso'
            ? `¡CON EL PECHO! +${points}`
            : `¡PARADÓN! +${points}`;
    const color =
      shot.kind === 'golden'
        ? COLORS.edgeGold
        : isTopCorner
          ? COLORS.cyan
          : COLORS.emerald;
    this.spawnFloatingText(shot.x, clamp(shot.y - 34, GOAL_TOP + 24, GOAL_BOTTOM - 20), label, color);
    this.spawnBurst(
      shot.x,
      shot.y,
      shot.kind === 'golden' ? COLORS.edgeGold : COLORS.cyan,
      16
    );
    this.impactRings.push({
      x: shot.x,
      y: shot.y,
      r: 18,
      maxR: isTopCorner || shot.kind === 'golden' ? 148 : 114,
      color: shot.kind === 'golden' ? COLORS.edgeGold : COLORS.cyan,
      life: 0.38,
      maxLife: 0.38
    });
    this.callbacks.onSave?.(this.combo, isTopCorner, shot.kind === 'golden');
  }

  private resolveGoal(shot: KeeperShot): void {
    shot.phase = 'goal';
    shot.phaseTimer = 0;
    this.goalsConceded += 1;
    this.combo = 0;
    this.wallCharge = 0;
    this.goalFlashTimer = 0.34;
    this.shakeTimer = 0.2;
    this.netRipple = { x: shot.x, y: shot.y, timer: 0.55 };

    this.spawnFloatingText(
      shot.x,
      clamp(shot.y - 30, GOAL_TOP + 30, GOAL_BOTTOM - 30),
      '¡GOL!',
      COLORS.danger
    );
    this.spawnBurst(shot.x, shot.y, COLORS.danger, 12);
    this.impactRings.push({
      x: shot.x,
      y: shot.y,
      r: 16,
      maxR: 120,
      color: COLORS.danger,
      life: 0.42,
      maxLife: 0.42
    });
    this.callbacks.onGoal?.();
  }

  private finishShotCycle(): void {
    this.activeShot = null;
    const minCd = 0.42 / Math.max(0.75, this.speedScale);
    const maxCd = 0.65 / Math.max(0.75, this.speedScale);
    this.nextShotCooldown = clamp(minCd + Math.random() * (maxCd - minCd), 0.28, 0.85);
  }

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const spd = 160 + Math.random() * 280;
      const maxLife = 0.32 + Math.random() * 0.25;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 60,
        radius: 3 + Math.random() * 4,
        color,
        alpha: 1,
        life: maxLife,
        maxLife
      });
    }
  }

  private spawnFloatingText(x: number, y: number, text: string, color: string): void {
    this.floatingTexts.push({
      x: clamp(x, 180, LOGICAL_WIDTH - 180),
      y,
      text,
      color,
      life: 0.9,
      maxLife: 0.9
    });
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 520 * dt;
      p.alpha = clamp(p.life / p.maxLife, 0, 1);
    }
  }

  private updateFloatingTexts(dt: number): void {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      ft.y -= 52 * dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
      }
    }
  }

  private updateImpactRings(dt: number): void {
    for (let i = this.impactRings.length - 1; i >= 0; i--) {
      const ring = this.impactRings[i];
      ring.life -= dt;
      if (ring.life <= 0) {
        this.impactRings.splice(i, 1);
        continue;
      }
      const p = 1 - ring.life / ring.maxLife;
      ring.r = 16 + (ring.maxR - 16) * p;
    }
  }

  getSummary(isNewRecord: boolean): KeeperSessionStats {
    const totalShots = this.saves + this.goalsConceded;
    const saveRatePct = totalShots > 0 ? Math.round((this.saves / totalShots) * 100) : 100;
    return {
      score: this.score,
      durationSec: this.durationSec,
      saves: this.saves,
      goalsConceded: this.goalsConceded,
      saveRatePct,
      topCornerSaves: this.topCornerSaves,
      maxCombo: this.maxCombo,
      wallModesTriggered: this.wallModesTriggered,
      isNewRecord
    };
  }
}
