import { describe, expect, it, vi } from 'vitest';
import {
  BALLOON_FLOOR_Y,
  BALLOON_LEFT,
  BALLOON_RIGHT,
  BalloonEngine,
  computeBalloonCameraLayout,
  mapBalloonCameraPoint
} from '../src/game/balloonEngine';
import { createEmptyTrackingSample } from '../src/net/tvProtocol';
import type { LaneConfig, TrackingSample } from '../src/types';

function makeBalloonSample(overrides: Partial<TrackingSample> = {}): TrackingSample {
  return {
    ...createEmptyTrackingSample(),
    normX: 0.5,
    rawMirroredX: 0.5,
    source: 'hips',
    confidence: 0.95,
    ...overrides
  };
}

describe('BalloonEngine', () => {
  const lane: LaneConfig = { laneWidth: 0.6, laneCenter: 0.5 };

  it('alinea 1:1 computeBalloonCameraLayout y mapBalloonCameraPoint respecto al suelo', () => {
    const layout = computeBalloonCameraLayout(lane, 16 / 9);
    const mapped = mapBalloonCameraPoint(0.5, 0.9, lane, 16 / 9);
    expect(mapped.x).toBeCloseTo(layout.drawX + 0.5 * layout.drawW, 3);
    expect(mapped.y).toBeCloseTo(layout.drawY + 0.9 * layout.drawH, 3);
    expect(layout.drawY + layout.drawH).toBeCloseTo(BALLOON_FLOOR_Y + 12, 2);
  });

  it('da toque de pie con bonus x2 y eleva el globo', () => {
    const onTouch = vi.fn();
    const engine = new BalloonEngine({ onTouch });
    engine.startNewGame(60, 1.0);
    const b = engine.balloons[0];
    b.x = 640;
    b.y = 540;
    b.vy = 180;

    const layout = computeBalloonCameraLayout(lane, 16 / 9);
    const rawX = (b.x - layout.drawX) / layout.drawW;
    const rawY = (b.y + 10 - layout.drawY) / layout.drawH;

    const sample = makeBalloonSample({
      rawMirroredX: rawX,
      overlayPoints: {
        ...createEmptyTrackingSample().overlayPoints,
        rightFoot: { x: rawX, y: rawY }
      }
    });

    engine.updateFromSamples(sample, lane, 0.03, 16 / 9);
    engine.step(0.03);

    expect(engine.totalTouches).toBe(1);
    expect(engine.footTouches).toBe(1);
    expect(b.vy).toBeLessThan(-250);
    expect(engine.score).toBeGreaterThanOrEqual(100);
    expect(onTouch).toHaveBeenCalledWith(1, 'foot');
  });

  it('registra pases cooperativos J1↔J2 desde extraPlayers en una sola cámara', () => {
    const onPass = vi.fn();
    const engine = new BalloonEngine({ onPass });
    engine.startNewGame(60, 1.0);
    const layout = computeBalloonCameraLayout(lane, 16 / 9);
    const b = engine.balloons[0];

    // Primer toque con pie de J1
    b.x = 460;
    b.y = 500;
    const j1x = (460 - layout.drawX) / layout.drawW;
    const j1y = (500 - layout.drawY) / layout.drawH;
    const j2x = (820 - layout.drawX) / layout.drawW;
    const j2y = (500 - layout.drawY) / layout.drawH;

    const s1 = makeBalloonSample({
      rawMirroredX: j1x,
      overlayPoints: {
        ...createEmptyTrackingSample().overlayPoints,
        rightFoot: { x: j1x, y: j1y }
      },
      extraPlayers: [
        {
          bodyX: j2x,
          head: null,
          leftKnee: null,
          rightKnee: null,
          leftFoot: { x: j2x, y: j2y },
          rightFoot: null
        }
      ]
    });
    engine.updateFromSamples(s1, lane, 0.03, 16 / 9);
    engine.step(0.03);
    expect(engine.players[1].active).toBe(true);
    expect(b.lastTouchedBy).toBe(1);

    // Esperar a que termine hitCooldown y mover el globo hacia el pie de J2
    for (let i = 0; i < 10; i++) engine.step(0.03);
    b.x = 820;
    b.y = 500;
    engine.updateFromSamples(s1, lane, 0.03, 16 / 9);
    engine.step(0.03);

    expect(engine.coopPasses).toBe(1);
    expect(b.lastTouchedBy).toBe(2);
    expect(engine.passArcs.length).toBe(1);
    expect(onPass).toHaveBeenCalledTimes(1);
  });

  it('recoge estrella flotante, escala a 2 globos al llegar a 6 toques y reaparece tras caer', () => {
    const onStar = vi.fn();
    const onPop = vi.fn();
    const engine = new BalloonEngine({ onStar, onPop });
    engine.startNewGame(60, 1.0);

    const b = engine.balloons[0];
    engine.star = { id: 1, x: b.x, y: b.y, radius: 26, life: 5, maxLife: 5, bobPhase: 0 };
    engine.step(0.02);
    expect(engine.starsCollected).toBe(1);
    expect(engine.score).toBe(200);
    expect(onStar).toHaveBeenCalledTimes(1);

    // Escalado a 2 globos al alcanzar 6 toques
    engine.totalTouches = 6;
    engine.step(0.02);
    expect(engine.balloons.length).toBe(2);
    expect(engine.maxBalloons).toBe(2);

    // Caída al suelo explota sin Game Over y respawnea cuando no quedan globos
    engine.totalTouches = 0;
    engine.airTimeCurrentSec = 0;
    engine.balloons.length = 1;
    engine.balloons[0].y = BALLOON_FLOOR_Y - 10;
    engine.step(0.02);
    expect(engine.drops).toBe(1);
    expect(engine.combo).toBe(0);
    expect(onPop).toHaveBeenCalledTimes(1);
    expect(engine.balloons.length).toBe(0);

    for (let i = 0; i < 35; i++) engine.step(0.03);
    expect(engine.balloons.length).toBe(1);
  });

  it('funciona en modo demo y genera resumen completo al agotar el tiempo', () => {
    const engine = new BalloonEngine();
    engine.startNewGame(60, 1.0);
    const b = engine.balloons[0];
    b.x = 640;
    b.y = 540;
    const nx = (640 - BALLOON_LEFT) / (BALLOON_RIGHT - BALLOON_LEFT);
    const ny = (540 - 84 - 30) / (BALLOON_FLOOR_Y - 84 - 36);
    engine.updateFromDemoPointer(nx, ny, 0.03, true);
    engine.step(0.03);
    expect(engine.totalTouches).toBe(1);

    engine.remainingTime = 0.06;
    expect(engine.step(0.04)).toBe(false);
    expect(engine.step(0.04)).toBe(true);

    const summary = engine.getSummary(true);
    expect(summary.totalTouches).toBe(1);
    expect(summary.maxBalloons).toBe(1);
    expect(summary.isNewRecord).toBe(true);
  });
});
