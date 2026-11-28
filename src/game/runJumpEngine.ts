import type {
  GameDurationSec,
  RunJumpEntity,
  RunJumpEntityKind,
  RunJumpSessionStats,
  TrackingSample,
  TrackingSource
} from '../types';
import { COLORS, MAX_COMBO } from './constants';

export interface RunJumpCallbacks {
  onDodge?: (combo: number) => void;
  onBoost?: (isTurbo: boolean) => void;
  onHit?: (absorbedByShield: boolean) => void;
  onJump?: () => void;
  onCountdownTick?: (secondsLeft: number) => void;
}

const JUMP_VERTICAL_THRESHOLD = -0.036;
const DUCK_VERTICAL_THRESHOLD = 0.048;
const JUMP_DURATION_SEC = 0.68;
const DUCK_GRACE_SEC = 0.22;
const SHIELD_DURATION_SEC = 4.0;
const INVULN_DURATION_SEC = 1.25;
const HIT_SCORE_PENALTY = 150;
const STUMBLE_DURATION_SEC = 1.2;
const STUMBLE_SPEED_FACTOR = 0.48;
const SPAWN_Z = 50;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class RunJumpEngine {
  durationSec: GameDurationSec = 60;
  remainingTime = 60;
  score = 0;
  combo = 1;
  maxCombo = 1;

  stepsCount = 0;
  cadenceSpm = 0;
  jogIntensity = 0;
  distanceMeters = 0;
  worldScrollZ = 0;

  obstaclesDodged = 0;
  boostsCollected = 0;
  jumpsDone = 0;
  ducksDone = 0;

  /** Posición lateral continua del corredor [-1, 1] (-1 izq, 0 centro, +1 dcha) */
  playerX = 0;
  targetPlayerX = 0;
  /** Altura normalizada del salto [0, 1] */
  jumpHeight = 0;
  isDucking = false;
  shieldTimer = 0;
  invulnTimer = 0;
  stumbleTimer = 0;
  missFlashTimer = 0;
  shakeTimer = 0;
  jogPhase = 0;

  trackingSource: TrackingSource = 'lost';
  entities: RunJumpEntity[] = [];
  lastFeedback: { text: string; color: string; timer: number } | null = null;

  private speedScale = 1.0;
  private nextEntityId = 1;
  private nextPatternDistance = 12;
  private lastTickSecond = -1;
  private jumpElapsed = -1;
  private jumpLatchCooldown = 0;
  private duckLatchTimer = 0;
  private duckGraceTimer = 0;
  private demoLane: -1 | 0 | 1 = 0;
  private demoJogActive = true;
  private cadenceSum = 0;
  private cadenceSamples = 0;
  private patternIndex = 0;
  private lastOpenLane: -1 | 0 | 1 = 0;

  private readonly callbacks: RunJumpCallbacks;

  constructor(callbacks: RunJumpCallbacks = {}) {
    this.callbacks = callbacks;
  }

  startNewGame(durationSec: GameDurationSec, speedScale = 1.0): void {
    this.durationSec = durationSec;
    this.remainingTime = durationSec;
    this.speedScale = clamp(speedScale, 0.6, 1.5);
    this.score = 0;
    this.combo = 1;
    this.maxCombo = 1;
    this.stepsCount = 0;
    this.cadenceSpm = 0;
    this.jogIntensity = 0;
    this.distanceMeters = 0;
    this.worldScrollZ = 0;
    this.obstaclesDodged = 0;
    this.boostsCollected = 0;
    this.jumpsDone = 0;
    this.ducksDone = 0;
    this.playerX = 0;
    this.targetPlayerX = 0;
    this.jumpHeight = 0;
    this.isDucking = false;
    this.shieldTimer = 0;
    this.invulnTimer = 0;
    this.stumbleTimer = 0;
    this.missFlashTimer = 0;
    this.shakeTimer = 0;
    this.jogPhase = 0;
    this.entities = [];
    this.lastFeedback = null;
    this.nextEntityId = 1;
    this.nextPatternDistance = 14;
    this.lastTickSecond = -1;
    this.jumpElapsed = -1;
    this.jumpLatchCooldown = 0;
    this.duckLatchTimer = 0;
    this.duckGraceTimer = 0;
    this.demoLane = 0;
    this.demoJogActive = true;
    this.cadenceSum = 0;
    this.cadenceSamples = 0;
    this.patternIndex = 0;
    this.lastOpenLane = 0;
  }

  setSpeedScale(scale: number): void {
    this.speedScale = clamp(scale, 0.6, 1.5);
  }

  setDemoJogging(active: boolean): void {
    this.demoJogActive = active;
  }

  moveDemoLane(delta: -1 | 1): void {
    this.trackingSource = 'demo';
    this.demoLane = clamp(this.demoLane + delta, -1, 1) as -1 | 0 | 1;
    this.targetPlayerX = this.demoLane;
  }

  triggerDemoJump(): void {
    this.trackingSource = 'demo';
    this.startJump();
  }

  triggerDemoDuck(): void {
    this.trackingSource = 'demo';
    this.duckLatchTimer = 0.58;
    if (!this.isDucking) {
      this.ducksDone += 1;
    }
    this.isDucking = true;
  }

  private startJump(): void {
    if (this.jumpElapsed >= 0 || this.jumpLatchCooldown > 0) return;
    this.jumpElapsed = 0;
    this.jumpLatchCooldown = 0.64;
    this.isDucking = false;
    this.duckLatchTimer = 0;
    this.duckGraceTimer = 0;
    this.jumpsDone += 1;
    this.callbacks.onJump?.();
  }

  updateFromSample(sample: TrackingSample): void {
    this.trackingSource = sample.source;
    if (sample.source === 'lost') return;

    // Mapeo continuo del carril útil [0, 1] a [-1, 1]
    this.targetPlayerX = clamp((sample.normX - 0.5) * 2, -1, 1);

    this.cadenceSpm = sample.jogCadenceSpm;
    this.jogIntensity = sample.jogIntensity;

    if (sample.stepTriggered) {
      this.stepsCount += 1;
    }

    if (sample.verticalDelta <= JUMP_VERTICAL_THRESHOLD) {
      this.startJump();
    } else if (sample.verticalDelta >= DUCK_VERTICAL_THRESHOLD) {
      if (!this.isDucking && this.jumpElapsed < 0) {
        this.ducksDone += 1;
      }
      if (this.jumpElapsed < 0) {
        this.isDucking = true;
        this.duckGraceTimer = DUCK_GRACE_SEC;
      }
    } else if (this.duckLatchTimer <= 0 && this.duckGraceTimer <= 0) {
      this.isDucking = false;
    }
  }

  /** Permite crear entidades deterministas desde tests unitarios. */
  spawnEntity(
    kind: RunJumpEntityKind,
    lane: -1 | 0 | 1,
    z = SPAWN_Z,
    spanAllLanes = false
  ): RunJumpEntity {
    const entity: RunJumpEntity = {
      id: this.nextEntityId++,
      kind,
      lane,
      spanAllLanes,
      z,
      resolved: 'pending'
    };
    this.entities.push(entity);
    return entity;
  }

  private spawnNextPattern(): void {
    const lanes: Array<-1 | 0 | 1> = [-1, 0, 1];
    const pickLane = (exclude?: -1 | 0 | 1): -1 | 0 | 1 => {
      const pool = exclude === undefined ? lanes : lanes.filter((l) => l !== exclude);
      return pool[Math.floor(Math.random() * pool.length)];
    };
    const slot = this.patternIndex % 10;
    this.patternIndex += 1;

    if (slot === 0 || slot === 3 || slot === 6) {
      // 1 pilar + moneda en uno de los 2 carriles libres (flujo lateral suave)
      const pillarLane = pickLane();
      const coinLane = pickLane(pillarLane);
      this.spawnEntity('pillar', pillarLane, SPAWN_Z, false);
      this.spawnEntity('boost_coin', coinLane, SPAWN_Z, false);
      this.lastOpenLane = coinLane;
    } else if (slot === 1 || slot === 4 || slot === 7) {
      // 2 pilares dejando 1 carril libre distinto al anterior para invitar al desplazamiento lateral
      const openLane = pickLane(this.lastOpenLane);
      for (const l of lanes) {
        if (l !== openLane) {
          this.spawnEntity('pillar', l, SPAWN_Z, false);
        }
      }
      this.spawnEntity('boost_coin', openLane, SPAWN_Z, false);
      this.lastOpenLane = openLane;
    } else if (slot === 2) {
      // Slalom de 3 boosts laterales
      const startLeft = Math.random() > 0.5;
      const seq: Array<-1 | 0 | 1> = startLeft ? [-1, 0, 1] : [1, 0, -1];
      seq.forEach((l, i) => {
        this.spawnEntity('boost_coin', l, SPAWN_Z + i * 6.5, false);
      });
      this.lastOpenLane = seq[seq.length - 1];
      this.nextPatternDistance += 8;
    } else if (slot === 5) {
      // Salto esporádico con respiro posterior
      const airLane = pickLane();
      this.spawnEntity('low_barrier', 0, SPAWN_Z, true);
      this.spawnEntity('boost_air', airLane, SPAWN_Z, false);
      this.nextPatternDistance += 5;
    } else if (slot === 8) {
      // Doble cambio lateral consecutivo bien espaciado
      const pillarA = pickLane();
      const coinA = pickLane(pillarA);
      const pillarB = coinA;
      const coinB = pickLane(pillarB);
      this.spawnEntity('pillar', pillarA, SPAWN_Z, false);
      this.spawnEntity('boost_coin', coinA, SPAWN_Z, false);
      this.spawnEntity('pillar', pillarB, SPAWN_Z + 11, false);
      this.spawnEntity('boost_coin', coinB, SPAWN_Z + 11, false);
      this.lastOpenLane = coinB;
      this.nextPatternDistance += 9;
    } else {
      // Agachado esporádico con respiro posterior
      const lowLane = pickLane();
      this.spawnEntity('high_gate', 0, SPAWN_Z, true);
      this.spawnEntity('boost_low', lowLane, SPAWN_Z, false);
      this.nextPatternDistance += 5;
    }
  }

  private setFeedback(text: string, color: string): void {
    this.lastFeedback = { text, color, timer: 0.9 };
  }

  step(dtSec: number): boolean {
    const dt = Math.min(dtSec, 0.05);
    this.remainingTime = Math.max(0, this.remainingTime - dt);

    const wholeSec = Math.ceil(this.remainingTime);
    if (wholeSec <= 5 && wholeSec >= 1 && wholeSec !== this.lastTickSecond) {
      this.lastTickSecond = wholeSec;
      this.callbacks.onCountdownTick?.(wholeSec);
    }

    // En modo demo mantenemos un trote constante simulado
    if (this.trackingSource === 'demo') {
      if (this.demoJogActive) {
        this.cadenceSpm = 135;
        this.jogIntensity = 0.85;
      } else {
        this.cadenceSpm = 0;
        this.jogIntensity = 0;
      }
    }

    if (this.cadenceSpm > 0) {
      this.cadenceSum += this.cadenceSpm;
      this.cadenceSamples += 1;
    }

    // Timers de estado
    if (this.shieldTimer > 0) this.shieldTimer = Math.max(0, this.shieldTimer - dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.stumbleTimer > 0) this.stumbleTimer = Math.max(0, this.stumbleTimer - dt);
    if (this.missFlashTimer > 0) this.missFlashTimer = Math.max(0, this.missFlashTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.jumpLatchCooldown > 0) this.jumpLatchCooldown = Math.max(0, this.jumpLatchCooldown - dt);
    if (this.duckLatchTimer > 0) {
      this.duckLatchTimer = Math.max(0, this.duckLatchTimer - dt);
      if (this.duckLatchTimer === 0 && this.trackingSource === 'demo') {
        this.isDucking = false;
      }
    }
    if (this.duckGraceTimer > 0) {
      this.duckGraceTimer = Math.max(0, this.duckGraceTimer - dt);
      if (this.duckGraceTimer === 0 && this.duckLatchTimer <= 0 && this.trackingSource !== 'demo') {
        this.isDucking = false;
      }
    }
    if (this.lastFeedback) {
      this.lastFeedback.timer -= dt;
      if (this.lastFeedback.timer <= 0) this.lastFeedback = null;
    }

    // Salto parabólico
    if (this.jumpElapsed >= 0) {
      this.jumpElapsed += dt;
      const t = this.jumpElapsed / JUMP_DURATION_SEC;
      if (t >= 1) {
        this.jumpElapsed = -1;
        this.jumpHeight = 0;
      } else {
        this.jumpHeight = 4 * t * (1 - t);
      }
    }

    // Suavizado lateral del corredor
    const followFactor = 1 - Math.exp(-18 * dt);
    this.playerX += (this.targetPlayerX - this.playerX) * followFactor;

    // Velocidad de avance proporcional al trote (con frenazo si acaba de chocar)
    const cruiseFactor = 0.58 + this.jogIntensity * 0.72;
    const shieldBoost = this.shieldTimer > 0 ? 1.15 : 1.0;
    const stumbleFactor = this.stumbleTimer > 0 ? STUMBLE_SPEED_FACTOR : 1.0;
    const forwardSpeed = 13.2 * this.speedScale * cruiseFactor * shieldBoost * stumbleFactor;
    const dz = forwardSpeed * dt;

    this.worldScrollZ += dz;
    this.distanceMeters += dz * 0.65;
    this.jogPhase += dt * (4.5 + this.jogIntensity * 11.5);

    // Puntos pasivos por trotar activamente
    if (this.jogIntensity > 0.35) {
      this.score += Math.round(dz * 2.2 * this.jogIntensity);
    }

    // Generación rítmica por distancia recorrida
    if (this.remainingTime > 1.8) {
      this.nextPatternDistance -= dz;
      if (this.nextPatternDistance <= 0) {
        this.nextPatternDistance = 26.0;
        this.spawnNextPattern();
      }
    }

    const shieldMult = this.shieldTimer > 0 ? 2 : 1;

    for (const ent of this.entities) {
      ent.z -= dz;

      if (ent.resolved === 'pending' && ent.z <= 0.55 && ent.z >= -0.45) {
        const isBoost =
          ent.kind === 'boost_coin' || ent.kind === 'boost_air' || ent.kind === 'boost_low';
        const laneTolerance = isBoost ? 0.6 : 0.4;
        const sameLane = ent.spanAllLanes || Math.abs(this.playerX - ent.lane) <= laneTolerance;
        if (!sameLane) continue;

        if (ent.kind === 'boost_coin') {
          ent.resolved = 'collected';
          this.boostsCollected += 1;
          const pts = 120 * this.combo * shieldMult;
          this.score += pts;
          this.setFeedback(`¡BOOST +${pts}!`, COLORS.cyan);
          this.callbacks.onBoost?.(false);
        } else if (ent.kind === 'boost_air') {
          if (this.jumpHeight >= 0.22) {
            ent.resolved = 'collected';
            this.boostsCollected += 1;
            this.shieldTimer = SHIELD_DURATION_SEC;
            const pts = 250 * this.combo;
            this.score += pts;
            this.setFeedback(`¡TURBO ESCUDO +${pts}!`, COLORS.edgeGold);
            this.callbacks.onBoost?.(true);
          }
        } else if (ent.kind === 'boost_low') {
          if (this.isDucking) {
            ent.resolved = 'collected';
            this.boostsCollected += 1;
            const pts = 200 * this.combo * shieldMult;
            this.score += pts;
            this.setFeedback(`¡ESQUIVA PRO +${pts}!`, COLORS.armored);
            this.callbacks.onBoost?.(false);
          }
        } else {
          // Obstáculo: pillar, low_barrier o high_gate
          const avoided =
            (ent.kind === 'low_barrier' && this.jumpHeight >= 0.18) ||
            (ent.kind === 'high_gate' && this.isDucking);

          if (avoided) {
            ent.resolved = 'cleared';
            this.obstaclesDodged += 1;
            const pts = 80 * this.combo * shieldMult;
            this.score += pts;
            this.combo = Math.min(MAX_COMBO, this.combo + 1);
            this.maxCombo = Math.max(this.maxCombo, this.combo);
            this.callbacks.onDodge?.(this.combo);
          } else if (this.invulnTimer <= 0) {
            if (this.shieldTimer > 0) {
              ent.resolved = 'cleared';
              this.shieldTimer = 0;
              this.invulnTimer = 0.5;
              this.shakeTimer = 0.16;
              this.setFeedback('¡ESCUDO SALVÓ!', COLORS.edgeGold);
              this.callbacks.onHit?.(true);
            } else {
              ent.resolved = 'hit';
              this.score = Math.max(0, this.score - HIT_SCORE_PENALTY);
              this.stumbleTimer = STUMBLE_DURATION_SEC;
              this.combo = 1;
              this.invulnTimer = INVULN_DURATION_SEC;
              this.missFlashTimer = 0.35;
              this.shakeTimer = 0.22;
              this.setFeedback(`¡IMPACTO -${HIT_SCORE_PENALTY}!`, COLORS.danger);
              this.callbacks.onHit?.(false);
            }
          }
        }
      }

      // Si un obstáculo pasó limpiamente por detrás sin chocar (ej. por cambio de carril)
      if (ent.resolved === 'pending' && ent.z < -0.5) {
        const isObstacle =
          ent.kind === 'pillar' || ent.kind === 'low_barrier' || ent.kind === 'high_gate';
        if (isObstacle) {
          ent.resolved = 'cleared';
          this.obstaclesDodged += 1;
          const pts = 60 * this.combo * shieldMult;
          this.score += pts;
          this.combo = Math.min(MAX_COMBO, this.combo + 1);
          this.maxCombo = Math.max(this.maxCombo, this.combo);
          this.callbacks.onDodge?.(this.combo);
        }
      }
    }

    this.entities = this.entities.filter((e) => e.z > -6 && e.resolved !== 'collected');
    return this.remainingTime <= 0;
  }

  getSummary(isNewRecord: boolean): RunJumpSessionStats {
    const avgCadenceSpm =
      this.cadenceSamples > 0 ? Math.round(this.cadenceSum / this.cadenceSamples) : 0;
    return {
      score: this.score,
      durationSec: this.durationSec,
      stepsCount: this.stepsCount,
      avgCadenceSpm,
      distanceMeters: Math.round(this.distanceMeters),
      obstaclesDodged: this.obstaclesDodged,
      boostsCollected: this.boostsCollected,
      jumpsDone: this.jumpsDone,
      ducksDone: this.ducksDone,
      maxCombo: this.maxCombo,
      isNewRecord
    };
  }
}
