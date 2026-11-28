import type {
  ActiveTetromino,
  GameDurationSec,
  TetrisSessionStats,
  TetrominoKind,
  TrackingSample
} from '../types';

export const BOARD_COLS = 10;
export const BOARD_ROWS = 20;

const JUMP_ROTATE_THRESHOLD = -0.042;
const DUCK_DROP_THRESHOLD = 0.052;
const JUMP_ROTATE_COOLDOWN_SEC = 0.38;
const BASE_LOCK_DELAY_SEC = 0.58;
const MAX_LOCK_RESETS = 5;
const TETRIS_EDGE_MARGIN = 0.08;
const NORMAL_HYSTERESIS_COLS = 0.62;
const VERTICAL_GESTURE_HYSTERESIS = 1.05;
const ROTATE_HOLD_SEC = 0.28;
const ROTATE_HOLD_HYSTERESIS = 1.15;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

type Matrix = number[][];

const SHAPES: Record<TetrominoKind, [Matrix, Matrix, Matrix, Matrix]> = {
  I: [
    [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
      [0, 0, 0, 0]
    ],
    [
      [0, 0, 1, 0],
      [0, 0, 1, 0],
      [0, 0, 1, 0],
      [0, 0, 1, 0]
    ],
    [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0]
    ],
    [
      [0, 1, 0, 0],
      [0, 1, 0, 0],
      [0, 1, 0, 0],
      [0, 1, 0, 0]
    ]
  ],
  O: [
    [
      [1, 1],
      [1, 1]
    ],
    [
      [1, 1],
      [1, 1]
    ],
    [
      [1, 1],
      [1, 1]
    ],
    [
      [1, 1],
      [1, 1]
    ]
  ],
  T: [
    [
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 0]
    ],
    [
      [0, 1, 0],
      [0, 1, 1],
      [0, 1, 0]
    ],
    [
      [0, 0, 0],
      [1, 1, 1],
      [0, 1, 0]
    ],
    [
      [0, 1, 0],
      [1, 1, 0],
      [0, 1, 0]
    ]
  ],
  S: [
    [
      [0, 1, 1],
      [1, 1, 0],
      [0, 0, 0]
    ],
    [
      [0, 1, 0],
      [0, 1, 1],
      [0, 0, 1]
    ],
    [
      [0, 0, 0],
      [0, 1, 1],
      [1, 1, 0]
    ],
    [
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0]
    ]
  ],
  Z: [
    [
      [1, 1, 0],
      [0, 1, 1],
      [0, 0, 0]
    ],
    [
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0]
    ],
    [
      [0, 0, 0],
      [1, 1, 0],
      [0, 1, 1]
    ],
    [
      [0, 1, 0],
      [1, 1, 0],
      [1, 0, 0]
    ]
  ],
  J: [
    [
      [1, 0, 0],
      [1, 1, 1],
      [0, 0, 0]
    ],
    [
      [0, 1, 1],
      [0, 1, 0],
      [0, 1, 0]
    ],
    [
      [0, 0, 0],
      [1, 1, 1],
      [0, 0, 1]
    ],
    [
      [0, 1, 0],
      [0, 1, 0],
      [1, 1, 0]
    ]
  ],
  L: [
    [
      [0, 0, 1],
      [1, 1, 1],
      [0, 0, 0]
    ],
    [
      [0, 1, 0],
      [0, 1, 0],
      [0, 1, 1]
    ],
    [
      [0, 0, 0],
      [1, 1, 1],
      [1, 0, 0]
    ],
    [
      [1, 1, 0],
      [0, 1, 0],
      [0, 1, 0]
    ]
  ]
};

const LINE_BASE_POINTS: Record<number, number> = {
  1: 100,
  2: 300,
  3: 500,
  4: 800
};

export interface TetrisCallbacks {
  onRotate?: () => void;
  onLock?: () => void;
  onLineClear?: (lines: number, combo: number, rows: number[]) => void;
  onTopOutClear?: () => void;
  onCountdownTick?: () => void;
}

