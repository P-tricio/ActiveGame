import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { LaneConfig, PoseLandmark, TrackerStatus, TrackingSample } from '../types';
import { PoseTrackingProcessor } from './poseMath';

const MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const LOCAL_WASM_PATH = '/mediapipe/wasm';

function createInitialSample(): TrackingSample {
  return {
    normX: 0.5,
    rawMirroredX: 0.5,
    source: 'lost',
    isLeaning: false,
    confidence: 0,
    hipY: null,
    hipDropDelta: 0,
    verticalDelta: 0,
    shoulderWidth: 0.2,
    bodyCenterX: 0.5,
    shoulderMidY: null,
    jogCadenceSpm: 0,
    jogIntensity: 0,
    stepTriggered: false,
    overlayPoints: {
      leftHip: null,
      rightHip: null,
      leftShoulder: null,
      rightShoulder: null,
      leftWrist: null,
      rightWrist: null,
      leftKnee: null,
      rightKnee: null,
      activeMid: null
    },
    timestampMs: 0
  };
}

export class PoseTracker {
  private readonly processor: PoseTrackingProcessor;
  private landmarker: PoseLandmarker | null = null;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;

  private status: TrackerStatus = 'idle';
  private errorMessage: string | null = null;
  private running = false;
  private rafId = 0;

  private lastVideoTime = -1;
  private lastInferTimestampMs = 0;
  private latestLandmarks: PoseLandmark[] | null = null;
  private latestSample: TrackingSample = createInitialSample();
  private initPromise: Promise<void> | null = null;

  constructor(initialConfig: LaneConfig) {
    this.processor = new PoseTrackingProcessor(initialConfig);
  }

  getStatus(): TrackerStatus {
    return this.status;
  }

  getErrorMessage(): string | null {
    return this.errorMessage;
  }

  getLatestSample(): TrackingSample {
    return this.latestSample;
  }

  getVideoElement(): HTMLVideoElement | null {
    return this.video;
  }

  getLaneConfig(): LaneConfig {
    return this.processor.getLaneConfig();
  }

  setLaneConfig(config: Partial<LaneConfig>): void {
    this.processor.setLaneConfig(config);
  }

  calibrateNow(recenterLane = false): boolean {
    return this.processor.calibrate(this.latestLandmarks, recenterLane);
  }

  resetCalibrationAccumulator(): void {
    this.processor.resetCalibrationAccumulator();
  }

  accumulateCalibrationNow(): boolean {
    return this.processor.accumulateCalibration(this.latestLandmarks);
  }

  commitCalibrationNow(): boolean {
    return this.processor.commitCalibration(this.latestLandmarks);
  }

  async ensureModelLoaded(): Promise<void> {
    if (this.landmarker) return;
    if (this.initPromise) return this.initPromise;

    this.status = 'loading';
    this.errorMessage = null;

    this.initPromise = (async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_PATH);
        try {
          this.landmarker = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: MODEL_ASSET_URL,
              delegate: 'GPU'
            },
            runningMode: 'VIDEO',
            numPoses: 1,
            minPoseDetectionConfidence: 0.5,
            minPosePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5
          });
        } catch {
          // Fallback automático a CPU si WebGL/GPU no está disponible en el móvil
          this.landmarker = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: MODEL_ASSET_URL,
              delegate: 'CPU'
            },
            runningMode: 'VIDEO',
            numPoses: 1,
            minPoseDetectionConfidence: 0.5,
            minPosePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5
          });
        }
        this.status = 'ready';
      } catch (err) {
        this.status = 'error';
        this.errorMessage =
          err instanceof Error
            ? `No se pudo cargar el modelo de pose: ${err.message}`
            : 'No se pudo cargar el modelo local de pose.';
        this.initPromise = null;
        throw err;
      }
    })();

    return this.initPromise;
  }

  async startCamera(videoEl: HTMLVideoElement): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.status = 'error';
      this.errorMessage = 'Este navegador no soporta acceso a cámara (getUserMedia).';
      throw new Error(this.errorMessage);
    }

    this.video = videoEl;
    await this.ensureModelLoaded();

    if (!this.stream) {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 360 },
            frameRate: { ideal: 30 }
          },
          audio: false
        });
      } catch (err) {
        this.status = 'error';
        this.errorMessage =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Permiso de cámara denegado. Actívalo o usa el modo ratón/táctil.'
            : 'No se encontró cámara frontal disponible.';
        throw err;
      }
    }

    if (videoEl.srcObject !== this.stream) {
      videoEl.srcObject = this.stream;
    }

    await videoEl.play();
    this.startLoop();
  }

  private startLoop(): void {
    if (this.running) return;
    this.running = true;

    const tick = () => {
      if (!this.running) return;
      this.stepInference();
      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private stepInference(): void {
    const video = this.video;
    const landmarker = this.landmarker;
    if (!video || !landmarker) return;
    if (video.readyState < 2 || video.videoWidth === 0) return;

    // Evita re-procesar el mismo fotograma de vídeo
    if (video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = video.currentTime;

    const nowMs = performance.now();
    // MediaPipe exige timestamps estrictamente crecientes
    const safeTimestampMs =
      nowMs > this.lastInferTimestampMs ? nowMs : this.lastInferTimestampMs + 1;
    this.lastInferTimestampMs = safeTimestampMs;

    const result = landmarker.detectForVideo(video, safeTimestampMs);
    const landmarks = result.landmarks?.[0] ?? null;
    this.latestLandmarks = landmarks;
    this.latestSample = this.processor.process(landmarks, safeTimestampMs);
  }

  stopCamera(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
    }
    this.lastVideoTime = -1;
    this.processor.reset();
    this.latestSample = createInitialSample();
  }
}
