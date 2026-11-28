import { describe, expect, it } from 'vitest';
import {
  POSE_LANDMARK,
  PoseTrackingProcessor,
  extractBodyHitPoints
} from '../src/tracking/poseMath';
import type { PoseLandmark } from '../src/types';

function makeLandmarks(opts: {
  hipCenterX?: number;
  hipY?: number;
  hipVis?: number;
  shoulderCenterX?: number;
  shoulderTiltRad?: number;
  shoulderVis?: number;
  noseOffsetX?: number;
}): PoseLandmark[] {
  const arr: PoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    visibility: 0.9
  }));

  const hipX = opts.hipCenterX ?? 0.5;
  const hipY = opts.hipY ?? 0.62;
  const hipVis = opts.hipVis ?? 0.95;

  const shX = opts.shoulderCenterX ?? hipX;
  const shY = 0.32;
  const shVis = opts.shoulderVis ?? 0.95;
  const tilt = opts.shoulderTiltRad ?? 0;
  const halfSw = 0.1;

  // En coordenadas sin espejar: leftShoulder en x + halfSw, rightShoulder en x - halfSw
  // Cuando se espejan (1 - x), lsx = (1 - shX) - halfSw*cos(tilt), rsx = (1 - shX) + halfSw*cos(tilt)
  // Para que atan2(l.y - r.y, lsx - rsx) refleje `tilt`:
  arr[POSE_LANDMARK.LEFT_SHOULDER] = {
    x: shX - halfSw * Math.cos(tilt),
    y: shY + halfSw * Math.sin(tilt),
    visibility: shVis
  };
  arr[POSE_LANDMARK.RIGHT_SHOULDER] = {
    x: shX + halfSw * Math.cos(tilt),
    y: shY - halfSw * Math.sin(tilt),
    visibility: shVis
  };

  arr[POSE_LANDMARK.NOSE] = {
    x: shX + (opts.noseOffsetX ?? 0),
    y: 0.2,
    visibility: 0.95
  };

  arr[POSE_LANDMARK.LEFT_HIP] = {
    x: hipX - 0.08,
    y: hipY,
    visibility: hipVis
  };
  arr[POSE_LANDMARK.RIGHT_HIP] = {
    x: hipX + 0.08,
    y: hipY,
    visibility: hipVis
  };

  return arr;
}

