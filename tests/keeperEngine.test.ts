import { describe, expect, it, vi } from 'vitest';
import {
  GOAL_BOTTOM,
  GOAL_LEFT,
  GOAL_RIGHT,
  GOAL_TOP,
  KEEPER_GOAL_PRESETS,
  KeeperEngine,
  WALL_GLOVE_RADIUS,
  computeKeeperCameraLayout,
  mapKeeperCameraPoint
} from '../src/game/keeperEngine';
import { createEmptyTrackingSample } from '../src/net/tvProtocol';
import type { LaneConfig, TrackingSample } from '../src/types';

function makeKeeperSample(overrides: Partial<TrackingSample> = {}): TrackingSample {
  return {
    ...createEmptyTrackingSample(),
    normX: 0.5,
    rawMirroredX: 0.5,
    source: 'hips',
    confidence: 0.95,
    ...overrides
  };
}

function advanceShotToImpact(
  engine: KeeperEngine,
  alignHandler?: (targetX: number, targetY: number) => void
): void {
  for (let i = 0; i < 90; i++) {
    if (engine.activeShot && (engine.activeShot.phase === 'windup' || engine.activeShot.phase === 'flight')) {
      alignHandler?.(engine.activeShot.targetX, engine.activeShot.targetY);
    }
    engine.step(0.03);
    if (engine.activeShot && (engine.activeShot.phase === 'saved' || engine.activeShot.phase === 'goal')) {
      break;
    }
  }
}

