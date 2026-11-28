import { describe, expect, it } from 'vitest';
import type { TetrominoKind, TrackingSample } from '../src/types';
import { BOARD_COLS, BOARD_ROWS, TetrisEngine, getPieceCells } from '../src/game/tetrisEngine';

function makeSample(overrides: Partial<TrackingSample> = {}): TrackingSample {
  return {
    normX: 0.5,
    rawMirroredX: 0.5,
    source: 'hips',
    isLeaning: false,
    confidence: 0.9,
    hipY: 0.55,
    hipDropDelta: 0,
    verticalDelta: 0,
    shoulderWidth: 0.22,
    bodyCenterX: 0.5,
    shoulderMidY: 0.35,
    jogCadenceSpm: 0,
    jogIntensity: 0,
    stepTriggered: false,
    overlayPoints: {
      head: null,
      leftHip: null,
      rightHip: null,
      leftShoulder: null,
      rightShoulder: null,
      leftWrist: null,
      rightWrist: null,
      leftKnee: null,
      rightKnee: null,
      leftFoot: null,
      rightFoot: null,
      activeMid: null
    },
    timestampMs: 1000,
    ...overrides
  };
}

describe('TetrisEngine', () => {
  it('reparte piezas siguiendo el sistema 7-bag sin repeticiones en la primera bolsa', () => {
    const engine = new TetrisEngine();
    const seen = new Set<TetrominoKind>();
    seen.add(engine.active.kind);

    for (let i = 0; i < 6; i++) {
      engine.setDemoFastDrop(true);
      for (let t = 0; t < 80; t++) {
        const prevPlaced = engine.piecesPlaced;
        engine.step(0.05);
        if (engine.piecesPlaced > prevPlaced) {
          seen.add(engine.active.kind);
          break;
        }
      }
    }
    expect(seen.size).toBe(7);
  });

  it('desplaza la pieza lateralmente según normX con histéresis', () => {
    const engine = new TetrisEngine();
    engine.updateFromSample(makeSample({ normX: 0.0 }));
    const leftX = engine.active.x;
    engine.updateFromSample(makeSample({ normX: 1.0 }));
    const rightX = engine.active.x;
    expect(rightX).toBeGreaterThan(leftX);

    engine.updateFromSample(makeSample({ normX: 0.99 }));
    expect(engine.active.x).toBe(rightX);
  });

  it('gira al detectar un salto y aplica wall-kick junto a los bordes', () => {
    let rotated = 0;
    const engine = new TetrisEngine({
      onRotate: () => {
        rotated += 1;
      }
    });
    engine.active = { kind: 'I', rotation: 1, x: BOARD_COLS - 3, y: 4 };
    engine.updateFromSample(makeSample({ verticalDelta: -0.08 }));
    expect(rotated).toBe(1);
    expect(engine.active.rotation).toBe(2);
    for (const [cx] of getPieceCells(engine.active.kind, engine.active.rotation)) {
      expect(engine.active.x + cx).toBeGreaterThanOrEqual(0);
      expect(engine.active.x + cx).toBeLessThan(BOARD_COLS);
    }
  });

  it('acelera la caída y otorga puntos de soft-drop al agacharse', () => {
    const engine = new TetrisEngine();
    const startY = engine.active.y;
    engine.updateFromSample(makeSample({ verticalDelta: 0.09 }));
    expect(engine.isFastDropping).toBe(true);
    engine.step(0.05);
    engine.step(0.05);
    engine.step(0.05);
    expect(engine.active.y).toBeGreaterThan(startY);
    expect(engine.score).toBeGreaterThan(0);
  });

  it('limpia filas completas y suma puntuación acorde (100 / 800)', () => {
    let lastCleared = 0;
    const engine = new TetrisEngine({
      onLineClear: (lines) => {
        lastCleared = lines;
      }
    });
    for (let r = BOARD_ROWS - 2; r < BOARD_ROWS; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        if (c !== 4 && c !== 5) engine.board[r][c] = 'I';
      }
    }
    engine.active = { kind: 'O', rotation: 0, x: 4, y: BOARD_ROWS - 2 };
    for (let i = 0; i < 15; i++) {
      engine.step(0.05);
    }
    expect(lastCleared).toBe(2);
    expect(engine.linesCleared).toBe(2);
    expect(engine.score).toBeGreaterThanOrEqual(300);
  });

  it('despeja filas superiores al producirse top-out sin terminar antes de tiempo', () => {
    let topOutCalled = false;
    const engine = new TetrisEngine({
      onTopOutClear: () => {
        topOutCalled = true;
      }
    });
    engine.score = 500;
    // Llenamos filas superiores para forzar colisión al nacer
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        if (c !== 9) engine.board[r][c] = 'Z';
      }
    }
    // Forzamos lock inmediato para provocar spawnNextPiece()
    engine.active = { kind: 'O', rotation: 0, x: 4, y: BOARD_ROWS - 2 };
    for (let i = 0; i < 15; i++) {
      engine.step(0.05);
    }
    expect(topOutCalled).toBe(true);
    expect(engine.score).toBeLessThan(500);
    expect(engine.board[0].every((cell) => cell === null)).toBe(true);
  });

  it('alcanza los bordes izquierdo y derecho con margen lateral cómodo para piezas anchas y estrechas', () => {
    const engine = new TetrisEngine();

    // Pieza I horizontal (4 columnas de ancho -> x válido en [0..6])
    engine.active = { kind: 'I', rotation: 0, x: 3, y: 2 };
    engine.updateFromSample(makeSample({ normX: 0.08 }));
    expect(engine.active.x).toBe(0);
    engine.updateFromSample(makeSample({ normX: 0.92 }));
    expect(engine.active.x).toBe(BOARD_COLS - 4);

    // Pieza I vertical (columna local 2 -> x válido en [-2..7])
    engine.active = { kind: 'I', rotation: 1, x: 3, y: 2 };
    engine.updateFromSample(makeSample({ normX: 0.08 }));
    expect(engine.active.x).toBe(-2);
    engine.updateFromSample(makeSample({ normX: 0.92 }));
    expect(engine.active.x).toBe(BOARD_COLS - 3);
  });

  it('mantiene centrado el cursor de columna tras rotar por salto', () => {
    const engine = new TetrisEngine();
    engine.active = { kind: 'I', rotation: 0, x: 3, y: 4 };
    engine.updateFromSample(makeSample({ normX: 0.5, verticalDelta: 0 }));
    expect(engine.playerBoardCol).toBeCloseTo(5.0, 2);

    // Salta en el centro y oscila levemente lateralmente durante la rotación
    engine.updateFromSample(makeSample({ normX: 0.55, verticalDelta: -0.06 }));
    expect(engine.active.rotation).toBe(1);
    const activeCells = getPieceCells(engine.active.kind, engine.active.rotation);
    const col = engine.active.x + activeCells[0][0];
    expect(col).toBeGreaterThanOrEqual(4);
    expect(col).toBeLessThanOrEqual(5);
  });

  it('amortigua pequeños balanceos laterales durante la caída rápida al agacharse', () => {
    const engine = new TetrisEngine();
    engine.active = { kind: 'T', rotation: 0, x: 3, y: 2 };
    engine.updateFromSample(makeSample({ normX: 0.5, verticalDelta: 0.09 }));
    expect(engine.isFastDropping).toBe(true);
    const xBefore = engine.active.x;

    // Pequeño balanceo de ±4% mientras sigue agachado no desplaza la pieza
    engine.updateFromSample(makeSample({ normX: 0.54, verticalDelta: 0.09 }));
    expect(engine.active.x).toBe(xBefore);
  });
});
