export type TrackingSource = 'hips' | 'shoulders' | 'demo' | 'lost';

export type TrackerStatus = 'idle' | 'loading' | 'ready' | 'error';

export type ControlMode = 'camera' | 'demo';

export const GAME_DURATIONS_SEC = [60, 90, 300, 600, 1800] as const;

export type GameDurationSec = (typeof GAME_DURATIONS_SEC)[number];

export type GameModeId = 'arkanoid' | 'runjump' | 'tetris' | 'pong' | 'keeper' | 'balloon';

export type KeeperGoalSize = 'small' | 'medium' | 'large';

export type PongRole = 'host' | 'guest' | 'solo_ai';

export type RunJumpAction = 'jump' | 'duck' | 'hit_left' | 'hit_right';

export type GamePhase =
  | 'menu'
  | 'pong_lobby'
  | 'tv_lobby'
  | 'tv_sensor'
  | 'calibrating'
  | 'countdown'
  | 'playing'
  | 'paused'
  | 'summary';

export interface PoseLandmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export interface LaneConfig {
  /** Ancho útil dentro de la cámara (0.35 a 0.85, por defecto 0.60) */
  laneWidth: number;
  /** Centro horizontal espejado del carril (por defecto 0.50) */
  laneCenter: number;
}

export interface BodyHitPoints {
  bodyX: number;
  head: { x: number; y: number } | null;
  leftKnee: { x: number; y: number } | null;
  rightKnee: { x: number; y: number } | null;
  leftFoot: { x: number; y: number } | null;
  rightFoot: { x: number; y: number } | null;
}

export interface TrackingSample {
  /** Posición normalizada en el carril útil [0, 1] ya filtrada */
  normX: number;
  /** Coordenada X bruta espejada antes de mapear al carril [0, 1] */
  rawMirroredX: number;
  /** Fuente activa de seguimiento */
  source: TrackingSource;
  /** True cuando en modo hombros el usuario está inclinando el tronco sin desplazarse */
  isLeaning: boolean;
  /** Confianza agregada de los landmarks activos (0..1) */
  confidence: number;
  /** Coordenada Y normalizada suavizada de caderas (preparado para futuro eje Y) */
  hipY: number | null;
  /** Caída vertical respecto a la postura calibrada (>0 = agachado, preparado para futuro eje Y) */
  hipDropDelta: number;
  /** Desplazamiento vertical activo (caderas o fallback hombros: <0 salto, >0 agachado) */
  verticalDelta: number;
  /** Ancho normalizado de hombros (0..1) */
  shoulderWidth: number;
  /** Centro horizontal espejado del tronco (0..1) */
  bodyCenterX: number;
  /** Altura normalizada suavizada de hombros */
  shoulderMidY: number | null;
  /** Cadencia de trote en pasos por minuto */
  jogCadenceSpm: number;
  /** Intensidad normalizada del trote (0..1) */
  jogIntensity: number;
  /** True en el fotograma en que se registra una pisada */
  stepTriggered: boolean;
  /** Puntos espejados para dibujar el indicador en la vista de calibración */
  overlayPoints: {
    head: { x: number; y: number } | null;
    leftHip: { x: number; y: number } | null;
    rightHip: { x: number; y: number } | null;
    leftShoulder: { x: number; y: number } | null;
    rightShoulder: { x: number; y: number } | null;
    leftWrist: { x: number; y: number } | null;
    rightWrist: { x: number; y: number } | null;
    leftKnee: { x: number; y: number } | null;
    rightKnee: { x: number; y: number } | null;
    leftFoot: { x: number; y: number } | null;
    rightFoot: { x: number; y: number } | null;
    activeMid: { x: number; y: number } | null;
  };
  /** Jugadores adicionales detectados en la misma cámara (modo cooperativo 2J) */
  extraPlayers?: BodyHitPoints[];
  timestampMs: number;
}

export interface GameSettings {
  laneWidth: number;
  laneCenter: number;
  ballSpeedScale: number;
  runJumpSpeedScale: number;
  tetrisSpeedScale: number;
  pongSpeedScale: number;
  keeperSpeedScale: number;
  keeperGoalSize: KeeperGoalSize;
  balloonSpeedScale: number;
  cameraOpacity: number;
  durationSec: GameDurationSec;
  gameMode: GameModeId;
  muted: boolean;
  controlMode: ControlMode;
  highScores: Record<string, number>;
}

export interface DailyActivity {
  date: string;
  sessionsCount: number;
  totalCrossings: number;
  totalActiveSec: number;
  streakDays: number;
  lastActiveDate: string | null;
}

export interface Brick {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  hp: number;
  maxHp: number;
  score: number;
  color: string;
  isEdgeBonus: boolean;
  isTarget?: boolean;
  hitFlash: number;
}

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  speed: number;
  trail: Array<{ x: number; y: number }>;
}

export interface Paddle {
  x: number;
  y: number;
  width: number;
  height: number;
  vx: number;
  targetNormX: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface SessionStats {
  score: number;
  durationSec: GameDurationSec;
  wave: number;
  bricksBroken: number;
  maxCombo: number;
  misses: number;
  laneCrossings: number;
  totalDistanceCovered: number;
  dashStrikes: number;
  squatsTriggered: number;
  isNewRecord: boolean;
}

export type RunJumpEntityKind =
  | 'pillar'
  | 'low_barrier'
  | 'high_gate'
  | 'boost_coin'
  | 'boost_air'
  | 'boost_low';

export interface RunJumpEntity {
  id: number;
  kind: RunJumpEntityKind;
  lane: -1 | 0 | 1;
  spanAllLanes?: boolean;
  /** Distancia 3D delante del jugador: 50 (lejano) -> 0 (jugador) -> -6 (atrás) */
  z: number;
  resolved: 'pending' | 'cleared' | 'hit' | 'collected';
}

export interface RunJumpSessionStats {
  score: number;
  durationSec: GameDurationSec;
  stepsCount: number;
  avgCadenceSpm: number;
  distanceMeters: number;
  obstaclesDodged: number;
  boostsCollected: number;
  jumpsDone: number;
  ducksDone: number;
  maxCombo: number;
  isNewRecord: boolean;
}

export type TetrominoKind = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';

export interface ActiveTetromino {
  kind: TetrominoKind;
  rotation: 0 | 1 | 2 | 3;
  x: number;
  y: number;
}

export interface TetrisSessionStats {
  score: number;
  durationSec: GameDurationSec;
  linesCleared: number;
  piecesPlaced: number;
  rotationsDone: number;
  fastDropsUsed: number;
  bestClear: number;
  maxCombo: number;
  level: number;
  isNewRecord: boolean;
}

export interface PongSessionStats {
  myScore: number;
  rivalScore: number;
  durationSec: GameDurationSec;
  maxRally: number;
  dashStrikes: number;
  powersUsed: number;
  outcome: 'win' | 'lose' | 'draw';
  rttMs: number;
  transportLabel: string;
  isNewRecord: boolean;
}

export interface KeeperSessionStats {
  score: number;
  durationSec: GameDurationSec;
  saves: number;
  goalsConceded: number;
  saveRatePct: number;
  topCornerSaves: number;
  maxCombo: number;
  wallModesTriggered: number;
  isNewRecord: boolean;
}

export interface BalloonSessionStats {
  score: number;
  durationSec: GameDurationSec;
  totalTouches: number;
  footTouches: number;
  coopPasses: number;
  starsCollected: number;
  drops: number;
  bestAirTimeSec: number;
  maxCombo: number;
  maxBalloons: number;
  isNewRecord: boolean;
}