describe('PoseTrackingProcessor', () => {
  it('espeja horizontalmente para cámara frontal y mapea al carril útil', () => {
    const proc = new PoseTrackingProcessor({ laneWidth: 0.6, laneCenter: 0.5 });

    // Jugador desplazado hacia x=0.2 en cámara cruda -> espejado es 0.8 (derecha) -> normX = 1.0
    let sample = proc.process(makeLandmarks({ hipCenterX: 0.2 }), 100);
    for (let t = 133; t < 600; t += 33) {
      sample = proc.process(makeLandmarks({ hipCenterX: 0.2 }), t);
    }

    expect(sample.source).toBe('hips');
    expect(sample.rawMirroredX).toBeCloseTo(0.8, 2);
    expect(sample.normX).toBeGreaterThan(0.95);
  });

  it('mapea correctamente con carril estrecho (45%) y carril amplio (95%)', () => {
    const proc = new PoseTrackingProcessor({ laneWidth: 0.45, laneCenter: 0.5 });
    // Espejado = 0.725 -> borde derecho exacto del carril (0.5 + 0.225)
    expect(proc.mapToLane(0.725)).toBeCloseTo(1, 5);
    expect(proc.mapToLane(0.275)).toBeCloseTo(0, 5);
    expect(proc.mapToLane(0.5)).toBeCloseTo(0.5, 5);

    proc.setLaneConfig({ laneWidth: 0.95, laneCenter: 0.5 });
    expect(proc.getLaneConfig().laneWidth).toBeCloseTo(0.95, 5);
    expect(proc.mapToLane(0.975)).toBeCloseTo(1, 5);
    expect(proc.mapToLane(0.025)).toBeCloseTo(0, 5);
  });

  it('cambia a hombros cuando desaparecen las caderas y vuelve con histéresis', () => {
    const proc = new PoseTrackingProcessor({ laneWidth: 0.6, laneCenter: 0.5 });

    const s1 = proc.process(makeLandmarks({ hipCenterX: 0.5, hipVis: 0.95 }), 100);
    expect(s1.source).toBe('hips');

    // Caderas tapadas por un mueble
    const s2 = proc.process(makeLandmarks({ hipVis: 0.2, shoulderCenterX: 0.5 }), 133);
    expect(s2.source).toBe('shoulders');

    // Vuelven las caderas: los primeros 5 frames mantiene hombros por histéresis
    let sBack = s2;
    for (let i = 0; i < 5; i++) {
      sBack = proc.process(makeLandmarks({ hipVis: 0.9, shoulderCenterX: 0.5 }), 166 + i * 33);
      expect(sBack.source).toBe('shoulders');
    }

    // Al 6.º frame vuelve a caderas
    sBack = proc.process(makeLandmarks({ hipVis: 0.9, shoulderCenterX: 0.5 }), 350);
    expect(sBack.source).toBe('hips');
  });

  it('detecta y frena el balanceo del tronco en modo hombros, pero permite paso lateral recto', () => {
    const proc = new PoseTrackingProcessor({ laneWidth: 0.6, laneCenter: 0.5 });
    const neutral = makeLandmarks({ hipVis: 0.1, shoulderCenterX: 0.5, shoulderTiltRad: 0 });
    proc.calibrate(neutral);

    let t = 100;
    proc.process(neutral, t);

    // Simula inclinación pronunciada del tronco (0.28 rad) sin mover pies
    let leanSample = proc.process(
      makeLandmarks({
        hipVis: 0.1,
        shoulderCenterX: 0.41,
        shoulderTiltRad: 0.28,
        noseOffsetX: -0.05
      }),
      (t += 33)
    );
    for (let i = 0; i < 8; i++) {
      leanSample = proc.process(
        makeLandmarks({
          hipVis: 0.1,
          shoulderCenterX: 0.41,
          shoulderTiltRad: 0.28,
          noseOffsetX: -0.05
        }),
        (t += 33)
      );
    }

    expect(leanSample.source).toBe('shoulders');
    expect(leanSample.isLeaning).toBe(true);
    // La compensación + atenuación impide llegar al extremo del carril inclinando el tronco
    expect(leanSample.normX).toBeLessThan(0.68);

    // Ahora un paso lateral real nivelado (tilt = 0) hacia el lado derecho (x crudo = 0.2 -> espejado 0.8)
    proc.reset();
    proc.calibrate(neutral);
    let stepSample = proc.process(neutral, 1000);
    for (let i = 1; i <= 15; i++) {
      const progress = i / 15;
      const shX = 0.5 - 0.3 * progress;
      stepSample = proc.process(
        makeLandmarks({ hipVis: 0.1, shoulderCenterX: shX, shoulderTiltRad: 0 }),
        1000 + i * 33
      );
    }

    expect(stepSample.isLeaning).toBe(false);
    expect(stepSample.normX).toBeGreaterThan(0.9);
  });

  it('registra hipDropDelta al agacharse para futura evolución del eje Y', () => {
    const proc = new PoseTrackingProcessor();
    const standing = makeLandmarks({ hipY: 0.6 });
    proc.calibrate(standing);
    proc.process(standing, 100);

    let squatSample = proc.process(makeLandmarks({ hipY: 0.72 }), 133);
    for (let i = 0; i < 12; i++) {
      squatSample = proc.process(makeLandmarks({ hipY: 0.72 }), 166 + i * 33);
    }

    expect(squatSample.hipDropDelta).toBeGreaterThan(0.08);
  });

  it('promedia múltiples muestras en accumulateCalibration + commitCalibration', () => {
    const proc = new PoseTrackingProcessor();
    proc.resetCalibrationAccumulator();

    for (const hipY of [0.58, 0.6, 0.62, 0.6]) {
      proc.accumulateCalibration(makeLandmarks({ hipY }));
    }
    expect(proc.commitCalibration()).toBe(true);

    // Con la línea base promediada en 0.60, bajar a 0.68 da delta ~0.08
    let sample = proc.process(makeLandmarks({ hipY: 0.68 }), 100);
    for (let i = 0; i < 10; i++) {
      sample = proc.process(makeLandmarks({ hipY: 0.68 }), 133 + i * 33);
    }
    expect(sample.hipDropDelta).toBeGreaterThan(0.06);
  });

  it('extrae cabeza, rodillas y pies espejados en extractBodyHitPoints para 2P', () => {
    const lm = makeLandmarks({ hipCenterX: 0.25 });
    lm[POSE_LANDMARK.LEFT_KNEE] = { x: 0.22, y: 0.75, visibility: 0.9 };
    lm[POSE_LANDMARK.RIGHT_KNEE] = { x: 0.28, y: 0.76, visibility: 0.9 };
    lm[POSE_LANDMARK.LEFT_FOOT_INDEX] = { x: 0.21, y: 0.92, visibility: 0.8 };
    lm[POSE_LANDMARK.RIGHT_FOOT_INDEX] = { x: 0.5, y: 0.5, visibility: 0.1 };
    lm[POSE_LANDMARK.RIGHT_ANKLE] = { x: 0.29, y: 0.9, visibility: 0.7 };

    const body = extractBodyHitPoints(lm);
    expect(body).not.toBeNull();
    expect(body!.bodyX).toBeCloseTo(0.75, 2);
    expect(body!.head?.x).toBeCloseTo(0.75, 2);
    expect(body!.leftFoot?.x).toBeCloseTo(0.79, 2);
    expect(body!.rightFoot?.x).toBeCloseTo(0.71, 2);
  });
});
