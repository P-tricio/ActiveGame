import { describe, expect, it } from 'vitest';
import { StepBackCalibrationGate } from '../src/tracking/stepBackGate';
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
    shoulderWidth: 0.24,
    bodyCenterX: 0.5,
    shoulderMidY: 0.34,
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
    timestampMs: 100,
    ...overrides
  };
}

describe('StepBackCalibrationGate', () => {
  it('espera a que el usuario se aleje, se estabilice y acumula calibración en el último segundo', () => {
    const gate = new StepBackCalibrationGate();
    gate.reset();

    // Usuario pegado al móvil pulsando "Jugar" (hombros > 44%)
    for (let i = 0; i < 10; i++) {
      const res = gate.update(makeSample({ shoulderWidth: 0.58 }), 0.05);
      expect(res.stage).toBe('waiting_distance');
      expect(res.tooClose).toBe(true);
      expect(res.shouldAccumulateCalibration).toBe(false);
    }

    // Se aleja a ~2m (hombros 24%), pero sigue moviéndose rápido hacia atrás
    for (let i = 0; i < 10; i++) {
      const res = gate.update(
        makeSample({ shoulderWidth: 0.24, bodyCenterX: 0.4 + i * 0.03 }),
        0.05
      );
      expect(res.tooClose).toBe(false);
      expect(res.finished).toBe(false);
    }

    // Se queda quieto erguido
    let sawCountdown = false;
    let sawAccumulate = false;
    let finished = false;
    for (let i = 0; i < 120; i++) {
      const res = gate.update(makeSample({ shoulderWidth: 0.24, bodyCenterX: 0.5 }), 0.05);
      if (res.stage === 'countdown') sawCountdown = true;
      if (res.shouldAccumulateCalibration) sawAccumulate = true;
      if (res.finished) {
        finished = true;
        break;
      }
    }

    expect(sawCountdown).toBe(true);
    expect(sawAccumulate).toBe(true);
    expect(finished).toBe(true);
  });

  it('no queda bloqueado por timeout máximo aunque la cámara esté cerca o perdida', () => {
    const gate = new StepBackCalibrationGate();
    gate.reset();

    let finished = false;
    for (let i = 0; i < 250; i++) {
      const res = gate.update(makeSample({ source: 'lost', shoulderWidth: 0.65 }), 0.05);
      if (res.finished) {
        finished = true;
        break;
      }
    }

    expect(finished).toBe(true);
  });

  it('permite saltar la espera manualmente', () => {
    const gate = new StepBackCalibrationGate();
    gate.reset();
    gate.update(makeSample({ shoulderWidth: 0.6 }), 0.05);
    expect(gate.getStage()).toBe('waiting_distance');

    gate.skipWait();
    expect(gate.getStage()).toBe('countdown');
  });
});