export function getPieceCells(kind: TetrominoKind, rotation: 0 | 1 | 2 | 3): Array<[number, number]> {
  const mat = SHAPES[kind][rotation];
  const cells: Array<[number, number]> = [];
  for (let r = 0; r < mat.length; r++) {
    for (let c = 0; c < mat[r].length; c++) {
      if (mat[r][c]) cells.push([c, r]);
    }
  }
  return cells;
}

export class TetrisEngine {
  private readonly callbacks: TetrisCallbacks;

  board: (TetrominoKind | null)[][] = [];
  active: ActiveTetromino = { kind: 'T', rotation: 0, x: 3, y: 0 };
  ghostY = 0;
  nextQueue: TetrominoKind[] = [];

  score = 0;
  linesCleared = 0;
  piecesPlaced = 0;
  rotationsDone = 0;
  fastDropsUsed = 0;
  bestClear = 0;
  combo = 0;
  maxCombo = 0;
  level = 1;

  durationSec: GameDurationSec = 60;
  remainingTime = 60;
  speedScale = 1.0;

  isFastDropping = false;
  jumpVisualTimer = 0;
  clearFlashRows: number[] = [];
  clearFlashTimer = 0;
  topOutFlashTimer = 0;
  lastFeedback: { text: string; color: string; timer: number } | null = null;
  playerNormX = 0.5;
  playerBoardCol = BOARD_COLS * 0.5;

  private bag: TetrominoKind[] = [];
  private gravityTimer = 0;
  private lockTimer = 0;
  private lockResets = 0;
  private jumpCooldown = 0;
  private rotateHoldTimer = 0;
  private wasJumping = false;
  private wasDucking = false;
  private lastSecondBeep = 4;

  constructor(callbacks: TetrisCallbacks = {}) {
    this.callbacks = callbacks;
    this.startNewGame(60, 1.0);
  }

  startNewGame(durationSec: GameDurationSec, speedScale = 1.0): void {
    this.durationSec = durationSec;
    this.remainingTime = durationSec;
    this.speedScale = Math.max(0.6, Math.min(1.5, speedScale));

    this.board = Array.from({ length: BOARD_ROWS }, () =>
      Array<TetrominoKind | null>(BOARD_COLS).fill(null)
    );
    this.bag = [];
    this.nextQueue = [];
    this.refillQueue();

    this.score = 0;
    this.linesCleared = 0;
    this.piecesPlaced = 0;
    this.rotationsDone = 0;
    this.fastDropsUsed = 0;
    this.bestClear = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.level = 1;

    this.isFastDropping = false;
    this.jumpVisualTimer = 0;
    this.clearFlashRows = [];
    this.clearFlashTimer = 0;
    this.topOutFlashTimer = 0;
    this.lastFeedback = null;
    this.playerNormX = 0.5;
    this.playerBoardCol = BOARD_COLS * 0.5;

    this.gravityTimer = 0;
    this.lockTimer = 0;
    this.lockResets = 0;
    this.jumpCooldown = 0;
    this.rotateHoldTimer = 0;
    this.wasJumping = false;
    this.wasDucking = false;
    this.lastSecondBeep = 4;

    this.spawnNextPiece();
  }

  setSpeedScale(scale: number): void {
    this.speedScale = Math.max(0.6, Math.min(1.5, scale));
  }

