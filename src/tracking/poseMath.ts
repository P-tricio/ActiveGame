import type { BodyHitPoints, LaneConfig, PoseLandmark, TrackingSample, TrackingSource } from '../types';
import { JogCadenceDetector } from './jogDetector';
import { OneEuroFilter } from './oneEuroFilter';

/** Índices estándar de MediaPipe Pose Landmarker (33 puntos) */
export const POSE_LANDMARK = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32
} as const;

const VISIBILITY_THRESHOLD = 0.55;
const WRIST_VISIBILITY_THRESHOLD = 0.45;
const FOOT_VISIBILITY_THRESHOLD = 0.38;
const HYSTERESIS_FRAMES = 6;
const SOURCE_BLEND_DURATION_MS = 200;
const LEAN_ANGLE_THRESHOLD_RAD = 0.1;
const HEAD_OFFSET_THRESHOLD = 0.22;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isLandmarkUsable(
  lm: PoseLandmark | undefined,
  minVisibility = VISIBILITY_THRESHOLD
): lm is PoseLandmark {
  if (!lm) return false;
  const vis = lm.visibility ?? 1;
  return (
    vis >= minVisibility &&
    lm.x >= 0.005 &&
    lm.x <= 0.995 &&
    lm.y >= 0.005 &&
    lm.y <= 0.995
  );
}

function pickFootPoint(
  landmarks: PoseLandmark[] | null | undefined,
  indexId: number,
  ankleId: number
): { x: number; y: number } | null {
  const foot = landmarks?.[indexId];
  if (isLandmarkUsable(foot, FOOT_VISIBILITY_THRESHOLD)) {
    return { x: 1 - foot.x, y: foot.y };
  }
  const ankle = landmarks?.[ankleId];
  if (isLandmarkUsable(ankle, FOOT_VISIBILITY_THRESHOLD)) {
    return { x: 1 - ankle.x, y: ankle.y };
  }
  return null;
}

/**
 * Extrae cabeza, rodillas y pies espejados de una pose secundaria o primaria para
 * juegos corporales multi-jugador con una sola cámara (p. ej. Globos cooperativo).
 */
export function extractBodyHitPoints(
  landmarks: PoseLandmark[] | null | undefined
): BodyHitPoints | null {
  if (!landmarks || landmarks.length === 0) return null;
  const lHip = landmarks[POSE_LANDMARK.LEFT_HIP];
  const rHip = landmarks[POSE_LANDMARK.RIGHT_HIP];
  const lShoulder = landmarks[POSE_LANDMARK.LEFT_SHOULDER];
  const rShoulder = landmarks[POSE_LANDMARK.RIGHT_SHOULDER];
  const nose = landmarks[POSE_LANDMARK.NOSE];
  const lKnee = landmarks[POSE_LANDMARK.LEFT_KNEE];
  const rKnee = landmarks[POSE_LANDMARK.RIGHT_KNEE];

  const hipsValid = isLandmarkUsable(lHip, 0.45) && isLandmarkUsable(rHip, 0.45);
  const shouldersValid = isLandmarkUsable(lShoulder, 0.45) && isLandmarkUsable(rShoulder, 0.45);
  const head = isLandmarkUsable(nose, 0.45) ? { x: 1 - nose.x, y: nose.y } : null;
  const leftKnee = isLandmarkUsable(lKnee, WRIST_VISIBILITY_THRESHOLD)
    ? { x: 1 - lKnee.x, y: lKnee.y }
    : null;
  const rightKnee = isLandmarkUsable(rKnee, WRIST_VISIBILITY_THRESHOLD)
    ? { x: 1 - rKnee.x, y: rKnee.y }
    : null;
  const leftFoot = pickFootPoint(landmarks, POSE_LANDMARK.LEFT_FOOT_INDEX, POSE_LANDMARK.LEFT_ANKLE);
  const rightFoot = pickFootPoint(landmarks, POSE_LANDMARK.RIGHT_FOOT_INDEX, POSE_LANDMARK.RIGHT_ANKLE);

  if (!hipsValid && !shouldersValid && !head && !leftKnee && !rightKnee && !leftFoot && !rightFoot) {
    return null;
  }

  let bodyX = 0.5;
  if (hipsValid) {
    bodyX = ((1 - lHip.x) + (1 - rHip.x)) * 0.5;
  } else if (shouldersValid) {
    bodyX = ((1 - lShoulder.x) + (1 - rShoulder.x)) * 0.5;
  } else if (head) {
    bodyX = head.x;
  } else if (leftKnee && rightKnee) {
    bodyX = (leftKnee.x + rightKnee.x) * 0.5;
  } else if (leftFoot && rightFoot) {
    bodyX = (leftFoot.x + rightFoot.x) * 0.5;
  }

  return {
    bodyX: clamp(bodyX, 0, 1),
    head,
    leftKnee,
    rightKnee,
    leftFoot,
    rightFoot
  };
}

