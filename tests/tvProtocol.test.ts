import { describe, expect, it } from 'vitest';
import {
  createEmptyTrackingSample,
  decodeSensorSample,
  encodeSensorSample
} from '../src/net/tvProtocol';
import type { TrackingSample } from '../src/types';

function makeSample(overrides: Partial<TrackingSample> = {}): TrackingSample {
  return {
    ...createEmptyTrackingSample(),
    normX: 0.72,
    rawMirroredX: 0.61,
    source: 'hips',
    isLeaning: false,
    confidence: 0.94,
    hipY: 0.62,
    hipDropDelta: 0.081,
    verticalDelta: -0.044,
    shoulderWidth: 0.24,
    bodyCenterX: 0.59,
    shoulderMidY: 0.36,
    jogCadenceSpm: 142,
    jogIntensity: 0.85,
    stepTriggered: false,
    timestampMs: 4250,
    ...overrides
  };
}

describe('tvProtocol', () => {
  it('codifica y decodifica muestras completas preservando caderas, hombros y pérdida', () => {
    const hipMsg = encodeSensorSample('p1', 12, makeSample({ source: 'hips' }));
    const hipDecoded = decodeSensorSample(hipMsg);
    expect(hipDecoded.source).toBe('hips');
    expect(hipDecoded.normX).toBeCloseTo(0.72, 3);
    expect(hipDecoded.hipDropDelta).toBeCloseTo(0.081, 3);
    expect(hipDecoded.verticalDelta).toBeCloseTo(-0.044, 3);
    expect(hipDecoded.jogCadenceSpm).toBe(142);
    expect(hipDecoded.jogIntensity).toBeCloseTo(0.85, 3);
    expect(hipDecoded.overlayPoints.activeMid).not.toBeNull();

    const shMsg = encodeSensorSample(
      'p2',
      13,
      makeSample({ source: 'shoulders', isLeaning: true })
    );
    const shDecoded = decodeSensorSample(shMsg);
    expect(shDecoded.source).toBe('shoulders');
    expect(shDecoded.isLeaning).toBe(true);

    const lostMsg = encodeSensorSample('p1', 14, createEmptyTrackingSample());
    const lostDecoded = decodeSensorSample(lostMsg);
    expect(lostDecoded.source).toBe('lost');
    expect(lostDecoded.overlayPoints.activeMid).toBeNull();
  });

  it('mantiene el latch de stepTriggered aunque el fotograma actual sea false', () => {
    const sample = makeSample({ stepTriggered: false });
    const msg = encodeSensorSample('p1', 5, sample, true);
    expect(msg.st).toBe(1);
    const decoded = decodeSensorSample(msg);
    expect(decoded.stepTriggered).toBe(true);
  });

  it('createEmptyTrackingSample devuelve valores seguros con source lost y normX centrado', () => {
    const empty = createEmptyTrackingSample();
    expect(empty.source).toBe('lost');
    expect(empty.normX).toBe(0.5);
    expect(empty.stepTriggered).toBe(false);
    expect(empty.overlayPoints.activeMid).toBeNull();
  });

  it('preserva lw, lc y ay en muestras remotas para alinear el vídeo en TV', () => {
    const sample = makeSample({
      source: 'hips',
      rawMirroredX: 0.42,
      overlayPoints: {
        ...createEmptyTrackingSample().overlayPoints,
        activeMid: { x: 0.42, y: 0.63 }
      }
    });
    const msg = encodeSensorSample('p1', 21, sample, false, {
      laneWidth: 0.78,
      laneCenter: 0.47
    });
    expect(msg.lw).toBeCloseTo(0.78, 3);
    expect(msg.lc).toBeCloseTo(0.47, 3);
    expect(msg.ay).toBeCloseTo(0.63, 3);

    const decoded = decodeSensorSample(msg);
    expect(decoded.overlayPoints.activeMid).toEqual({ x: 0.42, y: 0.63 });
  });
});
