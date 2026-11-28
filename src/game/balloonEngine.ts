import type {
  BalloonSessionStats,
  BodyHitPoints,
  FloatingText,
  GameDurationSec,
  LaneConfig,
  Particle,
  TrackingSample
} from '../types';
import { COLORS, LOGICAL_WIDTH } from './constants';

export const BALLOON_LEFT = 42;
export const BALLOON_RIGHT = 1238;
export const BALLOON_TOP = 84;
export const BALLOON_FLOOR_Y = 668;

export type BalloonSurface = 'foot' | 'knee' | 'head';
export type BalloonKind = 'classic' | 'mini' | 'golden';

export interface BalloonCameraLayout {
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  span: number;
  left: number;
}

export interface BalloonNodeState {
  id: string;
  surface: BalloonSurface;
  side: 'left' | 'right' | 'center';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  active: boolean;
  lostTimer: number;
  flashTimer: number;
}

export interface BalloonPlayerState {
  playerId: 1 | 2;
  active: boolean;
  bodyX: number;
  nodes: BalloonNodeState[];
}

export interface BalloonEntity {
  id: number;
  kind: BalloonKind;
  color: string;
  highlight: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  wobblePhase: number;
  rotation: number;
  squashTimer: number;
  hitCooldown: number;
  lastTouchedBy: 1 | 2 | null;
  trail: Array<{ x: number; y: number; r: number }>;
}

export interface BalloonStar {
  id: number;
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  bobPhase: number;
}

export interface BalloonPassArc {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
}

export interface BalloonCallbacks {
  onTouch?: (combo: number, surface: BalloonSurface) => void;
  onPass?: (combo: number) => void;
  onStar?: () => void;
  onPop?: () => void;
  onNewBalloon?: (count: number) => void;
  onCountdownTick?: (sec: number) => void;
}

