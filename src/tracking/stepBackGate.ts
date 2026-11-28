import type { TrackingSample } from '../types';

export type StepBackStage = 'waiting_distance' | 'waiting_steady' | 'countdown' | 'ready';

export interface StepBackUpdate {
  stage: StepBackStage;
  countdownSeconds: number;
  tooClose: boolean;
  shouldAccumulateCalibration: boolean;
  finished: boolean;
}

const MAX_WAIT_DISTANCE_SEC = 5.0;
const REQUIRED_DISTANCE_OK_SEC = 0.4;
const MAX_WAIT_STEADY_SEC = 2.2;
const REQUIRED_STEADY_SEC = 0.65;
const COUNTDOWN_DURATION_SEC = 3.0;
const TOO_CLOSE_SHOULDER_WIDTH = 0.44;
const STEADY_SPEED_THRESHOLD = 0.18;

/**
 * Puerta inteligente de calibración inicial:
 * 1) Espera a que el usuario se aleje tras pulsar "Jugar" (hombros < 44 % del encuadre).
 * 2) Espera a que deje de desplazarse hacia atrás (estabilidad lateral/vertical).
 * 3) Inicia la cuenta atrás 3-2-1 y activa la acumulación promediada de postura en el último segundo.
 */
export class StepBackCalibrationGate {
  private stage: StepBackStage = 'waiting_distance';
  private stageElapsedSec = 0;
  private okAccumSec = 0;
  private countdownSec = COUNTDOWN_DURATION_SEC;

  private prevBodyX: number | null = null;
  private prevBodyY: number | null = null;

  reset(): void {
    this.stage = 'waiting_distance';
    this.stageElapsedSec = 0;
    this.okAccumSec = 0;
    this.countdownSec = COUNTDOWN_DURATION_SEC;
    this.prevBodyX = null;
    this.prevBodyY = null;
  }

  getStage(): StepBackStage {
    return this.stage;
  }

  skipWait(): void {
    if (this.stage === 'waiting_distance' || this.stage === 'waiting_steady') {
      this.stage = 'countdown';
      this.stageElapsedSec = 0;
      this.okAccumSec = 0;
      this.countdownSec = COUNTDOWN_DURATION_SEC;
    }
  }

  update(sample: TrackingSample, dtSec: number): StepBackUpdate {
    const dt = Math.max(0.001, Math.min(dtSec, 0.1));
    const tooClose = sample.source === 'lost' || sample.shoulderWidth > TOO_CLOSE_SHOULDER_WIDTH;

    const curX = sample.bodyCenterX;
    const curY = sample.hipY ?? sample.shoulderMidY;
    let moveSpeed = 0;
    if (this.prevBodyX !== null && curY !== null && this.prevBodyY !== null) {
      moveSpeed = Math.hypot(curX - this.prevBodyX, curY - this.prevBodyY) / dt;
    }
    this.prevBodyX = curX;
    this.prevBodyY = curY;

    if (this.stage === 'waiting_distance') {
      this.stageElapsedSec += dt;
      if (!tooClose) {
        this.okAccumSec += dt;
      } else {
        this.okAccumSec = 0;
      }

      if (
        this.okAccumSec >= REQUIRED_DISTANCE_OK_SEC ||
        this.stageElapsedSec >= MAX_WAIT_DISTANCE_SEC
      ) {
        this.stage = 'waiting_steady';
        this.stageElapsedSec = 0;
        this.okAccumSec = 0;
      }

      return {
        stage: this.stage,
        countdownSeconds: Math.ceil(COUNTDOWN_DURATION_SEC),
        tooClose,
        shouldAccumulateCalibration: false,
        finished: false
      };
    }

    if (this.stage === 'waiting_steady') {
      this.stageElapsedSec += dt;
      if (sample.source !== 'lost' && moveSpeed < STEADY_SPEED_THRESHOLD) {
        this.okAccumSec += dt;
      } else {
        this.okAccumSec = 0;
      }

      if (this.okAccumSec >= REQUIRED_STEADY_SEC || this.stageElapsedSec >= MAX_WAIT_STEADY_SEC) {
        this.stage = 'countdown';
        this.stageElapsedSec = 0;
        this.okAccumSec = 0;
        this.countdownSec = COUNTDOWN_DURATION_SEC;
      }

      return {
        stage: this.stage,
        countdownSeconds: Math.ceil(COUNTDOWN_DURATION_SEC),
        tooClose,
        shouldAccumulateCalibration: false,
        finished: false
      };
    }

    if (this.stage === 'countdown') {
      this.countdownSec = Math.max(0, this.countdownSec - dt);
      const shouldAccumulate = this.countdownSec <= 1.0 && sample.source !== 'lost';
      if (this.countdownSec <= 0) {
        this.stage = 'ready';
        return {
          stage: 'ready',
          countdownSeconds: 0,
          tooClose,
          shouldAccumulateCalibration: shouldAccumulate,
          finished: true
        };
      }
      return {
        stage: 'countdown',
        countdownSeconds: Math.max(1, Math.ceil(this.countdownSec)),
        tooClose,
        shouldAccumulateCalibration: shouldAccumulate,
        finished: false
      };
    }

    return {
      stage: 'ready',
      countdownSeconds: 0,
      tooClose,
      shouldAccumulateCalibration: false,
      finished: true
    };
  }
}