describe('KeeperEngine', () => {
  const defaultLane: LaneConfig = { laneWidth: 0.6, laneCenter: 0.5 };

  it('alinea exactamente 1:1 computeKeeperCameraLayout y mapKeeperCameraPoint en los 3 tamaños de portería', () => {
    const layout = computeKeeperCameraLayout(defaultLane, 16 / 9, 'medium');
    expect(GOAL_RIGHT - GOAL_LEFT).toBe(1040);
    expect(layout.keeperSpan).toBeCloseTo(0.84, 3);

    const mappedCenter = mapKeeperCameraPoint(0.5, 0.5, defaultLane, 16 / 9, 'medium');
    expect(mappedCenter.x).toBeCloseTo(layout.drawX + 0.5 * layout.drawW, 3);
    expect(mappedCenter.y).toBeCloseTo(layout.drawY + 0.5 * layout.drawH, 3);

    const leftPostRaw = layout.keeperLeft;
    const rightPostRaw = layout.keeperLeft + layout.keeperSpan;
    expect(mapKeeperCameraPoint(leftPostRaw, 0.5, defaultLane, 16 / 9, 'medium').x).toBeCloseTo(GOAL_LEFT, 2);
    expect(mapKeeperCameraPoint(rightPostRaw, 0.5, defaultLane, 16 / 9, 'medium').x).toBeCloseTo(GOAL_RIGHT, 2);

    const smallW = KEEPER_GOAL_PRESETS.small.right - KEEPER_GOAL_PRESETS.small.left;
    const medW = KEEPER_GOAL_PRESETS.medium.right - KEEPER_GOAL_PRESETS.medium.left;
    const largeW = KEEPER_GOAL_PRESETS.large.right - KEEPER_GOAL_PRESETS.large.left;
    expect(smallW).toBeLessThan(medW);
    expect(medW).toBeLessThan(largeW);
    expect(KEEPER_GOAL_PRESETS.small.baseGloveRadius).toBeGreaterThan(
      KEEPER_GOAL_PRESETS.medium.baseGloveRadius
    );
    expect(KEEPER_GOAL_PRESETS.medium.baseGloveRadius).toBeGreaterThan(
      KEEPER_GOAL_PRESETS.large.baseGloveRadius
    );
  });

  it('para un disparo cuando la mano derecha mapeada con el carril escalado alcanza el objetivo', () => {
    const onSave = vi.fn();
    const engine = new KeeperEngine({ onSave });
    engine.startNewGame(60, 1.0);

    for (let i = 0; i < 40 && !engine.activeShot; i++) {
      engine.step(0.03);
    }
    expect(engine.activeShot).not.toBeNull();

    const layout = computeKeeperCameraLayout(defaultLane, 16 / 9);
    advanceShotToImpact(engine, (tx, ty) => {
      const rawX = (tx - layout.drawX) / layout.drawW;
      const rawY = (ty - layout.drawY) / layout.drawH;
      const sample = makeKeeperSample({
        rawMirroredX: rawX,
        overlayPoints: {
          ...createEmptyTrackingSample().overlayPoints,
          rightWrist: { x: rawX, y: rawY }
        }
      });
      engine.updateFromSample(sample, defaultLane, 0.03, 16 / 9);
    });

    expect(engine.saves).toBe(1);
    expect(engine.goalsConceded).toBe(0);
    expect(engine.combo).toBe(1);
    expect(engine.score).toBeGreaterThan(0);
    expect(engine.impactRings.length).toBeGreaterThan(0);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('para un tiro centrado usando el torso cuando no hay manos rastreadas', () => {
    const engine = new KeeperEngine();
    engine.startNewGame(60, 1.0);

    for (let i = 0; i < 40 && !engine.activeShot; i++) {
      engine.step(0.03);
    }
    expect(engine.activeShot).not.toBeNull();

    const layout = computeKeeperCameraLayout(defaultLane, 16 / 9);
    const shot = engine.activeShot!;
    shot.zone = 'center_low';
    shot.targetX = GOAL_LEFT + (GOAL_RIGHT - GOAL_LEFT) * 0.72;
    shot.targetY = 450;
    shot.curvePx = 0;
    shot.arcHeight = 20;

    const neededRawX = (shot.targetX - layout.drawX) / layout.drawW;
    advanceShotToImpact(engine, () => {
      const sample = makeKeeperSample({ rawMirroredX: neededRawX, hipDropDelta: 0.035 });
      engine.updateFromSample(sample, defaultLane, 0.03, 16 / 9);
    });

    expect(engine.saves).toBe(1);
  });

  it('encaja gol en la esquina cuando el portero permanece quieto en el centro', () => {
    const onGoal = vi.fn();
    const engine = new KeeperEngine({ onGoal });
    engine.startNewGame(60, 1.0);
    engine.combo = 3;
    engine.wallCharge = 3;

    for (let i = 0; i < 40 && !engine.activeShot; i++) {
      engine.step(0.03);
    }
    const shot = engine.activeShot!;
    shot.zone = 'top_left';
    shot.targetX = GOAL_LEFT + 82;
    shot.targetY = GOAL_TOP + 76;
    shot.curvePx = 0;

    advanceShotToImpact(engine, () => {
      engine.updateFromSample(makeKeeperSample({ rawMirroredX: 0.5 }), defaultLane, 0.03, 16 / 9);
    });

    expect(engine.goalsConceded).toBe(1);
    expect(engine.combo).toBe(0);
    expect(engine.wallCharge).toBe(0);
    expect(onGoal).toHaveBeenCalledTimes(1);
  });

  it('activa el Modo Muro al encadenar 5 paradas consecutivas', () => {
    const onWallMode = vi.fn();
    const engine = new KeeperEngine({ onWallMode });
    engine.startNewGame(60, 1.2);

    for (let streak = 0; streak < 5; streak++) {
      for (let i = 0; i < 40 && !engine.activeShot; i++) {
        engine.step(0.03);
      }
      advanceShotToImpact(engine, (tx, ty) => {
        const nx = (tx - GOAL_LEFT) / (GOAL_RIGHT - GOAL_LEFT);
        const ny = (ty - (GOAL_TOP + 24)) / (GOAL_BOTTOM - GOAL_TOP - 48);
        engine.updateFromDemoPointer(nx, ny, 0.03);
      });
      for (let i = 0; i < 25 && engine.activeShot; i++) {
        engine.step(0.03);
      }
    }

    expect(engine.saves).toBe(5);
    expect(engine.wallModesTriggered).toBe(1);
    expect(engine.wallModeTimer).toBeGreaterThan(0);
    expect(engine.getActiveGloveRadius()).toBe(WALL_GLOVE_RADIUS);
    expect(onWallMode).toHaveBeenCalledTimes(1);
  });

  it('completa la sesión al agotar el tiempo y devuelve el resumen completo', () => {
    const engine = new KeeperEngine();
    engine.startNewGame(60, 1.0);
    engine.saves = 9;
    engine.goalsConceded = 1;
    engine.maxCombo = 6;
    engine.topCornerSaves = 2;
    engine.wallModesTriggered = 1;
    engine.score = 1580;
    engine.remainingTime = 0.08;

    expect(engine.step(0.05)).toBe(false);
    expect(engine.step(0.05)).toBe(true);
    const summary = engine.getSummary(true);
    expect(summary.saves).toBe(9);
    expect(summary.goalsConceded).toBe(1);
    expect(summary.saveRatePct).toBe(90);
    expect(summary.topCornerSaves).toBe(2);
    expect(summary.wallModesTriggered).toBe(1);
    expect(summary.maxCombo).toBe(6);
    expect(summary.isNewRecord).toBe(true);
  });
});