  private refillBag(): void {
    const all: TetrominoKind[] = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = all[i];
      all[i] = all[j];
      all[j] = tmp;
    }
    this.bag.push(...all);
  }

  private drawFromBag(): TetrominoKind {
    if (this.bag.length === 0) this.refillBag();
    return this.bag.shift()!;
  }

  private refillQueue(): void {
    while (this.nextQueue.length < 3) {
      this.nextQueue.push(this.drawFromBag());
    }
  }

  private spawnNextPiece(): void {
    this.refillQueue();
    const kind = this.nextQueue.shift()!;
    this.refillQueue();

    const startX = kind === 'O' ? 4 : 3;
    const candidate: ActiveTetromino = { kind, rotation: 0, x: startX, y: 0 };

    if (!this.fits(candidate)) {
      // Top-out seguro para sesión de 60-90s: despeja filas superiores y penaliza 200 pts
      let clearedAny = false;
      for (let r = 0; r < 6; r++) {
        if (this.board[r].some((c) => c !== null)) clearedAny = true;
        this.board[r].fill(null);
      }
      if (clearedAny) {
        this.score = Math.max(0, this.score - 200);
        this.combo = 0;
        this.topOutFlashTimer = 0.45;
        this.lastFeedback = { text: '¡DESPEJE! -200', color: '#ef4444', timer: 1.1 };
        this.callbacks.onTopOutClear?.();
      }
    }

    this.active = candidate;
    this.gravityTimer = 0;
    this.lockTimer = 0;
    this.lockResets = 0;
    this.updateGhostY();
  }

  private fits(piece: ActiveTetromino): boolean {
    const cells = getPieceCells(piece.kind, piece.rotation);
    for (const [cx, cy] of cells) {
      const bx = piece.x + cx;
      const by = piece.y + cy;
      if (bx < 0 || bx >= BOARD_COLS || by >= BOARD_ROWS) return false;
      if (by >= 0 && this.board[by][bx] !== null) return false;
    }
    return true;
  }

  private getPieceHorizontalMetrics(
    kind: TetrominoKind,
    rotation: 0 | 1 | 2 | 3
  ): { minX: number; maxX: number; centerOffset: number } {
    const cells = getPieceCells(kind, rotation);
    let minCol = 4;
    let maxCol = 0;
    for (const [cx] of cells) {
      if (cx < minCol) minCol = cx;
      if (cx > maxCol) maxCol = cx;
    }
    return {
      minX: -minCol,
      maxX: BOARD_COLS - 1 - maxCol,
      centerOffset: (minCol + maxCol + 1) * 0.5
    };
  }

  private updateGhostY(): void {
    let gy = this.active.y;
    while (this.fits({ ...this.active, y: gy + 1 })) {
      gy += 1;
    }
    this.ghostY = gy;
  }

  private onPieceShiftedOrRotated(): void {
    this.updateGhostY();
    if (this.lockTimer > 0 && this.lockResets < MAX_LOCK_RESETS) {
      this.lockTimer = 0;
      this.lockResets += 1;
    }
  }

  updateFromSample(sample: TrackingSample): void {
    if (sample.source === 'lost') return;

    // 1) Evaluar gestos verticales antes del movimiento lateral para estabilizar en el mismo frame
    const jumpingNow = sample.verticalDelta <= JUMP_ROTATE_THRESHOLD;
    if (jumpingNow && !this.wasJumping && this.jumpCooldown <= 0) {
      if (this.tryRotateClockwise(true)) {
        this.rotateHoldTimer = ROTATE_HOLD_SEC;
      }
    }
    this.wasJumping = jumpingNow;

    const duckingNow = sample.verticalDelta >= DUCK_DROP_THRESHOLD;
    if (duckingNow && !this.wasDucking) {
      this.fastDropsUsed += 1;
    }
    this.wasDucking = duckingNow;
    this.isFastDropping = duckingNow;

    // 2) Mapeo lateral independiente del ancho de pieza (con margen cómodo en bordes)
    const clampedNorm = clamp(sample.normX, 0, 1);
    const effNorm = clamp(
      (clampedNorm - TETRIS_EDGE_MARGIN) / (1 - TETRIS_EDGE_MARGIN * 2),
      0,
      1
    );
    this.playerNormX = effNorm;
    this.playerBoardCol = 0.5 + effNorm * (BOARD_COLS - 1);

    const { minX, maxX, centerOffset } = this.getPieceHorizontalMetrics(
      this.active.kind,
      this.active.rotation
    );
    const continuousX = clamp(this.playerBoardCol - centerOffset, minX, maxX);
    const hysteresis =
      this.rotateHoldTimer > 0
        ? ROTATE_HOLD_HYSTERESIS
        : this.isFastDropping || Math.abs(sample.verticalDelta) >= 0.032
          ? VERTICAL_GESTURE_HYSTERESIS
          : NORMAL_HYSTERESIS_COLS;

    if (Math.abs(continuousX - this.active.x) >= hysteresis) {
      const targetX = clamp(Math.round(continuousX), minX, maxX);
      const dir = targetX > this.active.x ? 1 : -1;
      while (this.active.x !== targetX) {
        const next: ActiveTetromino = { ...this.active, x: this.active.x + dir };
        if (!this.fits(next)) break;
        this.active = next;
        this.onPieceShiftedOrRotated();
      }
    }
  }

  moveDemoHorizontal(delta: -1 | 1): boolean {
    const next: ActiveTetromino = { ...this.active, x: this.active.x + delta };
    if (!this.fits(next)) return false;
    this.active = next;
    this.onPieceShiftedOrRotated();
    const { centerOffset } = this.getPieceHorizontalMetrics(
      this.active.kind,
      this.active.rotation
    );
    this.playerBoardCol = clamp(this.active.x + centerOffset, 0.5, BOARD_COLS - 0.5);
    this.playerNormX = clamp((this.playerBoardCol - 0.5) / (BOARD_COLS - 1), 0, 1);
    return true;
  }

  triggerDemoRotate(): boolean {
    return this.tryRotateClockwise(true);
  }

  setDemoFastDrop(active: boolean): void {
    if (active && !this.isFastDropping) {
      this.fastDropsUsed += 1;
    }
    this.isFastDropping = active;
  }

  tryRotateClockwise(withFeedback = false): boolean {
    if (this.active.kind === 'O') {
      if (withFeedback) {
        this.rotationsDone += 1;
        this.jumpCooldown = JUMP_ROTATE_COOLDOWN_SEC;
        this.jumpVisualTimer = 0.25;
        this.callbacks.onRotate?.();
      }
      return true;
    }

    const nextRot = ((this.active.rotation + 1) % 4) as 0 | 1 | 2 | 3;
    const kicks: Array<[number, number]> = [
      [0, 0],
      [-1, 0],
      [1, 0],
      [-2, 0],
      [2, 0],
      [0, -1],
      [-1, -1],
      [1, -1]
    ];

    for (const [kx, ky] of kicks) {
      const candidate: ActiveTetromino = {
        ...this.active,
        rotation: nextRot,
        x: this.active.x + kx,
        y: this.active.y + ky
      };
      if (this.fits(candidate)) {
        this.active = candidate;
        this.rotationsDone += 1;
        this.jumpCooldown = JUMP_ROTATE_COOLDOWN_SEC;
        this.jumpVisualTimer = 0.25;
        this.onPieceShiftedOrRotated();
        if (withFeedback) {
          this.lastFeedback = { text: '¡GIRO!', color: '#38bdf8', timer: 0.45 };
        }
        this.callbacks.onRotate?.();
        return true;
      }
    }
    return false;
  }

  private lockActivePiece(): void {
    const cells = getPieceCells(this.active.kind, this.active.rotation);
    for (const [cx, cy] of cells) {
      const bx = this.active.x + cx;
      const by = this.active.y + cy;
      if (by >= 0 && by < BOARD_ROWS && bx >= 0 && bx < BOARD_COLS) {
        this.board[by][bx] = this.active.kind;
      }
    }

    this.piecesPlaced += 1;
    this.callbacks.onLock?.();

    // Comprobar filas completas
    const fullRows: number[] = [];
    for (let r = 0; r < BOARD_ROWS; r++) {
      if (this.board[r].every((cell) => cell !== null)) {
        fullRows.push(r);
      }
    }

    if (fullRows.length > 0) {
      this.clearFlashRows = [...fullRows];
      this.clearFlashTimer = 0.28;

      // Eliminar filas completas de abajo hacia arriba
      const nextBoard = this.board.filter((_, idx) => !fullRows.includes(idx));
      while (nextBoard.length < BOARD_ROWS) {
        nextBoard.unshift(Array<TetrominoKind | null>(BOARD_COLS).fill(null));
      }
      this.board = nextBoard;

      this.linesCleared += fullRows.length;
      if (fullRows.length > this.bestClear) this.bestClear = fullRows.length;
      this.combo += 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.level = 1 + Math.floor(this.linesCleared / 4);

      const base = LINE_BASE_POINTS[fullRows.length] ?? fullRows.length * 200;
      const comboMult = 1 + (this.combo - 1) * 0.25;
      const gained = Math.round(base * comboMult);
      this.score += gained;

      const label =
        fullRows.length >= 4
          ? `¡TETRIS! +${gained}`
          : fullRows.length === 3
            ? `¡TRIPLE! +${gained}`
            : fullRows.length === 2
              ? `¡DOBLE! +${gained}`
              : `¡LÍNEA! +${gained}`;
      const color = fullRows.length >= 4 ? '#f59e0b' : fullRows.length >= 2 ? '#a855f7' : '#22d3ee';
      this.lastFeedback = { text: label, color, timer: 1.0 };

      this.callbacks.onLineClear?.(fullRows.length, this.combo, fullRows);
    } else {
      this.combo = 0;
    }

    this.spawnNextPiece();
  }

  step(dtSec: number): boolean {
    const dt = Math.min(dtSec, 0.05);
    this.remainingTime = Math.max(0, this.remainingTime - dt);

    if (this.jumpCooldown > 0) this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    if (this.rotateHoldTimer > 0) this.rotateHoldTimer = Math.max(0, this.rotateHoldTimer - dt);
    if (this.jumpVisualTimer > 0) this.jumpVisualTimer = Math.max(0, this.jumpVisualTimer - dt);
    if (this.clearFlashTimer > 0) {
      this.clearFlashTimer = Math.max(0, this.clearFlashTimer - dt);
      if (this.clearFlashTimer <= 0) this.clearFlashRows = [];
    }
    if (this.topOutFlashTimer > 0) this.topOutFlashTimer = Math.max(0, this.topOutFlashTimer - dt);
    if (this.lastFeedback) {
      this.lastFeedback.timer -= dt;
      if (this.lastFeedback.timer <= 0) this.lastFeedback = null;
    }

    if (this.remainingTime > 0 && this.remainingTime <= 3) {
      const sec = Math.ceil(this.remainingTime);
      if (sec !== this.lastSecondBeep) {
        this.lastSecondBeep = sec;
        this.callbacks.onCountdownTick?.();
      }
    }

    const levelMult = 1 + (this.level - 1) * 0.14;
    const baseInterval = Math.max(0.14, 0.96 / (this.speedScale * levelMult));
    const stepInterval = this.isFastDropping ? Math.max(0.042, baseInterval / 8.5) : baseInterval;

    const canFall = this.fits({ ...this.active, y: this.active.y + 1 });

    if (canFall) {
      this.lockTimer = 0;
      this.gravityTimer += dt;
      while (this.gravityTimer >= stepInterval) {
        this.gravityTimer -= stepInterval;
        const down: ActiveTetromino = { ...this.active, y: this.active.y + 1 };
        if (this.fits(down)) {
          this.active = down;
          if (this.isFastDropping) {
            this.score += 1;
          }
          this.updateGhostY();
        } else {
          this.gravityTimer = 0;
          break;
        }
      }
    } else {
      // En contacto con suelo o pieza: lock delay
      const lockSpeed = this.isFastDropping ? 2.4 : 1.0;
      this.lockTimer += dt * lockSpeed;
      if (this.lockTimer >= BASE_LOCK_DELAY_SEC) {
        this.lockActivePiece();
      }
    }

    return this.remainingTime <= 0;
  }

  getSummary(isNewRecord: boolean): TetrisSessionStats {
    return {
      score: Math.round(this.score),
      durationSec: this.durationSec,
      linesCleared: this.linesCleared,
      piecesPlaced: this.piecesPlaced,
      rotationsDone: this.rotationsDone,
      fastDropsUsed: this.fastDropsUsed,
      bestClear: this.bestClear,
      maxCombo: Math.max(1, this.maxCombo),
      level: this.level,
      isNewRecord
    };
  }
}