/**
 * Procesador determinista de pose (sin dependencias de DOM ni MediaPipe):
 * - Espeja coordenadas X para cámara frontal.
 * - Prioriza caderas y conmuta a hombros con histéresis + transición suave.
 * - Aplica filtro anti-balanceo en modo hombros.
 * - Mapea al carril útil configurable y suaviza con One-Euro.
 */
export class PoseTrackingProcessor {
  private laneConfig: LaneConfig;
  private readonly xFilter = new OneEuroFilter(1.6, 0.08, 1.0);
  private readonly yFilter = new OneEuroFilter(1.8, 0.06, 1.0);
  private readonly shoulderYFilter = new OneEuroFilter(1.8, 0.06, 1.0);
  private readonly jogDetector = new JogCadenceDetector();

  private activeSource: 'hips' | 'shoulders' | null = null;
  private pendingSource: 'hips' | 'shoulders' | null = null;
  private pendingFrames = 0;

  private blendStartMs = 0;
  private blendFromRawX = 0.5;
  private lastRawMirroredX = 0.5;
  private lastFilteredNormX = 0.5;
  private lastSampleMs = 0;

  private neutralShoulderTilt = 0;
  private baselineHipY: number | null = null;
  private lastHipY: number | null = null;
  private baselineShoulderY: number | null = null;
  private lastShoulderMidY: number | null = null;
  private lastShoulderWidth = 0.2;
  private lastBodyCenterX = 0.5;

  private calibHipYSum = 0;
  private calibHipYCount = 0;
  private calibShoulderYSum = 0;
  private calibShoulderYCount = 0;
  private calibTiltSum = 0;
  private calibTiltCount = 0;

  private prevShoulderMidX: number | null = null;
  private antiCheatAccumX = 0.5;

  constructor(config: LaneConfig = { laneWidth: 0.6, laneCenter: 0.5 }) {
    this.laneConfig = {
      laneWidth: clamp(config.laneWidth, 0.35, 0.95),
      laneCenter: clamp(config.laneCenter, 0.15, 0.85)
    };
  }

  setLaneConfig(partial: Partial<LaneConfig>): void {
    this.laneConfig = {
      laneWidth: clamp(partial.laneWidth ?? this.laneConfig.laneWidth, 0.35, 0.95),
      laneCenter: clamp(partial.laneCenter ?? this.laneConfig.laneCenter, 0.15, 0.85)
    };
  }

  getLaneConfig(): LaneConfig {
    return { ...this.laneConfig };
  }

  reset(): void {
    this.xFilter.reset();
    this.yFilter.reset();
    this.shoulderYFilter.reset();
    this.jogDetector.reset();
    this.activeSource = null;
    this.pendingSource = null;
    this.pendingFrames = 0;
    this.blendStartMs = 0;
    this.blendFromRawX = 0.5;
    this.lastRawMirroredX = 0.5;
    this.lastFilteredNormX = 0.5;
    this.lastSampleMs = 0;
    this.prevShoulderMidX = null;
    this.antiCheatAccumX = 0.5;
    this.lastShoulderMidY = null;
  }