const BALLOON_PALETTE: Array<{ color: string; highlight: string }> = [
  { color: '#FF521B', highlight: '#FFAE8C' },
  { color: '#22D3EE', highlight: '#A5F3FC' },
  { color: '#A855F7', highlight: '#E9D5FF' },
  { color: '#69DE6E', highlight: '#DCFCE7' },
  { color: '#EC4899', highlight: '#FBCFE8' }
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function computeBalloonCameraLayout(
  lane: LaneConfig,
  videoAspect = 16 / 9
): BalloonCameraLayout {
  const safeAspect = clamp(videoAspect || 16 / 9, 0.5, 2.5);
  const span = clamp(lane.laneWidth * 1.45, 0.9, 1.0);
  const left = clamp(lane.laneCenter - span * 0.5, 0, 1 - span);
  const playW = BALLOON_RIGHT - BALLOON_LEFT;
  const playH = BALLOON_FLOOR_Y - BALLOON_TOP;
  const drawW = playW / span;
  const drawH = Math.min(drawW / safeAspect, playH * 1.12);
  const drawX = BALLOON_LEFT - left * drawW;
  const drawY = BALLOON_FLOOR_Y + 12 - drawH;
  return { drawX, drawY, drawW, drawH, span, left };
}

export function mapBalloonCameraPoint(
  rawMirroredX: number,
  rawY: number,
  lane: LaneConfig,
  videoAspect = 16 / 9
): { x: number; y: number } {
  const layout = computeBalloonCameraLayout(lane, videoAspect);
  return {
    x: layout.drawX + clamp(rawMirroredX, 0, 1) * layout.drawW,
    y: layout.drawY + clamp(rawY, 0, 1) * layout.drawH
  };
}

function createNode(
  id: string,
  surface: BalloonSurface,
  side: 'left' | 'right' | 'center',
  x: number,
  y: number
): BalloonNodeState {
  const radius = surface === 'foot' ? 38 : surface === 'knee' ? 32 : 30;
  return {
    id,
    surface,
    side,
    x,
    y,
    vx: 0,
    vy: 0,
    radius,
    active: false,
    lostTimer: 1,
    flashTimer: 0
  };
}

function createPlayer(playerId: 1 | 2): BalloonPlayerState {
  const cx = playerId === 1 ? LOGICAL_WIDTH * 0.5 : LOGICAL_WIDTH * 0.65;
  return {
    playerId,
    active: false,
    bodyX: cx,
    nodes: [
      createNode(`p${playerId}-lf`, 'foot', 'left', cx - 44, BALLOON_FLOOR_Y - 26),
      createNode(`p${playerId}-rf`, 'foot', 'right', cx + 44, BALLOON_FLOOR_Y - 26),
      createNode(`p${playerId}-lk`, 'knee', 'left', cx - 40, BALLOON_FLOOR_Y - 115),
      createNode(`p${playerId}-rk`, 'knee', 'right', cx + 40, BALLOON_FLOOR_Y - 115),
      createNode(`p${playerId}-hd`, 'head', 'center', cx, BALLOON_FLOOR_Y - 280)
    ]
  };
}

export class BalloonEngine {
  private readonly callbacks: BalloonCallbacks;

  durationSec: GameDurationSec = 60;
  remainingTime = 60;
  speedScale = 1.0;

  score = 0;
  totalTouches = 0;
  footTouches = 0;
  coopPasses = 0;
  starsCollected = 0;
  drops = 0;
  combo = 0;
  maxCombo = 0;
  airTimeCurrentSec = 0;
  bestAirTimeSec = 0;
  maxBalloons = 1;

  players: [BalloonPlayerState, BalloonPlayerState] = [createPlayer(1), createPlayer(2)];
  balloons: BalloonEntity[] = [];
  star: BalloonStar | null = null;
  passArcs: BalloonPassArc[] = [];
  particles: Particle[] = [];
  floatingTexts: FloatingText[] = [];

  windForce = 0;
  windTimer = 0;
  windCooldown = 11.0;
  feetWarningSec = 0;
  shakeTimer = 0;
  popFlashTimer = 0;

  private nextBalloonId = 1;
  private nextStarId = 1;
  private respawnCooldown = 0;
  private starCooldown = 5.0;
  private lastCountdownBeep = -1;

  constructor(callbacks: BalloonCallbacks = {}) {
    this.callbacks = callbacks;
  }

  startNewGame(durationSec: GameDurationSec, speedScale = 1.0): void {
    this.durationSec = durationSec;
    this.remainingTime = durationSec;
    this.setSpeedScale(speedScale);

    this.score = 0;
    this.totalTouches = 0;
    this.footTouches = 0;
    this.coopPasses = 0;
    this.starsCollected = 0;
    this.drops = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.airTimeCurrentSec = 0;
    this.bestAirTimeSec = 0;
    this.maxBalloons = 1;

    this.players = [createPlayer(1), createPlayer(2)];
    this.balloons = [];
    this.star = null;
    this.passArcs = [];
    this.particles = [];
    this.floatingTexts = [];

    this.windForce = 0;
    this.windTimer = 0;
    this.windCooldown = 11.0;
    this.feetWarningSec = 0;
    this.shakeTimer = 0;
    this.popFlashTimer = 0;
    this.nextBalloonId = 1;
    this.nextStarId = 1;
    this.respawnCooldown = 0;
    this.starCooldown = 4.5;
    this.lastCountdownBeep = -1;

    this.spawnBalloon('classic', LOGICAL_WIDTH * 0.5);
  }

  setSpeedScale(scale: number): void {
    this.speedScale = clamp(scale, 0.6, 1.5);
  }

  private spawnBalloon(kind: BalloonKind = 'classic', xHint?: number): void {
    const id = this.nextBalloonId++;
    const pal =
      kind === 'golden'
        ? { color: '#EBB83D', highlight: '#FEF9C3' }
        : BALLOON_PALETTE[(id - 1) % BALLOON_PALETTE.length];
    const radius = kind === 'mini' ? 32 : kind === 'golden' ? 42 : 44;
    const x = clamp(
      xHint ?? 320 + Math.random() * (LOGICAL_WIDTH - 640),
      BALLOON_LEFT + radius + 40,
      BALLOON_RIGHT - radius - 40
    );
    const vx = (Math.random() - 0.5) * 110;
    this.balloons.push({
      id,
      kind,
      color: pal.color,
      highlight: pal.highlight,
      x,
      y: BALLOON_TOP + radius + 24,
      vx,
      vy: 30,
      radius,
      wobblePhase: Math.random() * Math.PI * 2,
      rotation: 0,
      squashTimer: 0,
      hitCooldown: 0,
      lastTouchedBy: null,
      trail: []
    });
    this.maxBalloons = Math.max(this.maxBalloons, this.balloons.length);
  }

  updateFromSamples(
    primarySample: TrackingSample,
    lane: LaneConfig,
    dtSec: number,
    videoAspect = 16 / 9,
    secondTvSample?: TrackingSample | null
  ): void {
    const p1Body: BodyHitPoints = {
      bodyX: primarySample.rawMirroredX,
      head: primarySample.overlayPoints.head,
      leftKnee: primarySample.overlayPoints.leftKnee,
      rightKnee: primarySample.overlayPoints.rightKnee,
      leftFoot: primarySample.overlayPoints.leftFoot,
      rightFoot: primarySample.overlayPoints.rightFoot
    };
    this.applyBodyToPlayer(this.players[0], p1Body, lane, dtSec, videoAspect);

    const p2Body: BodyHitPoints | null =
      primarySample.extraPlayers?.[0] ??
      (secondTvSample && secondTvSample.source !== 'lost'
        ? {
            bodyX: secondTvSample.rawMirroredX,
            head: secondTvSample.overlayPoints.head,
            leftKnee: secondTvSample.overlayPoints.leftKnee,
            rightKnee: secondTvSample.overlayPoints.rightKnee,
            leftFoot: secondTvSample.overlayPoints.leftFoot,
            rightFoot: secondTvSample.overlayPoints.rightFoot
          }
        : null);

    if (p2Body) {
      this.applyBodyToPlayer(this.players[1], p2Body, lane, dtSec, videoAspect);
    } else {
      this.players[1].active = false;
      for (const n of this.players[1].nodes) {
        n.lostTimer += dtSec;
        if (n.lostTimer > 0.45) n.active = false;
      }
    }

    const p1HasFeet = Boolean(p1Body.leftFoot || p1Body.rightFoot);
    const p1HasUpper = Boolean(p1Body.head || p1Body.leftKnee || p1Body.rightKnee);
    if (p1HasFeet) {
      this.feetWarningSec = 0;
    } else if (p1HasUpper) {
      this.feetWarningSec += dtSec;
    } else {
      this.feetWarningSec = Math.max(0, this.feetWarningSec - dtSec * 0.5);
    }
  }

  private applyBodyToPlayer(
    player: BalloonPlayerState,
    body: BodyHitPoints,
    lane: LaneConfig,
    dtSec: number,
    videoAspect: number
  ): void {
    const dt = Math.max(0.008, dtSec);
    const mappedBody = mapBalloonCameraPoint(body.bodyX, 0.55, lane, videoAspect);
    player.bodyX = clamp(mappedBody.x, BALLOON_LEFT + 30, BALLOON_RIGHT - 30);

    const points: Array<{ node: BalloonNodeState; pt: { x: number; y: number } | null }> = [
      { node: player.nodes[0], pt: body.leftFoot },
      { node: player.nodes[1], pt: body.rightFoot },
      { node: player.nodes[2], pt: body.leftKnee },
      { node: player.nodes[3], pt: body.rightKnee },
      { node: player.nodes[4], pt: body.head }
    ];

    let anyActive = false;
    const alpha = 1 - Math.exp(-22 * dt);

    for (const { node, pt } of points) {
      if (pt) {
        const mapped = mapBalloonCameraPoint(pt.x, pt.y, lane, videoAspect);
        const tx = clamp(mapped.x, BALLOON_LEFT + 14, BALLOON_RIGHT - 14);
        const ty = clamp(mapped.y, BALLOON_TOP + 20, BALLOON_FLOOR_Y - 8);
        if (!node.active) {
          node.x = tx;
          node.y = ty;
          node.vx = 0;
          node.vy = 0;
        } else {
          const nextX = node.x + (tx - node.x) * alpha;
          const nextY = node.y + (ty - node.y) * alpha;
          node.vx = clamp((nextX - node.x) / dt, -950, 950);
          node.vy = clamp((nextY - node.y) / dt, -950, 950);
          node.x = nextX;
          node.y = nextY;
        }
        node.active = true;
        node.lostTimer = 0;
        anyActive = true;
      } else {
        node.lostTimer += dt;
        node.vx *= 0.8;
        node.vy *= 0.8;
        if (node.lostTimer > 0.3) {
          node.active = false;
        }
      }
    }

    player.active = anyActive;
  }

  updateFromDemoPointer(
    normX: number,
    normY: number,
    dtSec: number,
    kickBoost = false
  ): void {
    const dt = Math.max(0.008, dtSec);
    const tx = clamp(
      BALLOON_LEFT + clamp(normX, 0, 1) * (BALLOON_RIGHT - BALLOON_LEFT),
      BALLOON_LEFT + 20,
      BALLOON_RIGHT - 20
    );
    const ty = clamp(
      BALLOON_TOP + 30 + clamp(normY, 0, 1) * (BALLOON_FLOOR_Y - BALLOON_TOP - 36),
      BALLOON_TOP + 30,
      BALLOON_FLOOR_Y - 12
    );

    const p1 = this.players[0];
    p1.active = true;
    p1.bodyX = tx;
    const foot = p1.nodes[1];
    const alpha = 1 - Math.exp(-26 * dt);
    const nextX = foot.active ? foot.x + (tx - foot.x) * alpha : tx;
    const nextY = foot.active ? foot.y + (ty - foot.y) * alpha : ty;
    foot.vx = clamp((nextX - foot.x) / dt, -950, 950);
    foot.vy = kickBoost ? -580 : clamp((nextY - foot.y) / dt, -950, 950);
    foot.x = nextX;
    foot.y = nextY;
    foot.active = true;
    foot.lostTimer = 0;

    // Mantener otros nodos de J1 inactivos en modo demo ratón para claridad
    p1.nodes[0].active = false;
    p1.nodes[2].active = false;
    p1.nodes[3].active = false;
    p1.nodes[4].active = false;
    this.players[1].active = false;
  }

  step(dtSec: number): boolean {
    const dt = Math.max(0, Math.min(dtSec, 0.05));
    this.remainingTime = Math.max(0, this.remainingTime - dt);

    const ceilSec = Math.ceil(this.remainingTime);
    if (ceilSec > 0 && ceilSec <= 5 && ceilSec !== this.lastCountdownBeep) {
      this.lastCountdownBeep = ceilSec;
      this.callbacks.onCountdownTick?.(ceilSec);
    }

    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.popFlashTimer > 0) this.popFlashTimer = Math.max(0, this.popFlashTimer - dt);

    for (const p of this.players) {
      for (const n of p.nodes) {
        if (n.flashTimer > 0) n.flashTimer = Math.max(0, n.flashTimer - dt);
      }
    }

    this.updateWind(dt);
    this.updateStar(dt);
    this.updatePassArcs(dt);
    this.updateParticles(dt);
    this.updateFloatingTexts(dt);

    if (this.balloons.length > 0) {
      this.airTimeCurrentSec += dt;
      this.bestAirTimeSec = Math.max(this.bestAirTimeSec, this.airTimeCurrentSec);
    } else if (this.remainingTime > 0.4) {
      this.respawnCooldown -= dt;
      if (this.respawnCooldown <= 0) {
        this.spawnBalloon('classic');
      }
    }

    // Escalado progresivo a 2 y 3 globos según racha y tiempo en el aire
    const desiredCount =
      this.totalTouches >= 16 || this.airTimeCurrentSec >= 28
        ? 3
        : this.totalTouches >= 6 || this.airTimeCurrentSec >= 12
          ? 2
          : 1;
    if (this.balloons.length > 0 && this.balloons.length < desiredCount && this.remainingTime > 3) {
      const nextKind: BalloonKind =
        desiredCount === 3 ? (Math.random() < 0.45 ? 'golden' : 'mini') : 'classic';
      this.spawnBalloon(nextKind);
      this.callbacks.onNewBalloon?.(this.balloons.length);
      this.spawnFloatingText(
        LOGICAL_WIDTH * 0.5,
        BALLOON_TOP + 66,
        nextKind === 'golden' ? '¡GLOBO DORADO EXTRA!' : `¡${this.balloons.length} GLOBOS EN JUEGO!`,
        COLORS.cyan
      );
    }

    this.stepBalloons(dt);
    this.resolveBalloonCollisions(dt);

    return this.remainingTime <= 0;
  }

  private updateWind(dt: number): void {
    if (this.windTimer > 0) {
      this.windTimer = Math.max(0, this.windTimer - dt);
      if (this.windTimer <= 0) {
        this.windForce = 0;
        this.windCooldown = 11 + Math.random() * 5;
      }
      return;
    }
    this.windCooldown -= dt;
    if (this.windCooldown <= 0 && this.balloons.length > 0) {
      const dir = Math.random() < 0.5 ? -1 : 1;
      this.windForce = dir * (105 + Math.random() * 45) * this.speedScale;
      this.windTimer = 3.4;
      this.spawnFloatingText(
        LOGICAL_WIDTH * 0.5,
        BALLOON_TOP + 98,
        dir > 0 ? 'BRISA LATERAL ▶' : '◀ BRISA LATERAL',
        COLORS.cyan
      );
    }
  }

  private updateStar(dt: number): void {
    if (this.star) {
      this.star.life -= dt;
      this.star.bobPhase += dt * 3.5;
      if (this.star.life <= 0) {
        this.star = null;
        this.starCooldown = 6 + Math.random() * 4;
      }
      return;
    }
    this.starCooldown -= dt;
    if (this.starCooldown <= 0 && this.balloons.length > 0 && this.remainingTime > 4) {
      this.star = {
        id: this.nextStarId++,
        x: 240 + Math.random() * (LOGICAL_WIDTH - 480),
        y: BALLOON_TOP + 90 + Math.random() * 190,
        radius: 26,
        life: 8.5,
        maxLife: 8.5,
        bobPhase: 0
      };
    }
  }

  private stepBalloons(dt: number): void {
    const gravityBase = 295 * this.speedScale;
    const maxFallSpeed = 315 * this.speedScale;

    for (let i = this.balloons.length - 1; i >= 0; i--) {
      const b = this.balloons[i];
      if (b.hitCooldown > 0) b.hitCooldown = Math.max(0, b.hitCooldown - dt);
      if (b.squashTimer > 0) b.squashTimer = Math.max(0, b.squashTimer - dt);

      b.wobblePhase += dt * 3.1;
      const airDrag = 0.992;
      const g = b.kind === 'mini' ? gravityBase * 1.15 : b.kind === 'golden' ? gravityBase * 1.08 : gravityBase;

      b.vx = b.vx * airDrag + (this.windForce + Math.sin(b.wobblePhase) * 28) * dt;
      b.vy = Math.min(maxFallSpeed, b.vy + g * dt);

      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rotation = clamp(b.vx / 480, -0.35, 0.35);

      // Rebotes laterales y techo
      if (b.x - b.radius < BALLOON_LEFT) {
        b.x = BALLOON_LEFT + b.radius;
        b.vx = Math.abs(b.vx) * 0.84 + 35;
      } else if (b.x + b.radius > BALLOON_RIGHT) {
        b.x = BALLOON_RIGHT - b.radius;
        b.vx = -Math.abs(b.vx) * 0.84 - 35;
      }
      if (b.y - b.radius < BALLOON_TOP) {
        b.y = BALLOON_TOP + b.radius;
        b.vy = Math.abs(b.vy) * 0.68 + 40;
      }

      b.trail.push({ x: b.x, y: b.y, r: b.radius });
      if (b.trail.length > 7) b.trail.shift();

      // Recogida de estrella flotante
      if (this.star && Math.hypot(b.x - this.star.x, b.y - this.star.y) <= b.radius + this.star.radius) {
        this.collectStar(b);
      }

      // Colisión contra nodos activos de J1 y J2
      if (b.hitCooldown <= 0) {
        const contact = this.findNodeContact(b);
        if (contact) {
          this.applyNodeTouch(b, contact.playerId, contact.node);
        }
      }

      // Suelo -> explota el globo sin Game Over
      if (b.y + b.radius >= BALLOON_FLOOR_Y) {
        this.popBalloonAtFloor(i);
      }
    }
  }

  private resolveBalloonCollisions(dt: number): void {
    void dt;
    for (let i = 0; i < this.balloons.length; i++) {
      for (let j = i + 1; j < this.balloons.length; j++) {
        const a = this.balloons[i];
        const b = this.balloons[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = a.radius + b.radius;
        if (dist > 0.01 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) * 0.5;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const sepVel = rvx * nx + rvy * ny;
          if (sepVel < 0) {
            const imp = -sepVel * 0.85;
            a.vx -= nx * imp;
            a.vy -= ny * imp;
            b.vx += nx * imp;
            b.vy += ny * imp;
          }
        }
      }
    }
  }

  private findNodeContact(
    b: BalloonEntity
  ): { playerId: 1 | 2; node: BalloonNodeState } | null {
    // Priorizar pies si hay varios nodos tocando a la vez
    let best: { playerId: 1 | 2; node: BalloonNodeState; prio: number } | null = null;
    for (const player of this.players) {
      if (!player.active) continue;
      for (const node of player.nodes) {
        if (!node.active) continue;
        const reach = b.radius + node.radius;
        if (Math.hypot(b.x - node.x, b.y - node.y) <= reach) {
          const prio = node.surface === 'foot' ? 3 : node.surface === 'knee' ? 2 : 1;
          if (!best || prio > best.prio) {
            best = { playerId: player.playerId, node, prio };
          }
        }
      }
    }
    return best ? { playerId: best.playerId, node: best.node } : null;
  }

  private applyNodeTouch(
    b: BalloonEntity,
    playerId: 1 | 2,
    node: BalloonNodeState
  ): void {
    const prevPlayer = b.lastTouchedBy;
    const isCoopPass = prevPlayer !== null && prevPlayer !== playerId;
    b.lastTouchedBy = playerId;
    b.hitCooldown = 0.24;
    b.squashTimer = 0.2;
    node.flashTimer = 0.26;

    // Impulso suave de globo hacia arriba + ángulo según contacto
    const dx = b.x - node.x;
    const lift = node.surface === 'foot' ? -560 : node.surface === 'knee' ? -510 : -475;
    const kickBoostY = clamp(node.vy * 0.22, -130, 0);
    b.vy = clamp(lift * Math.sqrt(this.speedScale) + kickBoostY, -680, -340);

    const horizontalKick = (dx / Math.max(16, node.radius)) * 220 + node.vx * 0.34;
    b.vx = clamp(horizontalKick, -380, 380);
    // Empujar globo por encima de la línea de contacto para evitar doble golpe inmediato
    b.y = Math.min(b.y, node.y - (node.radius + b.radius) * 0.55);

    this.totalTouches += 1;
    if (node.surface === 'foot') {
      this.footTouches += 1;
    }
    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);

    const surfaceBonus =
      node.surface === 'foot' ? 2.0 : node.surface === 'knee' ? 1.5 : 1.25;
    const kindBonus = b.kind === 'golden' ? 2.0 : b.kind === 'mini' ? 1.35 : 1.0;
    const comboMult = 1 + Math.min(this.combo, 10) * 0.12;
    const passMult = isCoopPass ? 2.0 : 1.0;
    const points = Math.round(50 * surfaceBonus * kindBonus * comboMult * passMult);
    this.score += points;

    if (isCoopPass) {
      this.coopPasses += 1;
      const other = this.players[prevPlayer === 1 ? 0 : 1];
      this.passArcs.push({
        x1: other.bodyX,
        y1: BALLOON_FLOOR_Y - 120,
        x2: b.x,
        y2: b.y,
        life: 0.45,
        maxLife: 0.45
      });
      this.spawnFloatingText(
        b.x,
        clamp(b.y - 36, BALLOON_TOP + 34, BALLOON_FLOOR_Y - 50),
        `¡PASE J${prevPlayer}→J${playerId}! +${points}`,
        COLORS.cyan
      );
      this.callbacks.onPass?.(this.combo);
    } else {
      const surfaceLabel =
        node.surface === 'foot'
          ? '¡PIE!'
          : node.surface === 'knee'
            ? '¡RODILLA!'
            : '¡CABEZA!';
      const color = playerId === 1 ? COLORS.fireball : COLORS.cyan;
      this.spawnFloatingText(
        b.x,
        clamp(b.y - 34, BALLOON_TOP + 34, BALLOON_FLOOR_Y - 50),
        `${surfaceLabel} +${points}`,
        color
      );
      this.callbacks.onTouch?.(this.combo, node.surface);
    }

    this.spawnBurst(b.x, b.y, b.color, isCoopPass ? 16 : 10);
  }

  private collectStar(b: BalloonEntity): void {
    if (!this.star) return;
    const sx = this.star.x;
    const sy = this.star.y;
    this.star = null;
    this.starCooldown = 6 + Math.random() * 4;
    this.starsCollected += 1;
    const pts = 200;
    this.score += pts;
    this.spawnBurst(sx, sy, COLORS.edgeGold, 18);
    this.spawnFloatingText(sx, sy - 20, `¡ESTRELLA! +${pts}`, COLORS.edgeGold);
    this.callbacks.onStar?.();
    void b;
  }

  private popBalloonAtFloor(index: number): void {
    const b = this.balloons[index];
    this.balloons.splice(index, 1);
    this.drops += 1;
    this.combo = 0;
    this.airTimeCurrentSec = 0;
    this.popFlashTimer = 0.28;
    this.shakeTimer = 0.15;

    this.spawnBurst(b.x, BALLOON_FLOOR_Y - 12, b.color, 20);
    this.spawnFloatingText(b.x, BALLOON_FLOOR_Y - 44, '¡PLOF! ¡OTRA VEZ!', COLORS.danger);
    this.callbacks.onPop?.();

    if (this.balloons.length === 0) {
      this.respawnCooldown = 0.85;
    }
  }

  private updatePassArcs(dt: number): void {
    for (let i = this.passArcs.length - 1; i >= 0; i--) {
      this.passArcs[i].life -= dt;
      if (this.passArcs[i].life <= 0) {
        this.passArcs.splice(i, 1);
      }
    }
  }

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = 140 + Math.random() * 260;
      const maxLife = 0.34 + Math.random() * 0.25;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 70,
        radius: 3 + Math.random() * 4.5,
        color,
        alpha: 1,
        life: maxLife,
        maxLife
      });
    }
  }

  private spawnFloatingText(x: number, y: number, text: string, color: string): void {
    this.floatingTexts.push({
      x: clamp(x, 190, LOGICAL_WIDTH - 190),
      y,
      text,
      color,
      life: 0.92,
      maxLife: 0.92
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
      p.vy += 460 * dt;
      p.alpha = clamp(p.life / p.maxLife, 0, 1);
    }
  }

  private updateFloatingTexts(dt: number): void {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      ft.y -= 50 * dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
      }
    }
  }

  getSummary(isNewRecord: boolean): BalloonSessionStats {
    return {
      score: this.score,
      durationSec: this.durationSec,
      totalTouches: this.totalTouches,
      footTouches: this.footTouches,
      coopPasses: this.coopPasses,
      starsCollected: this.starsCollected,
      drops: this.drops,
      bestAirTimeSec: Math.round(this.bestAirTimeSec),
      maxCombo: this.maxCombo,
      maxBalloons: this.maxBalloons,
      isNewRecord
    };
  }
}
