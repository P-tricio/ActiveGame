import { describe, expect, it } from 'vitest';
import { RunJumpEngine } from '../src/game/runJumpEngine';
import { JogCadenceDetector } from '../src/tracking/jogDetector';
import type { TrackingSample } from '../src/types';

function makeSample(overrides: Partial<TrackingSample> = {}): TrackingSample {
  return {
    normX: 0.5,
    rawMirroredX: 0.5,
    source: 'hips',
    isLeaning: false,
    confidence: 0.9,
    hipY: 0.6,
    hipDropDelta: 0,
    verticalDelta: 0,
    shoulderWidth: 0.2,
    bodyCenterX: 0.5,
    shoulderMidY: 0.34,
    jogCadenceSpm: 0,
    jogIntensity: 0,
    stepTriggered: false,
    overlayPoints: {
      head: { x: 0.5, y: 0.2 },
      leftHip: { x: 0.45, y: 0.6 },
      rightHip: { x: 0.55, y: 0.6 },
      leftShoulder: { x: 0.4, y: 0.34 },
      rightShoulder: { x: 0.6, y: 0.34 },
      leftWrist: null,
      rightWrist: null,
      leftKnee: { x: 0.45, y: 0.78 },
      rightKnee: { x: 0.55, y: 0.78 },
      leftFoot: null,
      rightFoot: null,
      activeMid: { x: 0.5, y: 0.6 }
    },
    timestampMs: 100,
    ...overrides
  };
}

describe('JogCadenceDetector', () => {
  it('detecta pasos alternando rodillas y calcula cadencia e intensidad', () => {
    const detector = new JogCadenceDetector();
    let steps = 0;
    let lastSample = { cadenceSpm: 0, intensity: 0, stepTriggered: false };

    // Simula trote a ~133 ppm (un ciclo cada 450 ms)
    for (let t = 0; t <= 2200; t += 75) {
      const phase = Math.sin((t / 450) * Math.PI);
      const res = detector.update({
        leftKneeY: 0.75 + phase * 0.04,
        rightKneeY: 0.75 - phase * 0.04,
        bodyY: 0.58,
        verticalDelta: 0,
        timestampMs: t
      });
      if (res.stepTriggered) steps += 1;
      lastSample = res;
    }

    expect(steps).toBeGreaterThanOrEqual(4);
    expect(lastSample.cadenceSpm).toBeGreaterThan(80);
    expect(lastSample.intensity).toBeGreaterThan(0.5);
  });

  it('detecta trote en fallback de hombros/caderas si no hay rodillas visibles', () => {
    const detector = new JogCadenceDetector();
    let steps = 0;
    let lastCadence = 0;

    for (let t = 0; t <= 2000; t += 60) {
      const osc = Math.sin((t / 440) * Math.PI) * 0.012;
      const res = detector.update({
        leftKneeY: null,
        rightKneeY: null,
        bodyY: 0.36 + osc,
        verticalDelta: osc,
        timestampMs: t
      });
      if (res.stepTriggered) steps += 1;
      lastCadence = res.cadenceSpm;
    }

    expect(steps).toBeGreaterThanOrEqual(3);
    expect(lastCadence).toBeGreaterThan(70);
  });

  it('no registra pasos en reposo', () => {
    const detector = new JogCadenceDetector();
    for (let t = 0; t <= 1500; t += 50) {
      const res = detector.update({
        leftKneeY: 0.75,
        rightKneeY: 0.75,
        bodyY: 0.58,
        verticalDelta: 0,
        timestampMs: t
      });
      expect(res.stepTriggered).toBe(false);
      expect(res.cadenceSpm).toBe(0);
    }
  });
});