  /**
   * Calibra inclinación neutra de hombros, altura basal de cadera y hombros, y opcionalmente centro de carril.
   */
  calibrate(landmarks: PoseLandmark[] | null | undefined, recenterLane = false): boolean {
    if (!landmarks || landmarks.length < 25) return false;

    const lShoulder = landmarks[POSE_LANDMARK.LEFT_SHOULDER];
    const rShoulder = landmarks[POSE_LANDMARK.RIGHT_SHOULDER];
    const lHip = landmarks[POSE_LANDMARK.LEFT_HIP];
    const rHip = landmarks[POSE_LANDMARK.RIGHT_HIP];

    let calibrated = false;

    if (isLandmarkUsable(lShoulder) && isLandmarkUsable(rShoulder)) {
      const lsx = 1 - lShoulder.x;
      const rsx = 1 - rShoulder.x;
      const dx = lsx - rsx;
      const dy = lShoulder.y - rShoulder.y;
      if (Math.abs(dx) > 0.02) {
        this.neutralShoulderTilt = Math.atan2(dy, dx);
      }
      this.baselineShoulderY = (lShoulder.y + rShoulder.y) * 0.5;
      if (recenterLane) {
        const midShoulder = (lsx + rsx) * 0.5;
        this.laneConfig.laneCenter = clamp(midShoulder, 0.15, 0.85);
      }
      calibrated = true;
    }

    if (isLandmarkUsable(lHip) && isLandmarkUsable(rHip)) {
      this.baselineHipY = (lHip.y + rHip.y) * 0.5;
      if (recenterLane) {
        const midHip = ((1 - lHip.x) + (1 - rHip.x)) * 0.5;
        this.laneConfig.laneCenter = clamp(midHip, 0.15, 0.85);
      }
      calibrated = true;
    }

    return calibrated;
  }

  resetCalibrationAccumulator(): void {
    this.calibHipYSum = 0;
    this.calibHipYCount = 0;
    this.calibShoulderYSum = 0;
    this.calibShoulderYCount = 0;
    this.calibTiltSum = 0;
    this.calibTiltCount = 0;
  }

  accumulateCalibration(landmarks: PoseLandmark[] | null | undefined): boolean {
    if (!landmarks || landmarks.length < 25) return false;
    const lShoulder = landmarks[POSE_LANDMARK.LEFT_SHOULDER];
    const rShoulder = landmarks[POSE_LANDMARK.RIGHT_SHOULDER];
    const lHip = landmarks[POSE_LANDMARK.LEFT_HIP];
    const rHip = landmarks[POSE_LANDMARK.RIGHT_HIP];

    let ok = false;
    if (isLandmarkUsable(lShoulder) && isLandmarkUsable(rShoulder)) {
      const lsx = 1 - lShoulder.x;
      const rsx = 1 - rShoulder.x;
      const dx = lsx - rsx;
      const dy = lShoulder.y - rShoulder.y;
      if (Math.abs(dx) > 0.02) {
        this.calibTiltSum += Math.atan2(dy, dx);
        this.calibTiltCount += 1;
      }
      this.calibShoulderYSum += (lShoulder.y + rShoulder.y) * 0.5;
      this.calibShoulderYCount += 1;
      ok = true;
    }

    if (isLandmarkUsable(lHip) && isLandmarkUsable(rHip)) {
      this.calibHipYSum += (lHip.y + rHip.y) * 0.5;
      this.calibHipYCount += 1;
      ok = true;
    }
    return ok;
  }

  commitCalibration(fallbackLandmarks?: PoseLandmark[] | null): boolean {
    let committed = false;

    if (this.calibShoulderYCount >= 3) {
      this.baselineShoulderY = this.calibShoulderYSum / this.calibShoulderYCount;
      committed = true;
    }
    if (this.calibTiltCount >= 3) {
      this.neutralShoulderTilt = this.calibTiltSum / this.calibTiltCount;
      committed = true;
    }
    if (this.calibHipYCount >= 3) {
      this.baselineHipY = this.calibHipYSum / this.calibHipYCount;
      committed = true;
    }

    this.resetCalibrationAccumulator();
    if (!committed && fallbackLandmarks) {
      return this.calibrate(fallbackLandmarks, false);
    }
    return committed;
  }

  mapToLane(rawMirroredX: number): number {
    const half = this.laneConfig.laneWidth * 0.5;
    const minX = this.laneConfig.laneCenter - half;
    return clamp((rawMirroredX - minX) / this.laneConfig.laneWidth, 0, 1);
  }