describe('RunJumpEngine 3D', () => {
  it('esquiva pilares cambiando de carril y choca si coincide en el mismo carril', () => {
    const engine = new RunJumpEngine();
    engine.startNewGame(60, 1.0);
    // Pilar en carril izquierdo (-1); el jugador está en carril derecho (+1 -> normX=1)
    engine.spawnEntity('pillar', -1, 0.5);
    engine.updateFromSample(makeSample({ normX: 1.0 }));
    for (let i = 0; i < 6; i++) engine.step(0.03);

    expect(engine.obstaclesDodged).toBe(1);
    expect(engine.combo).toBe(2);

    // Ahora pilar en carril central (0) con jugador centrado en 0 -> resta 150 pts y frena
    engine.startNewGame(60, 1.0);
    engine.score = 400;
    engine.spawnEntity('pillar', 0, 0.4);
    engine.updateFromSample(makeSample({ normX: 0.5 }));
    engine.step(0.02);

    expect(engine.combo).toBe(1);
    expect(engine.invulnTimer).toBeGreaterThan(0);
    expect(engine.stumbleTimer).toBeGreaterThan(1.0);
    expect(engine.score).toBe(250);

    // Verifica que el frenazo reduce la distancia recorrida frente a carrera normal
    const normalEngine = new RunJumpEngine();
    normalEngine.startNewGame(60, 1.0);
    for (let i = 0; i < 20; i++) normalEngine.step(0.05);

    const stumbledEngine = new RunJumpEngine();
    stumbledEngine.startNewGame(60, 1.0);
    stumbledEngine.spawnEntity('pillar', 0, 0.4);
    stumbledEngine.step(0.02);
    for (let i = 0; i < 20; i++) stumbledEngine.step(0.05);

    expect(stumbledEngine.distanceMeters).toBeLessThan(normalEngine.distanceMeters * 0.65);
  });

  it('supera valla baja saltando y pórtico alto agachándose', () => {
    const engine = new RunJumpEngine();
    engine.startNewGame(60, 1.0);

    engine.spawnEntity('low_barrier', 0, 2.2, true);
    engine.updateFromSample(makeSample({ verticalDelta: -0.06 }));
    for (let i = 0; i < 8; i++) engine.step(0.03);

    expect(engine.jumpsDone).toBe(1);
    expect(engine.obstaclesDodged).toBe(1);

    engine.startNewGame(60, 1.0);
    engine.spawnEntity('high_gate', 0, 0.5, true);
    engine.updateFromSample(makeSample({ verticalDelta: 0.08 }));
    engine.step(0.02);

    expect(engine.ducksDone).toBe(1);
    expect(engine.obstaclesDodged).toBe(1);
  });

  it('recoge boosts y el turbo escudo absorbe un impacto sin romper el combo', () => {
    const engine = new RunJumpEngine();
    engine.startNewGame(60, 1.0);

    engine.spawnEntity('boost_coin', 0, 0.4);
    engine.updateFromSample(makeSample({ normX: 0.5 }));
    engine.step(0.02);
    expect(engine.boostsCollected).toBe(1);
    expect(engine.score).toBeGreaterThan(0);

    // Boost aéreo saltando activa Turbo Escudo
    engine.spawnEntity('boost_air', 0, 1.1);
    engine.updateFromSample(makeSample({ normX: 0.5, verticalDelta: -0.06 }));
    for (let i = 0; i < 5; i++) engine.step(0.03);
    expect(engine.shieldTimer).toBeGreaterThan(0);
    expect(engine.boostsCollected).toBe(2);

    // El escudo absorbe un choque contra pilar sin restar puntos ni frenar
    engine.combo = 3;
    const scoreBeforeShieldHit = engine.score;
    engine.spawnEntity('pillar', 0, 0.4);
    engine.updateFromSample(makeSample({ normX: 0.5, verticalDelta: 0 }));
    engine.step(0.02);
    expect(engine.shieldTimer).toBe(0);
    expect(engine.stumbleTimer).toBe(0);
    expect(engine.combo).toBe(3);
    expect(engine.score).toBeGreaterThanOrEqual(scoreBeforeShieldHit);
  });

  it('trotar acelera la distancia recorrida frente a estar parado', () => {
    const idleEngine = new RunJumpEngine();
    idleEngine.startNewGame(60, 1.0);
    idleEngine.updateFromSample(makeSample({ jogIntensity: 0 }));
    for (let i = 0; i < 20; i++) idleEngine.step(0.05);

    const jogEngine = new RunJumpEngine();
    jogEngine.startNewGame(60, 1.0);
    jogEngine.updateFromSample(makeSample({ jogIntensity: 1, jogCadenceSpm: 155 }));
    for (let i = 0; i < 20; i++) jogEngine.step(0.05);

    expect(jogEngine.distanceMeters).toBeGreaterThan(idleEngine.distanceMeters * 1.8);
  });

  it('prioriza movimientos laterales sin vallas ni pórticos consecutivos', () => {
    const engine = new RunJumpEngine();
    engine.startNewGame(60, 1.0);
    engine.updateFromSample(makeSample({ jogIntensity: 1, jogCadenceSpm: 140 }));

    const waves: Array<{ hasVertical: boolean }> = [];
    for (let i = 0; i < 1200 && waves.length < 20; i++) {
      engine.step(0.05);
      if (engine.entities.length > 0) {
        const hasVertical = engine.entities.some(
          (e) => e.kind === 'low_barrier' || e.kind === 'high_gate'
        );
        waves.push({ hasVertical });
        engine.entities = [];
      }
    }

    expect(waves.length).toBe(20);
    const lateralCount = waves.filter((w) => !w.hasVertical).length;
    expect(lateralCount).toBeGreaterThanOrEqual(14);
    for (let i = 1; i < waves.length; i++) {
      expect(waves[i].hasVertical && waves[i - 1].hasVertical).toBe(false);
    }
  });

  it('no penaliza en posición intermedia entre dos carriles frente a un pilar', () => {
    const engine = new RunJumpEngine();
    engine.startNewGame(60, 1.0);
    engine.score = 300;
    // Pilar en carril 0; el corredor está a medio camino entre carril 0 y +1 (playerX = 0.5)
    engine.spawnEntity('pillar', 0, 0.4);
    engine.playerX = 0.5;
    engine.targetPlayerX = 0.5;
    engine.updateFromSample(makeSample({ normX: 0.75 }));
    for (let i = 0; i < 6; i++) engine.step(0.03);

    expect(engine.score).toBeGreaterThanOrEqual(300);
    expect(engine.stumbleTimer).toBe(0);
  });
});