  process(landmarks: PoseLandmark[] | null | undefined, timestampMs: number): TrackingSample {
    const lHip = landmarks?.[POSE_LANDMARK.LEFT_HIP];
    const rHip = landmarks?.[POSE_LANDMARK.RIGHT_HIP];
    const lShoulder = landmarks?.[POSE_LANDMARK.LEFT_SHOULDER];
    const rShoulder = landmarks?.[POSE_LANDMARK.RIGHT_SHOULDER];
    const lWrist = landmarks?.[POSE_LANDMARK.LEFT_WRIST];
    const rWrist = landmarks?.[POSE_LANDMARK.RIGHT_WRIST];
    const lKnee = landmarks?.[POSE_LANDMARK.LEFT_KNEE];
    const rKnee = landmarks?.[POSE_LANDMARK.RIGHT_KNEE];
    const nose = landmarks?.[POSE_LANDMARK.NOSE];

    const hipsValid = isLandmarkUsable(lHip) && isLandmarkUsable(rHip);
    const shouldersValid = isLandmarkUsable(lShoulder) && isLandmarkUsable(rShoulder);
    const lWristValid = isLandmarkUsable(lWrist, WRIST_VISIBILITY_THRESHOLD);
    const rWristValid = isLandmarkUsable(rWrist, WRIST_VISIBILITY_THRESHOLD);
    const lKneeValid = isLandmarkUsable(lKnee, WRIST_VISIBILITY_THRESHOLD);
    const rKneeValid = isLandmarkUsable(rKnee, WRIST_VISIBILITY_THRESHOLD);
    const noseValid = isLandmarkUsable(nose, WRIST_VISIBILITY_THRESHOLD);
    const leftFootPt = pickFootPoint(
      landmarks,
      POSE_LANDMARK.LEFT_FOOT_INDEX,
      POSE_LANDMARK.LEFT_ANKLE
    );
    const rightFootPt = pickFootPoint(
      landmarks,
      POSE_LANDMARK.RIGHT_FOOT_INDEX,
      POSE_LANDMARK.RIGHT_ANKLE
    );

    const safeTimestampSec =
      timestampMs > this.lastSampleMs ? timestampMs / 1000 : (this.lastSampleMs + 16) / 1000;

    if (shouldersValid) {
      const lsx = 1 - lShoulder.x;
      const rsx = 1 - rShoulder.x;
      this.lastShoulderWidth = Math.max(Math.hypot(lsx - rsx, lShoulder.y - rShoulder.y), 0.08);
      this.lastBodyCenterX = (lsx + rsx) * 0.5;
      const midShY = (lShoulder.y + rShoulder.y) * 0.5;
      this.lastShoulderMidY = this.shoulderYFilter.filter(midShY, safeTimestampSec);
      if (this.baselineShoulderY === null) {
        this.baselineShoulderY = this.lastShoulderMidY;
      }
    }

    const overlayPoints: TrackingSample['overlayPoints'] = {
      head: noseValid ? { x: 1 - nose.x, y: nose.y } : null,
      leftHip: hipsValid ? { x: 1 - lHip.x, y: lHip.y } : null,
      rightHip: hipsValid ? { x: 1 - rHip.x, y: rHip.y } : null,
      leftShoulder: shouldersValid ? { x: 1 - lShoulder.x, y: lShoulder.y } : null,
      rightShoulder: shouldersValid ? { x: 1 - rShoulder.x, y: rShoulder.y } : null,
      leftWrist: lWristValid ? { x: 1 - lWrist.x, y: lWrist.y } : null,
      rightWrist: rWristValid ? { x: 1 - rWrist.x, y: rWrist.y } : null,
      leftKnee: lKneeValid ? { x: 1 - lKnee.x, y: lKnee.y } : null,
      rightKnee: rKneeValid ? { x: 1 - rKnee.x, y: rKnee.y } : null,
      leftFoot: leftFootPt,
      rightFoot: rightFootPt,
      activeMid: null
    };

    if (!hipsValid && !shouldersValid) {
      const hipDropDelta =
        this.lastHipY !== null && this.baselineHipY !== null
          ? this.lastHipY - this.baselineHipY
          : 0;
      const shoulderDelta =
        this.lastShoulderMidY !== null && this.baselineShoulderY !== null
          ? this.lastShoulderMidY - this.baselineShoulderY
          : 0;
      const jog = this.jogDetector.update({
        leftKneeY: null,
        rightKneeY: null,
        bodyY: null,
        verticalDelta: 0,
        timestampMs
      });
      return {
        normX: this.lastFilteredNormX,
        rawMirroredX: this.lastRawMirroredX,
        source: 'lost',
        isLeaning: false,
        confidence: 0,
        hipY: this.lastHipY,
        hipDropDelta,
        verticalDelta: hipDropDelta !== 0 ? hipDropDelta : shoulderDelta,
        shoulderWidth: this.lastShoulderWidth,
        bodyCenterX: this.lastBodyCenterX,
        shoulderMidY: this.lastShoulderMidY,
        jogCadenceSpm: jog.cadenceSpm,
        jogIntensity: jog.intensity,
        stepTriggered: false,
        overlayPoints,
        timestampMs
      };
    }

    const desiredSource: 'hips' | 'shoulders' = hipsValid ? 'hips' : 'shoulders';
    let sourceChanged = false;

    if (this.activeSource === null) {
      this.activeSource = desiredSource;
      this.pendingSource = null;
      this.pendingFrames = 0;
    } else if (desiredSource !== this.activeSource) {
      const currentStillValid = this.activeSource === 'hips' ? hipsValid : shouldersValid;
      if (!currentStillValid) {
        // Si se pierde la fuente activa por completo, cambia inmediatamente
        this.activeSource = desiredSource;
        this.pendingSource = null;
        this.pendingFrames = 0;
        sourceChanged = true;
      } else {
        // Histéresis antes de volver o cambiar cuando ambas son válidas
        if (this.pendingSource === desiredSource) {
          this.pendingFrames += 1;
        } else {
          this.pendingSource = desiredSource;
          this.pendingFrames = 1;
        }
        if (this.pendingFrames >= HYSTERESIS_FRAMES) {
          this.activeSource = desiredSource;
          this.pendingSource = null;
          this.pendingFrames = 0;
          sourceChanged = true;
        }
      }
    } else {
      this.pendingSource = null;
      this.pendingFrames = 0;
    }

    if (sourceChanged) {
      this.blendStartMs = timestampMs;
      this.blendFromRawX = this.lastRawMirroredX;
      this.prevShoulderMidX = null;
    }

    let rawMirroredX = this.lastRawMirroredX;
    let isLeaning = false;
    let confidence = 0;
    let hipY = this.lastHipY;

    if (this.activeSource === 'hips' && hipsValid) {
      const lhx = 1 - lHip.x;
      const rhx = 1 - rHip.x;
      rawMirroredX = (lhx + rhx) * 0.5;
      if (!shouldersValid) {
        this.lastBodyCenterX = rawMirroredX;
      }
      const midHipY = (lHip.y + rHip.y) * 0.5;
      hipY = this.yFilter.filter(midHipY, safeTimestampSec);
      this.lastHipY = hipY;
      if (this.baselineHipY === null) {
        this.baselineHipY = hipY;
      }
      confidence = Math.min(lHip.visibility ?? 1, rHip.visibility ?? 1);
      overlayPoints.activeMid = { x: rawMirroredX, y: midHipY };
      this.prevShoulderMidX = null;
      this.antiCheatAccumX = rawMirroredX;
    } else if (shouldersValid) {
      const lsx = 1 - lShoulder.x;
      const rsx = 1 - rShoulder.x;
      const shoulderMidX = (lsx + rsx) * 0.5;
      const shoulderMidY = (lShoulder.y + rShoulder.y) * 0.5;
      const dx = lsx - rsx;
      const dy = lShoulder.y - rShoulder.y;
      const shoulderWidth = Math.max(Math.hypot(dx, dy), 0.08);

      const tilt = Math.atan2(dy, dx);
      let deltaTilt = tilt - this.neutralShoulderTilt;
      // Normaliza a [-PI, PI]
      if (deltaTilt > Math.PI) deltaTilt -= Math.PI * 2;
      if (deltaTilt < -Math.PI) deltaTilt += Math.PI * 2;

      let headOffsetNorm = 0;
      if (isLandmarkUsable(nose)) {
        const noseX = 1 - nose.x;
        headOffsetNorm = (noseX - shoulderMidX) / shoulderWidth;
      }

      // Compensación geométrica del desplazamiento del punto medio de hombros al inclinar el tronco
      const compensatedX = clamp(
        shoulderMidX - Math.sin(deltaTilt) * shoulderWidth * 0.45,
        0,
        1
      );

      const absTilt = Math.abs(deltaTilt);
      const absHeadOffset = Math.abs(headOffsetNorm);
      isLeaning = absTilt > LEAN_ANGLE_THRESHOLD_RAD || absHeadOffset > HEAD_OFFSET_THRESHOLD;

      if (this.prevShoulderMidX === null) {
        this.prevShoulderMidX = compensatedX;
        this.antiCheatAccumX = compensatedX;
      } else {
        const deltaX = compensatedX - this.prevShoulderMidX;
        this.prevShoulderMidX = compensatedX;

        // Si el usuario está inclinando el tronco sin desplazarse recto, amortigua el avance lateral
        const tiltExcess = Math.max(0, absTilt - LEAN_ANGLE_THRESHOLD_RAD);
        const headExcess = Math.max(0, absHeadOffset - HEAD_OFFSET_THRESHOLD);
        const leanPenalty = isLeaning
          ? clamp(1 - tiltExcess * 4.5 - headExcess * 2.2, 0.12, 0.55)
          : 1;

        this.antiCheatAccumX = clamp(this.antiCheatAccumX + deltaX * leanPenalty, 0, 1);
      }

      rawMirroredX = this.antiCheatAccumX;
      confidence = Math.min(lShoulder.visibility ?? 1, rShoulder.visibility ?? 1);
      overlayPoints.activeMid = { x: rawMirroredX, y: shoulderMidY };
    }

    // Mezcla suave tras conmutar de fuente para evitar saltos de la pala
    if (this.blendStartMs > 0) {
      const elapsed = timestampMs - this.blendStartMs;
      if (elapsed < SOURCE_BLEND_DURATION_MS) {
        const t = clamp(elapsed / SOURCE_BLEND_DURATION_MS, 0, 1);
        rawMirroredX = this.blendFromRawX * (1 - t) + rawMirroredX * t;
      } else {
        this.blendStartMs = 0;
      }
    }

    this.lastRawMirroredX = rawMirroredX;
    const mappedNormX = this.mapToLane(rawMirroredX);
    this.lastSampleMs = timestampMs;

    const filteredNormX = clamp(this.xFilter.filter(mappedNormX, safeTimestampSec), 0, 1);
    this.lastFilteredNormX = filteredNormX;

    const source: TrackingSource = this.activeSource ?? 'lost';
    const hipDropDelta =
      hipY !== null && this.baselineHipY !== null ? hipY - this.baselineHipY : 0;
    const shoulderDelta =
      this.lastShoulderMidY !== null && this.baselineShoulderY !== null
        ? this.lastShoulderMidY - this.baselineShoulderY
        : 0;
    const verticalDelta =
      source === 'hips' && hipY !== null && this.baselineHipY !== null
        ? hipDropDelta
        : shoulderDelta;

    // Corrección adaptativa muy lenta de línea base solo cuando el usuario está estable en postura neutra
    if (hipY !== null && this.baselineHipY !== null && Math.abs(hipDropDelta) < 0.025) {
      this.baselineHipY = this.baselineHipY * 0.992 + hipY * 0.008;
    }
    if (
      this.lastShoulderMidY !== null &&
      this.baselineShoulderY !== null &&
      Math.abs(shoulderDelta) < 0.025
    ) {
      this.baselineShoulderY = this.baselineShoulderY * 0.992 + this.lastShoulderMidY * 0.008;
    }

    const jog = this.jogDetector.update({
      leftKneeY: lKneeValid && rKneeValid ? lKnee.y : null,
      rightKneeY: lKneeValid && rKneeValid ? rKnee.y : null,
      bodyY: hipsValid ? (lHip.y + rHip.y) * 0.5 : shouldersValid ? (lShoulder.y + rShoulder.y) * 0.5 : null,
      verticalDelta,
      timestampMs
    });

    return {
      normX: filteredNormX,
      rawMirroredX,
      source,
      isLeaning,
      confidence,
      hipY,
      hipDropDelta,
      verticalDelta,
      shoulderWidth: this.lastShoulderWidth,
      bodyCenterX: this.lastBodyCenterX,
      shoulderMidY: this.lastShoulderMidY,
      jogCadenceSpm: jog.cadenceSpm,
      jogIntensity: jog.intensity,
      stepTriggered: jog.stepTriggered,
      overlayPoints,
      timestampMs
    };
  }
}
