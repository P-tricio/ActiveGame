import { SoundEngine } from '../audio/soundEngine';
import { BalloonEngine } from '../game/balloonEngine';
import { BalloonRenderer } from '../game/balloonRenderer';
import { ArkanoidEngine } from '../game/engine';
import { KeeperEngine } from '../game/keeperEngine';
import { KeeperRenderer } from '../game/keeperRenderer';
import { PongEngine } from '../game/pongEngine';
import { PongRenderer } from '../game/pongRenderer';
import { GameRenderer, type CameraBackgroundOverlay } from '../game/renderer';
import { RunJumpEngine } from '../game/runJumpEngine';
import { RunJumpRenderer } from '../game/runJumpRenderer';
import { SpriteAtlas } from '../game/spriteAtlas';
import { TetrisEngine } from '../game/tetrisEngine';
import { TetrisRenderer } from '../game/tetrisRenderer';
import { formatCountdown, formatDurationLabel } from '../game/timeFormat';
import { PUBLIC_APP_URL, normalizeRoomCode, type NetMessage } from '../net/protocol';
import { PongRematchCoordinator } from '../net/rematchState';
import type { PongNetSession } from '../net/transport';
import { encodeSensorSample, type SensorCommandMsg, type TvStateMsg } from '../net/tvProtocol';
import type { PhoneSensorSession, TvHostSession } from '../net/tvTransport';
import {
  getHighScore,
  loadDailyActivity,
  loadSettings,
  recordCompletedSession,
  saveSettings,
  updateHighScore
} from '../storage/persistence';
import { PoseTracker } from '../tracking/poseTracker';
import { StepBackCalibrationGate } from '../tracking/stepBackGate';
import type {
  ControlMode,
  DailyActivity,
  GameDurationSec,
  GameModeId,
  GamePhase,
  GameSettings,
  KeeperGoalSize,
  LaneConfig,
  PongRole,
  TrackingSample
} from '../types';
import { renderCalibrationPreview } from './calibrationOverlay';

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Elemento DOM faltante: #${id}`);
  return el as T;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class AppController {
  private settings: GameSettings;
  private dailyActivity: DailyActivity;
  private phase: GamePhase = 'menu';
  private activeControlMode: ControlMode = 'camera';

  private readonly tracker: PoseTracker;
  private readonly sound = new SoundEngine();
  private readonly spriteAtlas = new SpriteAtlas();
  private readonly arkanoidEngine: ArkanoidEngine;
  private readonly arkanoidRenderer: GameRenderer;
  private readonly runJumpEngine: RunJumpEngine;
  private readonly runJumpRenderer: RunJumpRenderer;
  private readonly tetrisEngine: TetrisEngine;
  private readonly tetrisRenderer: TetrisRenderer;
  private readonly pongEngine: PongEngine;
  private readonly pongRenderer: PongRenderer;
  private readonly keeperEngine: KeeperEngine;
  private readonly keeperRenderer: KeeperRenderer;
  private readonly balloonEngine: BalloonEngine;
  private readonly balloonRenderer: BalloonRenderer;

  private readonly videoEl = getEl<HTMLVideoElement>('camera-video');
  private readonly tvRemoteVideoEl = getEl<HTMLVideoElement>('tv-remote-video');
  private readonly gameCanvas = getEl<HTMLCanvasElement>('game-canvas');
  private readonly calibrationCanvas = getEl<HTMLCanvasElement>('calibration-canvas');
  private readonly calibrateCanvas = getEl<HTMLCanvasElement>('calibrate-canvas');
  private readonly countdownCanvas = getEl<HTMLCanvasElement>('countdown-canvas');

  private readonly menuScreen = getEl<HTMLElement>('menu-screen');
  private readonly bootLoader = getEl<HTMLElement>('boot-loader');
  private readonly pongLobbyScreen = getEl<HTMLElement>('pong-lobby-screen');
  private readonly tvLobbyScreen = getEl<HTMLElement>('tv-lobby-screen');
  private readonly sensorScreen = getEl<HTMLElement>('sensor-screen');
  private readonly calibrateScreen = getEl<HTMLElement>('calibrate-screen');
  private readonly countdownScreen = getEl<HTMLElement>('countdown-screen');
  private readonly pauseScreen = getEl<HTMLElement>('pause-screen');
  private readonly summaryScreen = getEl<HTMLElement>('summary-screen');
  private readonly hudControls = getEl<HTMLElement>('hud-controls');
  private readonly runJumpHud = getEl<HTMLElement>('runjump-hud');
  private readonly runJumpDemoControls = getEl<HTMLElement>('runjump-demo-controls');
  private readonly orientationGate = getEl<HTMLElement>('orientation-gate');

  private readonly btnMenuTv = getEl<HTMLButtonElement>('btn-menu-tv');
  private readonly tvMenuBar = getEl<HTMLElement>('tv-menu-bar');
  private readonly tvMenuStatus = getEl<HTMLElement>('tv-menu-status');
  private readonly btnTvShowQr = getEl<HTMLButtonElement>('btn-tv-show-qr');
  private readonly btnTvExit = getEl<HTMLButtonElement>('btn-tv-exit');
  private readonly tvLobbyLoader = getEl<HTMLElement>('tv-lobby-loader');
  private readonly tvLobbyLoaderText = getEl<HTMLElement>('tv-lobby-loader-text');
  private readonly tvLobbyReady = getEl<HTMLElement>('tv-lobby-ready');
  private readonly tvQrCanvas = getEl<HTMLCanvasElement>('tv-qr-canvas');
  private readonly tvRoomCodeDisplay = getEl<HTMLElement>('tv-room-code-display');
  private readonly btnTvCopyLink = getEl<HTMLButtonElement>('btn-tv-copy-link');
  private readonly tvSlotP1 = getEl<HTMLElement>('tv-slot-p1');
  private readonly tvSlotP2 = getEl<HTMLElement>('tv-slot-p2');
  private readonly tvConnectStatus = getEl<HTMLElement>('tv-connect-status');
  private readonly tvConnectBars = getEl<HTMLElement>('tv-connect-bars');
  private readonly tvConnectText = getEl<HTMLElement>('tv-connect-text');
  private readonly btnTvContinue = getEl<HTMLButtonElement>('btn-tv-continue');
  private readonly btnTvLobbyCancel = getEl<HTMLButtonElement>('btn-tv-lobby-cancel');
  private readonly tvLobbyError = getEl<HTMLElement>('tv-lobby-error');

  private readonly sensorSlotBadge = getEl<HTMLElement>('sensor-slot-badge');
  private readonly sensorNetBadge = getEl<HTMLElement>('sensor-net-badge');
  private readonly sensorCanvas = getEl<HTMLCanvasElement>('sensor-canvas');
  private readonly sensorLoader = getEl<HTMLElement>('sensor-loader');
  private readonly sensorLoaderText = getEl<HTMLElement>('sensor-loader-text');
  private readonly sensorTvStatus = getEl<HTMLElement>('sensor-tv-status');
  private readonly sensorLaneSlider = getEl<HTMLInputElement>('sensor-lane-slider');
  private readonly sensorLaneValue = getEl<HTMLElement>('sensor-lane-value');
  private readonly btnSensorRecenter = getEl<HTMLButtonElement>('btn-sensor-recenter');
  private readonly sensorModeButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#sensor-remote-controls [data-tv-mode]')
  );
  private readonly btnSensorStart = getEl<HTMLButtonElement>('btn-sensor-start');
  private readonly btnSensorPause = getEl<HTMLButtonElement>('btn-sensor-pause');
  private readonly btnSensorMenu = getEl<HTMLButtonElement>('btn-sensor-menu');
  private readonly btnSensorDisconnect = getEl<HTMLButtonElement>('btn-sensor-disconnect');

  private readonly pongLobbySetup = getEl<HTMLElement>('pong-lobby-setup');
  private readonly pongLobbyWaiting = getEl<HTMLElement>('pong-lobby-waiting');
  private readonly pongLobbyLoader = getEl<HTMLElement>('pong-lobby-loader');
  private readonly pongLobbyLoaderText = getEl<HTMLElement>('pong-lobby-loader-text');
  private readonly cameraLoader = getEl<HTMLElement>('camera-loader');
  private readonly cameraLoaderText = getEl<HTMLElement>('camera-loader-text');
  private readonly pongQrCanvas = getEl<HTMLCanvasElement>('pong-qr-canvas');
  private readonly pongRoomCodeDisplay = getEl<HTMLElement>('pong-room-code-display');
  private readonly pongLobbyStatus = getEl<HTMLElement>('pong-lobby-status');
  private readonly pongLobbyError = getEl<HTMLElement>('pong-lobby-error');
  private readonly inputRoomCode = getEl<HTMLInputElement>('input-room-code');
  private readonly btnCopyRoomLink = getEl<HTMLButtonElement>('btn-copy-room-link');
  private readonly btnPongCreate = getEl<HTMLButtonElement>('btn-pong-create');
  private readonly btnPongJoin = getEl<HTMLButtonElement>('btn-pong-join');

  private readonly rjScoreEl = getEl<HTMLElement>('rj-score');
  private readonly rjComboEl = getEl<HTMLElement>('rj-combo');
  private readonly rjTimerEl = getEl<HTMLElement>('rj-timer');
  private readonly rjJogSpmEl = getEl<HTMLElement>('rj-jog-spm');
  private readonly rjJogFillEl = getEl<HTMLElement>('rj-jog-fill');
  private readonly rjShieldBadge = getEl<HTMLElement>('rj-shield-badge');
  private readonly rjFeedbackToast = getEl<HTMLElement>('rj-feedback-toast');

  private readonly brandSubtitle = getEl<HTMLElement>('brand-subtitle');
  private readonly speedSettingLabel = getEl<HTMLElement>('speed-setting-label');
  private readonly trackerBadge = getEl<HTMLElement>('tracker-badge');
  private readonly offlineBadge = getEl<HTMLElement>('offline-badge');
  private readonly dailySummaryBar = getEl<HTMLElement>('daily-summary-bar');
  private readonly menuError = getEl<HTMLElement>('menu-error');

  private readonly btnModeArkanoid = getEl<HTMLButtonElement>('btn-mode-arkanoid');
  private readonly btnModeRunJump = getEl<HTMLButtonElement>('btn-mode-runjump');
  private readonly btnModeTetris = getEl<HTMLButtonElement>('btn-mode-tetris');
  private readonly btnModePong = getEl<HTMLButtonElement>('btn-mode-pong');
  private readonly btnModeKeeper = getEl<HTMLButtonElement>('btn-mode-keeper');
  private readonly btnModeBalloon = getEl<HTMLButtonElement>('btn-mode-balloon');
  private readonly btnRjLeft = getEl<HTMLButtonElement>('btn-rj-left');
  private readonly btnRjJump = getEl<HTMLButtonElement>('btn-rj-jump');
  private readonly btnRjDuck = getEl<HTMLButtonElement>('btn-rj-duck');
  private readonly btnRjRight = getEl<HTMLButtonElement>('btn-rj-right');
  private readonly laneWidthSlider = getEl<HTMLInputElement>('lane-width-slider');
  private readonly laneWidthValue = getEl<HTMLElement>('lane-width-value');
  private readonly ballSpeedSlider = getEl<HTMLInputElement>('ball-speed-slider');
  private readonly ballSpeedValue = getEl<HTMLElement>('ball-speed-value');
  private readonly camOpacitySlider = getEl<HTMLInputElement>('cam-opacity-slider');
  private readonly camOpacityValue = getEl<HTMLElement>('cam-opacity-value');
  private readonly highScoreHint = getEl<HTMLElement>('high-score-hint');

  private readonly pauseSpeedSlider = getEl<HTMLInputElement>('pause-speed-slider');
  private readonly pauseSpeedLabel = getEl<HTMLElement>('pause-speed-label');
  private readonly pauseSpeedValue = getEl<HTMLElement>('pause-speed-value');
  private readonly pauseLaneSlider = getEl<HTMLInputElement>('pause-lane-slider');
  private readonly pauseLaneValue = getEl<HTMLElement>('pause-lane-value');
  private readonly pauseOpacitySlider = getEl<HTMLInputElement>('pause-opacity-slider');
  private readonly pauseOpacityValue = getEl<HTMLElement>('pause-opacity-value');

  private readonly durationButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#duration-group [data-duration]')
  );
  private readonly keeperGoalRow = getEl<HTMLElement>('keeper-goal-row');
  private readonly pauseKeeperGoalRow = getEl<HTMLElement>('pause-keeper-goal-row');
  private readonly keeperGoalButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#keeper-goal-group [data-goal-size]')
  );
  private readonly pauseKeeperGoalButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#pause-keeper-goal-row [data-pause-goal-size]')
  );
  private readonly btnMenuMute = getEl<HTMLButtonElement>('btn-menu-mute');
  private readonly btnHudMute = getEl<HTMLButtonElement>('btn-hud-mute');
  private readonly btnMenuFullscreen = getEl<HTMLButtonElement>('btn-menu-fullscreen');
  private readonly btnHudFullscreen = getEl<HTMLButtonElement>('btn-hud-fullscreen');
  private readonly btnPlayCamera = getEl<HTMLButtonElement>('btn-play-camera');

  private readonly calibrateStepPill = getEl<HTMLElement>('calibrate-step-pill');
  private readonly calibrateTimerEl = getEl<HTMLElement>('calibrate-timer');
  private readonly calibrateInstruction = getEl<HTMLElement>('calibrate-instruction');

  private readonly countdownStatusPill = getEl<HTMLElement>('countdown-status-pill');
  private readonly countdownNumber = getEl<HTMLElement>('countdown-number');
  private readonly countdownSubtitle = getEl<HTMLElement>('countdown-subtitle');
  private readonly btnSkipStepBack = getEl<HTMLButtonElement>('btn-skip-stepback');

  private readonly summaryScore = getEl<HTMLElement>('summary-score');
  private readonly recordBadge = getEl<HTMLElement>('record-badge');
  private readonly labelStat1 = getEl<HTMLElement>('label-stat-1');
  private readonly labelStat2 = getEl<HTMLElement>('label-stat-2');
  private readonly labelStat3 = getEl<HTMLElement>('label-stat-3');
  private readonly labelStat4 = getEl<HTMLElement>('label-stat-4');
  private readonly labelStat5 = getEl<HTMLElement>('label-stat-5');
  private readonly labelStat6 = getEl<HTMLElement>('label-stat-6');
  private readonly statCrossings = getEl<HTMLElement>('stat-crossings');
  private readonly statDistance = getEl<HTMLElement>('stat-distance');
  private readonly statDashes = getEl<HTMLElement>('stat-dashes');
  private readonly statSquats = getEl<HTMLElement>('stat-squats');
  private readonly statCombo = getEl<HTMLElement>('stat-combo');
  private readonly statBricks = getEl<HTMLElement>('stat-bricks');
  private readonly summaryDailyNote = getEl<HTMLElement>('summary-daily-note');
  private readonly summaryRematchStatus = getEl<HTMLElement>('summary-rematch-status');
  private readonly btnReplay = getEl<HTMLButtonElement>('btn-replay');

  private readonly stepBackGate = new StepBackCalibrationGate();
  private demoNormX = 0.5;
  private demoNormY = 0.48;
  private demoBalloonKickTimer = 0;
  private lastTvModeSeen: GameModeId = 'arkanoid';
  private keysPressed = new Set<string>();
  private lastCountdownBeep = 4;

  private calibStep: 'step_back' | 'left' | 'right' = 'step_back';
  private calibRemainingSec = 3.2;
  private calibStepBackOkSec = 0;
  private calibSamplesLeft: number[] = [];
  private calibSamplesRight: number[] = [];

  private pongNet: PongNetSession | null = null;
  private pongMatchRole: PongRole = 'solo_ai';
  private readonly pongRematch = new PongRematchCoordinator();
  private pongStartAtServerMs = 0;
  private pongGuestInputSeq = 0;
  private pongLastSnapSentMs = 0;
  private pongLastInputSentMs = 0;

  private tvHost: TvHostSession | null = null;
  private phoneSensor: PhoneSensorSession | null = null;
  private sensorSeq = 0;
  private sensorLastSendMs = 0;
  private sensorLatchedStep = false;
  private lastTvPhaseSeen: GamePhase = 'menu';

  private rafId = 0;
  private lastFrameMs = 0;
  private cameraReady = false;
  private tvRemoteVideoReady = false;
  private cameraInitPromise: Promise<boolean> | null = null;
  private lastCameraError: string | null = null;
  private ignoreOrientation = false;
  private wakeLock: WakeLockSentinel | null = null;

  constructor() {
    this.settings = loadSettings();
    this.dailyActivity = loadDailyActivity();
    this.sound.setMuted(this.settings.muted);
    this.tracker = new PoseTracker({
      laneWidth: this.settings.laneWidth,
      laneCenter: this.settings.laneCenter
    });

    this.arkanoidEngine = new ArkanoidEngine({
      onPaddleHit: () => this.sound.playPaddleHit(),
      onWallHit: () => this.sound.playWallHit(),
      onBrickBreak: (combo, isEdgeBonus) => this.sound.playBrickBreak(combo, isEdgeBonus),
      onBrickArmorHit: () => this.sound.playArmorHit(),
      onWaveClear: () => this.sound.playWaveClear(),
      onMiss: () => this.sound.playMiss(),
      onCountdownTick: () => this.sound.playCountdownBeep(false),
      onDashStrike: () => this.sound.playDashStrike(),
      onPowerActivate: () => this.sound.playPowerActivate(),
      onBallLaunch: () => this.sound.playPaddleHit()
    });

    this.runJumpEngine = new RunJumpEngine({
      onDodge: (combo) => this.sound.playBrickBreak(combo, false),
      onBoost: (isTurbo) => {
        if (isTurbo) {
          this.sound.playPowerActivate();
          this.runJumpRenderer.triggerBurst(
            this.runJumpEngine.playerX,
            this.runJumpEngine.jumpHeight,
            0xf59e0b
          );
        } else {
          this.sound.playDashStrike();
          this.runJumpRenderer.triggerBurst(
            this.runJumpEngine.playerX,
            this.runJumpEngine.jumpHeight,
            0x22d3ee
          );
        }
      },
      onHit: (absorbed) => {
        if (absorbed) {
          this.sound.playArmorHit();
          this.runJumpRenderer.triggerBurst(
            this.runJumpEngine.playerX,
            this.runJumpEngine.jumpHeight,
            0xfbbf24
          );
        } else {
          this.sound.playMiss();
          this.runJumpRenderer.triggerBurst(
            this.runJumpEngine.playerX,
            this.runJumpEngine.jumpHeight,
            0xef4444
          );
        }
      },
      onJump: () => this.sound.playPaddleHit(),
      onCountdownTick: () => this.sound.playCountdownBeep(false)
    });

    this.tetrisEngine = new TetrisEngine({
      onRotate: () => this.sound.playRotate(),
      onLock: () => this.sound.playPieceLock(),
      onLineClear: (lines, _combo, rows) => {
        this.sound.playLineClear(lines);
        this.tetrisRenderer.triggerLineParticles(rows);
      },
      onTopOutClear: () => this.sound.playMiss(),
      onCountdownTick: () => this.sound.playCountdownBeep(false)
    });

    this.arkanoidRenderer = new GameRenderer(this.gameCanvas, this.spriteAtlas);
    this.runJumpRenderer = new RunJumpRenderer(this.gameCanvas, this.spriteAtlas);
    this.tetrisRenderer = new TetrisRenderer(this.gameCanvas, this.spriteAtlas);

    this.pongEngine = new PongEngine({
      onPaddleHit: (isDash, isFire) => {
        if (isDash || isFire) {
          this.sound.playDashStrike();
        } else {
          this.sound.playPaddleHit();
        }
        if (this.pongMatchRole === 'host' && this.pongNet && this.phase === 'playing') {
          this.sendHostSnapshot(true);
        }
      },
      onWallHit: () => this.sound.playWallHit(),
      onGoal: (scorer) => {
        const myGoal =
          (this.pongMatchRole === 'guest' && scorer === 'guest') ||
          (this.pongMatchRole !== 'guest' && scorer === 'host');
        if (myGoal) {
          this.sound.playWaveClear();
        } else {
          this.sound.playMiss();
        }
        if (this.pongMatchRole === 'host' && this.pongNet && this.phase === 'playing') {
          this.sendHostSnapshot(true);
        }
      },
      onPowerActivate: () => this.sound.playPowerActivate(),
      onCountdownTick: () => this.sound.playCountdownBeep(false)
    });
    this.pongRenderer = new PongRenderer(this.gameCanvas, this.spriteAtlas);
    this.keeperEngine = new KeeperEngine({
      onSave: (combo, isTopCorner, isGolden) => {
        if (isGolden) {
          this.sound.playPowerActivate();
        } else if (isTopCorner) {
          this.sound.playDashStrike();
        } else {
          this.sound.playBrickBreak(combo, false);
        }
      },
      onGoal: () => this.sound.playMiss(),
      onWallMode: () => this.sound.playPowerActivate(),
      onKick: (kind) => {
        if (kind === 'power' || kind === 'golden') {
          this.sound.playPaddleHit();
        } else {
          this.sound.playWallHit();
        }
      },
      onCountdownTick: () => this.sound.playCountdownBeep(false)
    });
    this.keeperRenderer = new KeeperRenderer(this.gameCanvas, this.spriteAtlas);
    this.balloonEngine = new BalloonEngine({
      onTouch: (combo, surface) => {
        if (surface === 'foot') {
          this.sound.playBrickBreak(Math.min(6, combo), true);
        } else {
          this.sound.playPaddleHit();
        }
      },
      onPass: () => this.sound.playDashStrike(),
      onStar: () => this.sound.playPowerActivate(),
      onPop: () => this.sound.playMiss(),
      onNewBalloon: () => this.sound.playWaveClear(),
      onCountdownTick: () => this.sound.playCountdownBeep(false)
    });
    this.balloonRenderer = new BalloonRenderer(this.gameCanvas, this.spriteAtlas);
    void this.spriteAtlas.preload();

    this.bindEvents();
    this.setupFullscreenSupport();
    this.syncSettingsUi();
    this.syncTrackerPoseCount();
    this.syncDailyUi();
    this.checkOrientation();
    this.checkOfflineReady();
    const startup = this.checkUrlParams();
    if (startup === 'normal' || startup === 'room') {
      void this.ensureCameraActive(true);
    }
    this.bootLoader.classList.add('hidden');
    this.startLoop();
  }

  private setupFullscreenSupport(): void {
    const supported = Boolean(document.documentElement.requestFullscreen);
    this.btnMenuFullscreen.classList.toggle('hidden', !supported);
    this.btnHudFullscreen.classList.toggle('hidden', !supported);

    document.addEventListener('fullscreenchange', () => {
      const isFs = Boolean(document.fullscreenElement);
      this.btnMenuFullscreen.textContent = isFs ? 'Salir pantalla' : 'Pantalla completa';
      this.btnHudFullscreen.textContent = isFs ? 'Ventana' : 'Pantalla';
    });
  }

  private async toggleFullscreen(): Promise<void> {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Bloqueado
    }
  }

  private bindEvents(): void {
    const markTvVideoReady = () => {
      this.tvRemoteVideoReady =
        Boolean(this.tvRemoteVideoEl.srcObject) && this.tvRemoteVideoEl.videoWidth > 0;
    };
    this.tvRemoteVideoEl.addEventListener('loadeddata', markTvVideoReady);
    this.tvRemoteVideoEl.addEventListener('playing', markTvVideoReady);
    this.tvRemoteVideoEl.addEventListener('resize', markTvVideoReady);
    this.tvRemoteVideoEl.addEventListener('emptied', () => {
      this.tvRemoteVideoReady = false;
    });

    const setMode = (mode: GameModeId) => {
      this.settings.gameMode = mode;
      saveSettings(this.settings);
      this.syncSettingsUi();
      this.syncTrackerPoseCount();
      this.broadcastCurrentTvState();
    };

    this.btnModeArkanoid.addEventListener('click', () => setMode('arkanoid'));
    this.btnModeRunJump.addEventListener('click', () => setMode('runjump'));
    this.btnModeTetris.addEventListener('click', () => setMode('tetris'));
    this.btnModePong.addEventListener('click', () => setMode('pong'));
    this.btnModeKeeper.addEventListener('click', () => setMode('keeper'));
    this.btnModeBalloon.addEventListener('click', () => setMode('balloon'));

    this.btnMenuTv.addEventListener('click', () => void this.startTvHostMode());
    this.btnTvShowQr.addEventListener('click', () => {
      if (this.tvHost) {
        this.syncTvHostUi();
        this.setPhase('tv_lobby');
      }
    });
    this.btnTvExit.addEventListener('click', () => {
      this.closeTvHostSession();
      this.setPhase('menu');
      void this.ensureCameraActive(true);
    });
    this.btnTvContinue.addEventListener('click', () => this.setPhase('menu'));
    this.btnTvLobbyCancel.addEventListener('click', () => {
      this.closeTvHostSession();
      this.setPhase('menu');
      void this.ensureCameraActive(true);
    });
    this.btnTvCopyLink.addEventListener('click', async () => {
      const code = this.tvHost?.getRoomCode() || '';
      if (!code) return;
      const url = `${PUBLIC_APP_URL}/?sensor=${code}`;
      try {
        await navigator.clipboard.writeText(url);
        this.btnTvCopyLink.textContent = '¡Enlace copiado!';
        setTimeout(() => {
          this.btnTvCopyLink.textContent = 'Copiar enlace';
        }, 1800);
      } catch {
        this.tvLobbyError.textContent = url;
        this.tvLobbyError.classList.remove('hidden');
      }
    });

    this.sensorLaneSlider.addEventListener('input', () => updateLaneWidth(this.sensorLaneSlider.value));
    this.btnSensorRecenter.addEventListener('click', () => {
      const ok = this.tracker.calibrateNow(true);
      if (ok) {
        this.settings.laneCenter = this.tracker.getLaneConfig().laneCenter;
        saveSettings(this.settings);
      }
    });
    for (const btn of this.sensorModeButtons) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.tvMode as GameModeId | undefined;
        if (mode) this.phoneSensor?.sendCommand({ kind: 'set_mode', mode });
      });
    }
    this.btnSensorStart.addEventListener('click', () => {
      this.sound.unlock();
      if (this.lastTvPhaseSeen === 'countdown') {
        this.phoneSensor?.sendCommand({ kind: 'skip_stepback' });
      } else if (this.lastTvPhaseSeen === 'summary') {
        this.phoneSensor?.sendCommand({ kind: 'replay' });
      } else if (this.lastTvPhaseSeen === 'paused') {
        this.phoneSensor?.sendCommand({ kind: 'resume' });
      } else {
        this.phoneSensor?.sendCommand({ kind: 'start' });
      }
    });
    this.btnSensorPause.addEventListener('click', () => {
      this.phoneSensor?.sendCommand({
        kind: this.lastTvPhaseSeen === 'paused' ? 'resume' : 'pause'
      });
    });
    this.btnSensorMenu.addEventListener('click', () => {
      this.phoneSensor?.sendCommand({ kind: 'menu' });
    });
    this.btnSensorDisconnect.addEventListener('click', () => {
      this.closePhoneSensor();
      this.setPhase('menu');
      void this.ensureCameraActive(true);
    });

    const updateLaneWidth = (pctValue: string) => {
      const val = Number(pctValue) / 100;
      this.settings.laneWidth = val;
      this.tracker.setLaneConfig({ laneWidth: val });
      saveSettings(this.settings);
      this.syncSettingsUi();
    };

    const updateSpeedScale = (pctValue: string) => {
      const scale = Number(pctValue) / 100;
      if (this.settings.gameMode === 'runjump') {
        this.settings.runJumpSpeedScale = scale;
      } else if (this.settings.gameMode === 'tetris') {
        this.settings.tetrisSpeedScale = scale;
      } else if (this.settings.gameMode === 'pong') {
        this.settings.pongSpeedScale = scale;
      } else if (this.settings.gameMode === 'keeper') {
        this.settings.keeperSpeedScale = scale;
      } else if (this.settings.gameMode === 'balloon') {
        this.settings.balloonSpeedScale = scale;
      } else {
        this.settings.ballSpeedScale = scale;
      }
      if (this.phase === 'paused' || this.phase === 'playing') {
        if (this.settings.gameMode === 'arkanoid') {
          this.arkanoidEngine.setBallSpeedScale(scale);
        } else if (this.settings.gameMode === 'tetris') {
          this.tetrisEngine.setSpeedScale(scale);
        } else if (this.settings.gameMode === 'pong') {
          this.pongEngine.setSpeedScale(scale);
        } else if (this.settings.gameMode === 'keeper') {
          this.keeperEngine.setSpeedScale(scale);
        } else if (this.settings.gameMode === 'balloon') {
          this.balloonEngine.setSpeedScale(scale);
        } else {
          this.runJumpEngine.setSpeedScale(scale);
        }
      }
      saveSettings(this.settings);
      this.syncSettingsUi();
    };

    const updateCamOpacity = (pctValue: string) => {
      this.settings.cameraOpacity = clamp(Number(pctValue) / 100, 0, 1);
      saveSettings(this.settings);
      this.syncSettingsUi();
    };

    this.laneWidthSlider.addEventListener('input', () => updateLaneWidth(this.laneWidthSlider.value));
    this.pauseLaneSlider.addEventListener('input', () => updateLaneWidth(this.pauseLaneSlider.value));

    this.ballSpeedSlider.addEventListener('input', () => updateSpeedScale(this.ballSpeedSlider.value));
    this.pauseSpeedSlider.addEventListener('input', () => updateSpeedScale(this.pauseSpeedSlider.value));

    this.camOpacitySlider.addEventListener('input', () => updateCamOpacity(this.camOpacitySlider.value));
    this.pauseOpacitySlider.addEventListener('input', () =>
      updateCamOpacity(this.pauseOpacitySlider.value)
    );

    const setKeeperGoalSize = (size: KeeperGoalSize) => {
      this.settings.keeperGoalSize = size;
      this.keeperEngine.setGoalSize(size);
      saveSettings(this.settings);
      this.syncSettingsUi();
    };
    for (const btn of this.keeperGoalButtons) {
      btn.addEventListener('click', () => {
        const size = btn.dataset.goalSize as KeeperGoalSize | undefined;
        if (size) setKeeperGoalSize(size);
      });
    }
    for (const btn of this.pauseKeeperGoalButtons) {
      btn.addEventListener('click', () => {
        const size = btn.dataset.pauseGoalSize as KeeperGoalSize | undefined;
        if (size) setKeeperGoalSize(size);
      });
    }

    getEl<HTMLButtonElement>('btn-recenter').addEventListener('click', () => {
      const ok = this.tracker.calibrateNow(true);
      if (ok) {
        this.settings.laneCenter = this.tracker.getLaneConfig().laneCenter;
        saveSettings(this.settings);
      }
    });

    getEl<HTMLButtonElement>('btn-calibrate-steps').addEventListener('click', () => {
      void this.startTwoStepCalibration();
    });

    getEl<HTMLButtonElement>('btn-cancel-calibrate').addEventListener('click', () => {
      this.setPhase('menu');
    });

    this.btnSkipStepBack.addEventListener('click', () => {
      this.stepBackGate.skipWait();
    });

    const toggleMute = () => {
      this.settings.muted = !this.settings.muted;
      this.sound.setMuted(this.settings.muted);
      if (!this.settings.muted) this.sound.unlock();
      saveSettings(this.settings);
      this.syncSettingsUi();
    };

    this.btnMenuMute.addEventListener('click', toggleMute);
    this.btnHudMute.addEventListener('click', toggleMute);

    this.btnMenuFullscreen.addEventListener('click', () => void this.toggleFullscreen());
    this.btnHudFullscreen.addEventListener('click', () => void this.toggleFullscreen());

    const setDuration = (dur: GameDurationSec) => {
      this.settings.durationSec = dur;
      saveSettings(this.settings);
      this.syncSettingsUi();
      this.broadcastCurrentTvState();
    };

    for (const btn of this.durationButtons) {
      btn.addEventListener('click', () => {
        const dur = Number(btn.dataset.duration) as GameDurationSec;
        if (dur > 0) setDuration(dur);
      });
    }

    this.btnPlayCamera.addEventListener('click', () => {
      void this.startWithCamera();
    });

    getEl<HTMLButtonElement>('btn-play-demo').addEventListener('click', () => {
      this.startDemo();
    });

    this.btnRjLeft.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (this.phase !== 'playing') return;
      this.sound.unlock();
      if (this.settings.gameMode === 'runjump') {
        this.runJumpEngine.moveDemoLane(-1);
      } else if (this.settings.gameMode === 'tetris') {
        this.tetrisEngine.moveDemoHorizontal(-1);
      }
    });
    this.btnRjRight.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (this.phase !== 'playing') return;
      this.sound.unlock();
      if (this.settings.gameMode === 'runjump') {
        this.runJumpEngine.moveDemoLane(1);
      } else if (this.settings.gameMode === 'tetris') {
        this.tetrisEngine.moveDemoHorizontal(1);
      }
    });
    this.btnRjJump.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (this.phase !== 'playing') return;
      this.sound.unlock();
      if (this.settings.gameMode === 'runjump') {
        this.runJumpEngine.triggerDemoJump();
      } else if (this.settings.gameMode === 'tetris') {
        this.tetrisEngine.triggerDemoRotate();
      }
    });
    this.btnRjDuck.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (this.phase !== 'playing') return;
      this.sound.unlock();
      if (this.settings.gameMode === 'runjump') {
        this.runJumpEngine.triggerDemoDuck();
      } else if (this.settings.gameMode === 'tetris') {
        this.tetrisEngine.setDemoFastDrop(true);
      }
    });
    const stopTetrisFastDrop = () => {
      if (this.settings.gameMode === 'tetris') {
        this.tetrisEngine.setDemoFastDrop(false);
      }
    };
    this.btnRjDuck.addEventListener('pointerup', stopTetrisFastDrop);
    this.btnRjDuck.addEventListener('pointercancel', stopTetrisFastDrop);
    this.btnRjDuck.addEventListener('pointerleave', stopTetrisFastDrop);

    this.btnPongCreate.addEventListener('click', () => {
      void this.createPongRoom();
    });

    this.btnPongJoin.addEventListener('click', () => {
      void this.joinPongRoom();
    });

    this.inputRoomCode.addEventListener('input', () => {
      this.inputRoomCode.value = normalizeRoomCode(this.inputRoomCode.value);
    });

    this.inputRoomCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        void this.joinPongRoom();
      }
    });

    getEl<HTMLButtonElement>('btn-pong-ai').addEventListener('click', () => {
      this.closePongSession();
      this.pongMatchRole = 'solo_ai';
      void this.launchCameraCountdown();
    });

    getEl<HTMLButtonElement>('btn-pong-back').addEventListener('click', () => {
      this.closePongSession();
      this.setPhase('menu');
    });

    getEl<HTMLButtonElement>('btn-pong-cancel').addEventListener('click', () => {
      this.closePongSession();
      this.openPongLobby();
    });

    this.btnCopyRoomLink.addEventListener('click', async () => {
      const code = this.pongNet?.getRoomCode() || '';
      if (!code) return;
      const url = `${PUBLIC_APP_URL}/?room=${code}`;
      try {
        await navigator.clipboard.writeText(url);
        this.btnCopyRoomLink.textContent = '¡Enlace copiado!';
        setTimeout(() => {
          this.btnCopyRoomLink.textContent = 'Copiar enlace';
        }, 1800);
      } catch {
        this.pongLobbyStatus.textContent = url;
      }
    });

    getEl<HTMLButtonElement>('btn-hud-pause').addEventListener('click', () => {
      if (this.phase === 'playing') {
        if (this.settings.gameMode === 'pong' && this.pongNet) {
          this.pongNet.sendReliable({
            t: 'ev',
            kind: 'pause',
            from: this.pongMatchRole === 'guest' ? 'guest' : 'host'
          });
        }
        this.setPhase('paused');
        void this.releaseWakeLock();
      }
    });

    getEl<HTMLButtonElement>('btn-resume').addEventListener('click', () => {
      if (this.phase === 'paused') {
        this.sound.unlock();
        void this.requestWakeLock();
        if (this.settings.gameMode === 'pong' && this.pongNet) {
          this.pongNet.sendReliable({
            t: 'ev',
            kind: 'resume',
            from: this.pongMatchRole === 'guest' ? 'guest' : 'host'
          });
        }
        this.setPhase('playing');
      }
    });

    getEl<HTMLButtonElement>('btn-quit-menu').addEventListener('click', () => {
      this.closePongSession();
      void this.releaseWakeLock();
      this.setPhase('menu');
    });

    this.btnReplay.addEventListener('click', () => {
      this.sound.unlock();
      if (this.settings.gameMode === 'pong') {
        if (this.activeControlMode === 'demo') {
          this.startDemo();
        } else if (this.pongMatchRole === 'solo_ai') {
          void this.launchCameraCountdown();
        } else if (
          this.pongNet &&
          !this.pongRematch.peerLeft &&
          this.pongNet.getMode() !== 'peer_lost' &&
          this.pongNet.getMode() !== 'disconnected'
        ) {
          const res = this.pongRematch.requestLocalRematch();
          this.pongNet.sendReliable({
            t: 'ev',
            kind: 'rematch',
            from: this.pongMatchRole === 'guest' ? 'guest' : 'host',
            matchId: res.requestedMatchId
          });
          if (res.shouldStartRematch) {
            this.enterPongCountdown(this.pongMatchRole === 'guest' ? 'guest' : 'host');
          } else {
            this.syncSummaryRematchUi();
          }
        } else {
          this.closePongSession();
          this.openPongLobby();
        }
        return;
      }
      if (this.activeControlMode === 'camera') {
        void this.startWithCamera();
      } else {
        this.startDemo();
      }
    });

    getEl<HTMLButtonElement>('btn-summary-menu').addEventListener('click', () => {
      this.closePongSession();
      this.setPhase('menu');
    });

    getEl<HTMLButtonElement>('btn-ignore-orientation').addEventListener('click', () => {
      this.ignoreOrientation = true;
      this.orientationGate.classList.add('hidden');
    });

    const updatePointer = (clientX: number, clientY: number) => {
      if (
        this.activeControlMode !== 'demo' ||
        (this.settings.gameMode !== 'arkanoid' &&
          this.settings.gameMode !== 'pong' &&
          this.settings.gameMode !== 'keeper' &&
          this.settings.gameMode !== 'balloon')
      ) {
        return;
      }
      const rect = this.gameCanvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      this.demoNormX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      if (
        (this.settings.gameMode === 'keeper' || this.settings.gameMode === 'balloon') &&
        rect.height > 0
      ) {
        this.demoNormY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      }
    };

    this.gameCanvas.addEventListener('pointermove', (e) => updatePointer(e.clientX, e.clientY));
    this.gameCanvas.addEventListener('pointerdown', (e) => {
      updatePointer(e.clientX, e.clientY);
      if (this.phase === 'playing' && this.activeControlMode === 'demo') {
        if (this.settings.gameMode === 'arkanoid' && this.arkanoidEngine.respawnTimer > 0) {
          this.sound.unlock();
          this.arkanoidEngine.triggerServe();
        } else if (this.settings.gameMode === 'balloon') {
          this.sound.unlock();
          this.demoBalloonKickTimer = 0.14;
        }
      }
    });

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        k === 'a' ||
        k === 'd' ||
        k === 'w' ||
        k === 's'
      ) {
        this.keysPressed.add(k);
      }

      if (this.phase !== 'playing' || this.activeControlMode !== 'demo') return;

      if (this.settings.gameMode === 'arkanoid') {
        if (e.key === 'ArrowUp' || k === 'w') {
          if (this.arkanoidEngine.respawnTimer > 0) {
            e.preventDefault();
            this.arkanoidEngine.triggerServe();
          }
        } else if (e.code === 'Space') {
          e.preventDefault();
          if (this.arkanoidEngine.respawnTimer > 0) {
            this.arkanoidEngine.triggerServe();
          } else {
            this.arkanoidEngine.triggerPower();
          }
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          this.arkanoidEngine.triggerPower();
        }
      } else if (this.settings.gameMode === 'pong') {
        if (e.code === 'Space' || e.key === 'ArrowDown') {
          e.preventDefault();
          this.pongEngine.updateHostInput(this.demoNormX, 0.12);
        }
      } else if (this.settings.gameMode === 'tetris') {
        if (e.key === 'ArrowUp' || k === 'w' || e.code === 'Space') {
          e.preventDefault();
          this.tetrisEngine.triggerDemoRotate();
        } else if (e.key === 'ArrowDown' || k === 's') {
          e.preventDefault();
          this.tetrisEngine.setDemoFastDrop(true);
        } else if (e.key === 'ArrowLeft' || k === 'a') {
          this.tetrisEngine.moveDemoHorizontal(-1);
        } else if (e.key === 'ArrowRight' || k === 'd') {
          this.tetrisEngine.moveDemoHorizontal(1);
        }
      } else {
        if (e.key === 'ArrowUp' || k === 'w' || e.code === 'Space') {
          e.preventDefault();
          this.runJumpEngine.triggerDemoJump();
        } else if (e.key === 'ArrowDown' || k === 's') {
          e.preventDefault();
          this.runJumpEngine.triggerDemoDuck();
        } else if (e.key === 'ArrowLeft' || k === 'a') {
          this.runJumpEngine.moveDemoLane(-1);
        } else if (e.key === 'ArrowRight' || k === 'd') {
          this.runJumpEngine.moveDemoLane(1);
        }
      }
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      this.keysPressed.delete(k);
      if (this.settings.gameMode === 'tetris' && (e.key === 'ArrowDown' || k === 's')) {
        this.tetrisEngine.setDemoFastDrop(false);
      }
    });

    window.addEventListener('resize', () => this.checkOrientation());
    window.addEventListener('orientationchange', () => this.checkOrientation());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.phase === 'playing') {
        this.setPhase('paused');
        void this.releaseWakeLock();
      }
    });
  }

  private async ensureCameraActive(silent = false): Promise<boolean> {
    if (this.cameraReady) return true;
    if (this.cameraInitPromise) {
      const ok = await this.cameraInitPromise;
      if (!ok && !silent) {
        this.menuError.textContent =
          this.lastCameraError ?? 'No se pudo iniciar la cámara. Usa modo ratón/táctil.';
        this.menuError.classList.remove('hidden');
      }
      return ok;
    }

    this.menuError.classList.add('hidden');
    this.lastCameraError = null;
    this.btnPlayCamera.disabled = true;
    this.btnPlayCamera.textContent = 'Cargando cámara…';
    this.cameraLoaderText.textContent = 'ACTIVANDO CÁMARA Y VISIÓN LOCAL…';
    this.cameraLoader.classList.remove('hidden');
    this.updateBadge('Activando cámara…', 'badge-neutral');

    this.cameraInitPromise = (async () => {
      try {
        await this.tracker.startCamera(this.videoEl);
        this.cameraReady = true;
        return true;
      } catch (err) {
        this.cameraReady = false;
        const msg =
          err instanceof Error
            ? err.message
            : 'No se pudo iniciar la cámara. Usa modo ratón/táctil.';
        this.lastCameraError = msg;
        if (!silent) {
          this.menuError.textContent = msg;
          this.menuError.classList.remove('hidden');
          this.updateBadge('Cámara no disponible', 'badge-error');
        } else {
          this.updateBadge('Cámara no disponible · Usa modo táctil', 'badge-warn');
        }
        return false;
      } finally {
        this.cameraLoader.classList.add('hidden');
        this.btnPlayCamera.disabled = false;
        this.btnPlayCamera.textContent = 'JUGAR CON CÁMARA';
        this.cameraInitPromise = null;
      }
    })();

    return this.cameraInitPromise;
  }

  private async startTwoStepCalibration(): Promise<void> {
    this.sound.unlock();
    const ok = await this.ensureCameraActive();
    if (!ok) return;

    this.calibStep = 'step_back';
    this.calibRemainingSec = 4.0;
    this.calibStepBackOkSec = 0;
    this.calibSamplesLeft = [];
    this.calibSamplesRight = [];
    this.calibrateStepPill.textContent = 'PREPARACIÓN';
    this.calibrateInstruction.textContent = 'Aléjate a tu distancia de juego (~2 m)';
    this.calibrateTimerEl.textContent = '…';
    this.setPhase('calibrating');
  }

  private getPrimaryTrackingSample(): TrackingSample {
    if (this.tvHost) {
      return this.tvHost.getLatestSample('p1');
    }
    return this.tracker.getLatestSample();
  }

  private async startWithCamera(): Promise<void> {
    this.sound.unlock();
    if (this.tvHost) {
      if (!this.tvHost.isSlotConnected('p1')) {
        this.menuError.textContent =
          'Conecta al menos el móvil sensor J1 (QR / J2) antes de iniciar en TV.';
        this.menuError.classList.remove('hidden');
        this.syncTvHostUi();
        this.setPhase('tv_lobby');
        return;
      }
      this.closePongSession();
      if (this.settings.gameMode === 'pong') {
        this.pongMatchRole = this.tvHost.isSlotConnected('p2') ? 'host' : 'solo_ai';
      }
      await this.launchTvCountdown();
      return;
    }

    if (this.settings.gameMode === 'pong') {
      this.openPongLobby();
      return;
    }
    this.closePongSession();
    await this.launchCameraCountdown();
  }

  private async launchTvCountdown(): Promise<void> {
    this.activeControlMode = 'camera';
    this.settings.controlMode = 'camera';
    saveSettings(this.settings);

    this.stepBackGate.reset();
    this.pongStartAtServerMs = 0;
    this.lastCountdownBeep = 4;
    this.countdownStatusPill.textContent = 'ALÉJATE DEL SENSOR';
    this.countdownStatusPill.className = 'step-pill pill-warn';
    this.countdownNumber.textContent = '…';
    this.countdownSubtitle.textContent =
      'Colócate frente a tu móvil (~2 m) viendo el juego en la pantalla grande';
    this.btnSkipStepBack.classList.remove('hidden');
    this.setPhase('countdown');
    void this.requestWakeLock();
  }

  private async launchCameraCountdown(): Promise<void> {
    const ok = await this.ensureCameraActive();
    if (!ok) return;

    this.activeControlMode = 'camera';
    this.settings.controlMode = 'camera';
    saveSettings(this.settings);

    this.stepBackGate.reset();
    this.tracker.resetCalibrationAccumulator();
    this.pongStartAtServerMs = 0;
    this.lastCountdownBeep = 4;
    this.countdownStatusPill.textContent = 'ALÉJATE DEL MÓVIL';
    this.countdownStatusPill.className = 'step-pill pill-warn';
    this.countdownNumber.textContent = '…';
    this.countdownSubtitle.textContent =
      'Da un paso atrás (~2 m) hasta ver tu cuerpo completo en pantalla';
    this.btnSkipStepBack.classList.remove('hidden');
    this.setPhase('countdown');
    void this.requestWakeLock();
  }

  private checkUrlParams(): 'tv' | 'sensor' | 'room' | 'normal' {
    try {
      const params = new URLSearchParams(window.location.search);
      const sensorCode = normalizeRoomCode(params.get('sensor') ?? '');
      if (sensorCode.length === 4) {
        void this.joinAsPhoneSensor(sensorCode);
        return 'sensor';
      }
      if (params.has('tv')) {
        void this.startTvHostMode();
        return 'tv';
      }
      const code = normalizeRoomCode(params.get('room') ?? '');
      if (code.length === 4) {
        this.settings.gameMode = 'pong';
        saveSettings(this.settings);
        this.syncSettingsUi();
        this.inputRoomCode.value = code;
        this.openPongLobby();
        return 'room';
      }
    } catch {
      // Ignorar URL inválida
    }
    return 'normal';
  }

  private async startTvHostMode(): Promise<void> {
    this.sound.unlock();
    this.closePongSession();
    this.closePhoneSensor();
    this.closeTvHostSession();

    this.tvLobbyError.classList.add('hidden');
    this.tvLobbyLoaderText.textContent = 'CARGANDO MÓDULO TV…';
    this.tvLobbyLoader.classList.remove('hidden');
    this.tvLobbyReady.classList.add('hidden');
    this.setPhase('tv_lobby');

    try {
      const [{ TvHostSession: TvHostSessionClass }, qrMod] = await Promise.all([
        import('../net/tvTransport'),
        import('qrcode')
      ]);
      this.tvLobbyLoaderText.textContent = 'CREANDO SALA EN SERVIDOR…';
      const host = new TvHostSessionClass({
        onCommand: (cmd) => this.handleTvSensorCommand(cmd),
        onSlotsChange: () => {
          this.syncTvHostUi();
          this.broadcastCurrentTvState();
        },
        onRemoteVideoStream: (stream) => this.setTvRemoteVideoStream(stream)
      });
      this.tvHost = host;
      const code = await host.createTvRoom();
      this.tvLobbyLoaderText.textContent = 'GENERANDO CÓDIGO QR…';
      const url = `${PUBLIC_APP_URL}/?sensor=${code}`;
      this.tvRoomCodeDisplay.textContent = code;
      await qrMod.default.toCanvas(this.tvQrCanvas, url, {
        width: 180,
        margin: 1,
        color: { dark: '#070b14', light: '#ffffff' }
      });

      this.tvLobbyLoader.classList.add('hidden');
      this.tvLobbyReady.classList.remove('hidden');
      this.syncTvHostUi();
      this.broadcastCurrentTvState();
    } catch (err) {
      this.closeTvHostSession();
      this.tvLobbyLoader.classList.add('hidden');
      this.tvLobbyError.textContent =
        err instanceof Error ? err.message : 'No se pudo iniciar el Modo TV.';
      this.tvLobbyError.classList.remove('hidden');
    }
  }

  private setTvRemoteVideoStream(stream: MediaStream | null): void {
    this.tvRemoteVideoReady = false;
    if (!stream) {
      this.tvRemoteVideoEl.srcObject = null;
      return;
    }
    this.tvRemoteVideoEl.srcObject = stream;
    void this.tvRemoteVideoEl.play().catch(() => undefined);
  }

  private getActiveVideoSource(): {
    video: HTMLVideoElement | null;
    ready: boolean;
    lane: LaneConfig;
  } {
    if (this.tvHost) {
      const ready =
        this.tvRemoteVideoReady &&
        this.tvRemoteVideoEl.readyState >= 2 &&
        this.tvRemoteVideoEl.videoWidth > 0;
      return {
        video: ready ? this.tvRemoteVideoEl : null,
        ready,
        lane: this.tvHost.getSlotLaneConfig('p1')
      };
    }
    return {
      video: this.videoEl,
      ready: this.cameraReady,
      lane: this.tracker.getLaneConfig()
    };
  }

  private closeTvHostSession(): void {
    this.tvHost?.close();
    this.tvHost = null;
    this.setTvRemoteVideoStream(null);
    this.syncTvHostUi();
  }

  private syncTvHostUi(): void {
    const active = this.tvHost !== null;
    this.tvMenuBar.classList.toggle('hidden', !active);
    this.btnMenuTv.textContent = active ? 'TV activa' : 'Modo TV';
    if (!active || !this.tvHost) return;

    const code = this.tvHost.getRoomCode() || '----';
    const p1Status = this.tvHost.getSlotStatus('p1');
    const p2Status = this.tvHost.getSlotStatus('p2');
    const p1Label = p1Status === 'ready' ? 'OK' : p1Status === 'offline' ? '…' : 'CARGANDO';
    const p2Label = p2Status === 'ready' ? ' · J2 OK' : p2Status !== 'offline' ? ' · J2…' : '';
    this.tvMenuStatus.textContent = `MODO TV · ${code} · J1 ${p1Label}${p2Label}`;

    const slotCls = (st: typeof p1Status) =>
      st === 'ready' ? 'badge-ok' : st === 'offline' ? 'badge-neutral' : 'badge-warn';

    this.tvSlotP1.textContent =
      p1Status === 'offline' ? 'Esperando móvil…' : this.tvHost.getSlotBadge('p1');
    this.tvSlotP1.className = `badge ${slotCls(p1Status)}`;

    this.tvSlotP2.textContent =
      p2Status === 'offline' ? 'Opcional (Pong 1v1)' : this.tvHost.getSlotBadge('p2');
    this.tvSlotP2.className = `badge ${slotCls(p2Status)}`;

    if (p1Status === 'loading_camera') {
      this.tvConnectBars.classList.remove('hidden');
      this.tvConnectStatus.classList.remove('is-ready');
      this.tvConnectText.textContent = 'MÓVIL J1 CONECTADO · ACTIVANDO CÁMARA…';
    } else if (p1Status === 'connecting') {
      this.tvConnectBars.classList.remove('hidden');
      this.tvConnectStatus.classList.remove('is-ready');
      this.tvConnectText.textContent = 'ENLAZANDO CANAL DE BAJA LATENCIA…';
    } else if (
      p1Status === 'ready' &&
      (p2Status === 'loading_camera' || p2Status === 'connecting')
    ) {
      this.tvConnectBars.classList.remove('hidden');
      this.tvConnectStatus.classList.remove('is-ready');
      this.tvConnectText.textContent = 'J1 LISTO · CONECTANDO SENSOR J2…';
    } else if (p1Status === 'ready') {
      this.tvConnectBars.classList.add('hidden');
      this.tvConnectStatus.classList.add('is-ready');
      this.tvConnectText.textContent =
        p2Status === 'ready'
          ? '¡J1 Y J2 LISTOS PARA PONG 1V1 EN TV!'
          : '¡SENSOR J1 LISTO! YA PUEDES JUGAR EN LA TV';
    } else {
      this.tvConnectBars.classList.remove('hidden');
      this.tvConnectStatus.classList.remove('is-ready');
      this.tvConnectText.textContent = 'ESPERANDO QUE ESCANEES EL QR EN TU MÓVIL…';
    }
  }

  private broadcastCurrentTvState(): void {
    if (!this.tvHost) return;
    const statusMap: Partial<Record<GamePhase, string>> = {
      tv_lobby: 'EN LOBBY TV',
      menu: 'EN MENÚ TV',
      countdown: 'CALIBRANDO · ALÉJATE',
      playing: 'JUGANDO EN VIVO',
      paused: 'EN PAUSA',
      summary: 'PARTIDA COMPLETADA'
    };
    const msg: TvStateMsg = {
      t: 'tv',
      phase: this.phase,
      mode: this.settings.gameMode,
      durationSec: this.settings.durationSec,
      p1Connected: this.tvHost.isSlotConnected('p1'),
      p2Connected: this.tvHost.isSlotConnected('p2'),
      statusText: `TV: ${statusMap[this.phase] ?? 'CONECTADA'}`
    };
    this.tvHost.broadcastTvState(msg);
  }

  private handleTvSensorCommand(cmd: SensorCommandMsg): void {
    if (!this.tvHost) return;
      if (cmd.kind === 'set_mode' && cmd.mode) {
        this.settings.gameMode = cmd.mode;
        saveSettings(this.settings);
        this.syncSettingsUi();
        this.syncTrackerPoseCount();
        this.broadcastCurrentTvState();
      } else if (cmd.kind === 'set_duration' && cmd.durationSec) {
      this.settings.durationSec = cmd.durationSec;
      saveSettings(this.settings);
      this.syncSettingsUi();
      this.broadcastCurrentTvState();
    } else if (cmd.kind === 'start' && (this.phase === 'menu' || this.phase === 'tv_lobby')) {
      void this.startWithCamera();
    } else if (cmd.kind === 'pause' && this.phase === 'playing') {
      this.setPhase('paused');
      void this.releaseWakeLock();
    } else if (cmd.kind === 'resume' && this.phase === 'paused') {
      this.sound.unlock();
      void this.requestWakeLock();
      this.setPhase('playing');
    } else if (cmd.kind === 'menu') {
      void this.releaseWakeLock();
      this.setPhase('menu');
    } else if (cmd.kind === 'replay' && this.phase === 'summary') {
      void this.startWithCamera();
    } else if (cmd.kind === 'skip_stepback' && this.phase === 'countdown') {
      this.stepBackGate.skipWait();
    }
  }

  private async joinAsPhoneSensor(code: string): Promise<void> {
    this.sound.unlock();
    this.closePongSession();
    this.closeTvHostSession();
    this.closePhoneSensor();

    this.sensorSeq = 0;
    this.sensorLastSendMs = 0;
    this.sensorLatchedStep = false;
    this.lastTvPhaseSeen = 'menu';
    this.sensorTvStatus.textContent = 'CONECTANDO CON TV Y CÁMARA…';
    this.sensorTvStatus.className = 'step-pill pill-warn';
    this.sensorLoaderText.textContent = 'CONECTANDO CON TV Y CÁMARA…';
    this.sensorLoader.classList.remove('hidden');
    this.setPhase('tv_sensor');

    const cameraPromise = this.ensureCameraActive(false);

    try {
      const { PhoneSensorSession: PhoneSensorSessionClass } = await import('../net/tvTransport');
      const sensor = new PhoneSensorSessionClass({
        onTvState: (state) => {
          const prevTvPhase = this.lastTvPhaseSeen;
          this.lastTvPhaseSeen = state.phase;
          this.lastTvModeSeen = state.mode;
          this.syncTrackerPoseCount();
          if (prevTvPhase === 'countdown' && state.phase === 'playing') {
            this.tracker.commitCalibrationNow();
          }
          this.syncSensorRemoteUi(state);
        },
        onStatusChange: () => {
          this.sensorNetBadge.textContent = sensor.getTransportBadge();
          this.sensorNetBadge.className = `badge ${
            sensor.getMode() === 'webrtc'
              ? 'badge-ok'
              : sensor.getMode() === 'rtdb'
                ? 'badge-warn'
                : 'badge-neutral'
          }`;
        },
        onTvDisconnected: () => {
          this.sensorTvStatus.textContent = 'LA TV CERRÓ LA SALA';
          this.sensorTvStatus.className = 'step-pill pill-warn';
          this.sensorNetBadge.textContent = 'TV desconectada';
          this.sensorNetBadge.className = 'badge badge-error';
        }
      });
      this.phoneSensor = sensor;
      const initialStream =
        this.cameraReady && this.videoEl.srcObject instanceof MediaStream
          ? this.videoEl.srcObject
          : null;
      const slot = await sensor.joinTvRoom(code, this.cameraReady, initialStream);
      this.sensorSlotBadge.textContent = slot === 'p1' ? 'SENSOR J1' : 'SENSOR J2';
      this.sensorNetBadge.textContent = sensor.getTransportBadge();

      if (!this.cameraReady) {
        this.sensorLoaderText.textContent = 'TV ENLAZADA · ACTIVANDO CÁMARA…';
        this.sensorTvStatus.textContent = 'TV CONECTADA · ACTIVANDO CÁMARA…';
        this.sensorTvStatus.className = 'step-pill pill-warn';
      }

      const camOk = await cameraPromise;
      if (this.phoneSensor !== sensor) return;
      if (!camOk) {
        this.closePhoneSensor();
        this.sensorLoader.classList.add('hidden');
        this.sensorTvStatus.textContent = 'CÁMARA NO DISPONIBLE · PERMITE EL ACCESO';
        this.sensorTvStatus.className = 'step-pill pill-warn';
        return;
      }

      if (this.videoEl.srcObject instanceof MediaStream) {
        sensor.setLocalVideoStream(this.videoEl.srcObject);
      }
      sensor.setCameraReady(true);
      this.sensorTvStatus.textContent = `CONECTADO A SALA ${code}`;
      this.sensorTvStatus.className = 'step-pill pill-ok';
      this.sensorLoader.classList.add('hidden');
      void this.requestWakeLock();
    } catch (err) {
      this.closePhoneSensor();
      this.sensorLoader.classList.add('hidden');
      this.sensorTvStatus.textContent =
        err instanceof Error ? err.message : 'No se pudo conectar con la TV.';
      this.sensorTvStatus.className = 'step-pill pill-warn';
      void cameraPromise.catch(() => false);
    }
  }

  private syncSensorRemoteUi(state: TvStateMsg): void {
    this.sensorTvStatus.textContent = state.statusText;
    this.sensorTvStatus.className = `step-pill ${
      state.phase === 'playing' ? 'pill-ok' : state.phase === 'countdown' ? 'pill-warn' : ''
    }`;
    for (const btn of this.sensorModeButtons) {
      btn.classList.toggle('active', btn.dataset.tvMode === state.mode);
    }
    this.btnSensorStart.textContent =
      state.phase === 'countdown'
        ? 'Saltar espera'
        : state.phase === 'summary'
          ? '↻ Repetir en TV'
          : state.phase === 'paused'
            ? '▶ Reanudar TV'
            : '▶ Iniciar en TV';
    this.btnSensorPause.textContent = state.phase === 'paused' ? 'Reanudar' : 'Pausa';
  }

  private syncTrackerPoseCount(): void {
    const activeMode = this.phoneSensor ? this.lastTvModeSeen : this.settings.gameMode;
    const wantTwo = !this.tvHost && activeMode === 'balloon';
    void this.tracker.setNumPoses(wantTwo ? 2 : 1);
  }

  private closePhoneSensor(): void {
    this.phoneSensor?.close();
    this.phoneSensor = null;
    this.syncTrackerPoseCount();
  }

  private openPongLobby(): void {
    this.pongLobbyError.classList.add('hidden');
    this.pongLobbyWaiting.classList.add('hidden');
    this.setPongLobbyLoading(false);
    this.pongLobbySetup.classList.remove('hidden');
    this.btnPongCreate.disabled = false;
    this.btnPongJoin.disabled = false;
    this.setPhase('pong_lobby');
  }

  private setPongLobbyLoading(loading: boolean, message = 'CONECTANDO SALA 1V1…'): void {
    this.pongLobbyLoaderText.textContent = message;
    this.pongLobbyLoader.classList.toggle('hidden', !loading);
    if (loading) {
      this.pongLobbySetup.classList.add('hidden');
      this.pongLobbyWaiting.classList.add('hidden');
    } else if (this.pongLobbyWaiting.classList.contains('hidden')) {
      this.pongLobbySetup.classList.remove('hidden');
    }
  }

  private isActivePongMultiplayer(): boolean {
    return (
      this.settings.gameMode === 'pong' &&
      this.pongNet !== null &&
      this.pongMatchRole !== 'solo_ai'
    );
  }

  private sendHostSnapshot(urgent = false): void {
    if (this.pongMatchRole !== 'host' || !this.pongNet) return;
    const snap = this.pongEngine.createSnapshot();
    snap.m = this.pongRematch.matchId;
    this.pongNet.sendRealtime(snap, urgent);
    this.pongLastSnapSentMs = performance.now();
  }

  private syncSummaryRematchUi(): void {
    if (!this.isActivePongMultiplayer()) {
      this.summaryRematchStatus.classList.add('hidden');
      this.btnReplay.disabled = false;
      this.btnReplay.textContent = 'Jugar otra vez';
      return;
    }

    const mode = this.pongNet?.getMode() ?? 'disconnected';
    if (mode === 'peer_lost' || mode === 'disconnected') {
      this.pongRematch.markPeerLeft();
    }

    const code = this.pongNet?.getRoomCode() || '----';
    const state = this.pongRematch.getSummaryUiState();
    this.summaryRematchStatus.classList.remove('hidden');

    if (state === 'waiting_rival') {
      this.summaryRematchStatus.className = 'step-pill pill-warn';
      this.summaryRematchStatus.textContent = 'REVANCHA SOLICITADA · ESPERANDO RIVAL…';
      this.btnReplay.disabled = true;
      this.btnReplay.textContent = 'Esperando rival…';
    } else if (state === 'rival_requested') {
      this.summaryRematchStatus.className = 'step-pill pill-ok';
      this.summaryRematchStatus.textContent = '¡TU RIVAL QUIERE REVANCHA!';
      this.btnReplay.disabled = false;
      this.btnReplay.textContent = 'Aceptar revancha';
    } else if (state === 'peer_left') {
      this.summaryRematchStatus.className = 'step-pill pill-warn';
      this.summaryRematchStatus.textContent = 'EL RIVAL SALIÓ DE LA SALA';
      this.btnReplay.disabled = false;
      this.btnReplay.textContent = 'Nueva sala 1v1';
    } else {
      this.summaryRematchStatus.className = 'step-pill';
      this.summaryRematchStatus.textContent = `SALA ${code} · CONECTADO`;
      this.btnReplay.disabled = false;
      this.btnReplay.textContent = 'Revancha 1v1';
    }
  }

  private closePongSession(): void {
    if (this.pongNet) {
      const mode = this.pongNet.getMode();
      if (mode !== 'disconnected' && mode !== 'peer_lost') {
        this.pongNet.sendReliable({
          t: 'ev',
          kind: 'leave',
          from: this.pongMatchRole === 'guest' ? 'guest' : 'host',
          matchId: this.pongRematch.matchId
        });
      }
      this.pongNet.close();
      this.pongNet = null;
    }
    this.pongMatchRole = 'solo_ai';
    this.pongRematch.resetForNewRoom();
    this.pongStartAtServerMs = 0;
  }

  private async createPongNetHandlers(role: 'host' | 'guest'): Promise<PongNetSession> {
    const { PongNetSession: PongNetSessionClass } = await import('../net/transport');
    return new PongNetSessionClass({
      onMessage: (msg) => this.handlePongNetMessage(msg),
      onPeerConnected: () => {
        if (role === 'host' && this.phase === 'pong_lobby') {
          this.pongLobbyStatus.textContent = '¡Rival conectado! Iniciando calibración…';
          setTimeout(() => {
            if (this.phase === 'pong_lobby') {
              this.enterPongCountdown('host');
            }
          }, 350);
        }
      },
      onPeerDisconnected: () => {
        if (this.phase === 'playing' || this.phase === 'countdown') {
          this.pongStartAtServerMs = 0;
          this.menuError.textContent = 'Tu rival perdió conexión o salió de la sala.';
          this.menuError.classList.remove('hidden');
          this.setPhase('paused');
        } else if (this.phase === 'summary' && this.settings.gameMode === 'pong') {
          this.pongRematch.markPeerLeft();
          this.syncSummaryRematchUi();
        }
      }
    });
  }

  private async createPongRoom(): Promise<void> {
    this.sound.unlock();
    this.pongLobbyError.classList.add('hidden');
    this.btnPongCreate.disabled = true;
    this.btnPongJoin.disabled = true;
    this.setPongLobbyLoading(true, 'ACTIVANDO CÁMARA…');

    const ok = await this.ensureCameraActive();
    if (!ok) {
      this.setPongLobbyLoading(false);
      this.pongLobbyError.textContent = 'Necesitas activar la cámara para jugar Pong 1v1.';
      this.pongLobbyError.classList.remove('hidden');
      this.btnPongCreate.disabled = false;
      this.btnPongJoin.disabled = false;
      return;
    }

    try {
      this.setPongLobbyLoading(true, 'CREANDO SALA 1V1…');
      this.closeTvHostSession();
      this.closePongSession();
      this.pongRematch.resetForNewRoom();
      this.pongMatchRole = 'host';
      const [net, qrMod] = await Promise.all([
        this.createPongNetHandlers('host'),
        import('qrcode')
      ]);
      this.pongNet = net;
      const code = await net.createRoom(this.settings.durationSec, this.settings.pongSpeedScale);
      const url = `${PUBLIC_APP_URL}/?room=${code}`;

      this.pongRoomCodeDisplay.textContent = code;
      this.pongLobbyStatus.textContent =
        'Escanea el QR o introduce el código en el 2º móvil…';
      await qrMod.default.toCanvas(this.pongQrCanvas, url, {
        width: 140,
        margin: 1,
        color: { dark: '#070b14', light: '#ffffff' }
      });

      this.setPongLobbyLoading(false);
      this.pongLobbySetup.classList.add('hidden');
      this.pongLobbyWaiting.classList.remove('hidden');
    } catch (err) {
      this.closePongSession();
      this.setPongLobbyLoading(false);
      this.pongLobbyError.textContent =
        err instanceof Error ? err.message : 'No se pudo crear la sala en Firebase.';
      this.pongLobbyError.classList.remove('hidden');
    } finally {
      this.btnPongCreate.disabled = false;
      this.btnPongJoin.disabled = false;
    }
  }

  private async joinPongRoom(): Promise<void> {
    this.sound.unlock();
    this.pongLobbyError.classList.add('hidden');
    const code = normalizeRoomCode(this.inputRoomCode.value);
    if (code.length !== 4) {
      this.pongLobbyError.textContent = 'Introduce el código de 4 caracteres de la sala.';
      this.pongLobbyError.classList.remove('hidden');
      return;
    }

    this.btnPongCreate.disabled = true;
    this.btnPongJoin.disabled = true;
    this.setPongLobbyLoading(true, 'ACTIVANDO CÁMARA…');

    const ok = await this.ensureCameraActive();
    if (!ok) {
      this.setPongLobbyLoading(false);
      this.pongLobbyError.textContent = 'Necesitas activar la cámara para unirte a la sala.';
      this.pongLobbyError.classList.remove('hidden');
      this.btnPongCreate.disabled = false;
      this.btnPongJoin.disabled = false;
      return;
    }

    try {
      this.setPongLobbyLoading(true, `CONECTANDO A SALA ${code}…`);
      this.closeTvHostSession();
      this.closePongSession();
      this.pongRematch.resetForNewRoom();
      this.pongMatchRole = 'guest';
      const net = await this.createPongNetHandlers('guest');
      this.pongNet = net;
      const roomCfg = await net.joinRoom(code);
      if (roomCfg.durationSec === 60 || roomCfg.durationSec === 90 || roomCfg.durationSec === 300 || roomCfg.durationSec === 600 || roomCfg.durationSec === 1800) {
        this.settings.durationSec = roomCfg.durationSec;
      }
      this.settings.pongSpeedScale = roomCfg.speedScale;
      this.syncSettingsUi();
      this.setPongLobbyLoading(false);
      this.enterPongCountdown('guest');
    } catch (err) {
      this.closePongSession();
      this.setPongLobbyLoading(false);
      this.pongLobbyError.textContent =
        err instanceof Error ? err.message : 'No se pudo conectar a la sala.';
      this.pongLobbyError.classList.remove('hidden');
    } finally {
      this.btnPongCreate.disabled = false;
      this.btnPongJoin.disabled = false;
    }
  }

  private enterPongCountdown(role: 'host' | 'guest'): void {
    this.pongMatchRole = role;
    this.pongStartAtServerMs = 0;
    void this.launchCameraCountdown();
  }

  private handlePongNetMessage(msg: NetMessage): void {
    if (msg.t === 'in' && this.pongMatchRole === 'host') {
      if (this.phase !== 'playing') return;
      if (msg.m !== undefined && msg.m !== this.pongRematch.matchId) return;
      this.pongEngine.updateGuestInput(
        msg.normX,
        msg.power,
        this.pongNet?.getRttMs() ?? 40,
        msg.vx,
        msg.seq
      );
      return;
    }
    if (msg.t === 'sn' && this.pongMatchRole === 'guest') {
      if (this.phase !== 'playing') return;
      if (msg.m !== undefined && msg.m !== this.pongRematch.matchId) return;
      this.pongEngine.applyHostSnapshot(msg, this.pongNet?.getRttMs() ?? 40);
      return;
    }
    if (msg.t === 'ev') {
      if (msg.kind === 'ready') {
        this.pongRematch.receiveRemoteReady(msg.matchId ?? this.pongRematch.matchId);
      } else if (msg.kind === 'start' && msg.startAtMs) {
        if (msg.matchId !== undefined && msg.matchId < this.pongRematch.matchId) return;
        if (msg.durationSec === 60 || msg.durationSec === 90 || msg.durationSec === 300 || msg.durationSec === 600 || msg.durationSec === 1800) {
          this.settings.durationSec = msg.durationSec;
        }
        if (typeof msg.speedScale === 'number') {
          this.settings.pongSpeedScale = msg.speedScale;
        }
        this.pongStartAtServerMs = msg.startAtMs;
      } else if (msg.kind === 'match_end' && this.pongMatchRole === 'guest') {
        if (msg.matchId !== undefined && msg.matchId !== this.pongRematch.matchId) return;
        if (this.phase === 'playing') {
          if (typeof msg.hostScore === 'number') this.pongEngine.hostScore = msg.hostScore;
          if (typeof msg.guestScore === 'number') this.pongEngine.guestScore = msg.guestScore;
          this.pongEngine.remainingTime = 0;
          this.finishMatch();
        }
      } else if (msg.kind === 'pause' && this.phase === 'playing') {
        this.setPhase('paused');
        void this.releaseWakeLock();
      } else if (msg.kind === 'resume' && this.phase === 'paused') {
        void this.requestWakeLock();
        this.setPhase('playing');
      } else if (msg.kind === 'rematch') {
        const res = this.pongRematch.receiveRemoteRematch(msg.matchId ?? this.pongRematch.matchId);
        if (res.shouldStartRematch) {
          this.enterPongCountdown(this.pongMatchRole === 'guest' ? 'guest' : 'host');
        } else if (this.phase === 'summary') {
          this.sound.playCountdownBeep(false);
          this.syncSummaryRematchUi();
        }
      } else if (msg.kind === 'leave') {
        this.pongRematch.markPeerLeft();
        if (this.phase === 'summary') {
          this.syncSummaryRematchUi();
        } else if (this.phase === 'playing' || this.phase === 'countdown') {
          this.pongStartAtServerMs = 0;
          this.menuError.textContent = 'Tu rival salió de la sala.';
          this.menuError.classList.remove('hidden');
          this.setPhase('paused');
        }
      }
    }
  }

  private startDemo(): void {
    this.sound.unlock();
    this.closePongSession();
    this.activeControlMode = 'demo';
    this.settings.controlMode = 'demo';
    saveSettings(this.settings);
    this.demoNormX = 0.5;
    this.demoNormY = 0.48;
    this.demoBalloonKickTimer = 0;
    if (this.settings.gameMode === 'runjump') {
      this.runJumpEngine.startNewGame(this.settings.durationSec, this.settings.runJumpSpeedScale);
      this.runJumpEngine.setDemoJogging(true);
    } else if (this.settings.gameMode === 'tetris') {
      this.tetrisEngine.startNewGame(this.settings.durationSec, this.settings.tetrisSpeedScale);
    } else if (this.settings.gameMode === 'pong') {
      this.pongMatchRole = 'solo_ai';
      this.pongEngine.startNewMatch('solo_ai', this.settings.durationSec, this.settings.pongSpeedScale);
    } else if (this.settings.gameMode === 'keeper') {
      this.keeperEngine.startNewGame(
        this.settings.durationSec,
        this.settings.keeperSpeedScale,
        this.settings.keeperGoalSize
      );
    } else if (this.settings.gameMode === 'balloon') {
      this.demoNormY = 0.78;
      this.balloonEngine.startNewGame(this.settings.durationSec, this.settings.balloonSpeedScale);
    } else {
      this.arkanoidEngine.startNewGame(this.settings.durationSec, 0.5, this.settings.ballSpeedScale);
    }
    this.setPhase('playing');
    void this.requestWakeLock();
  }

  private setPhase(next: GamePhase): void {
    this.phase = next;
    this.menuScreen.classList.toggle('hidden', next !== 'menu');
    this.pongLobbyScreen.classList.toggle('hidden', next !== 'pong_lobby');
    this.tvLobbyScreen.classList.toggle('hidden', next !== 'tv_lobby');
    this.sensorScreen.classList.toggle('hidden', next !== 'tv_sensor');
    this.calibrateScreen.classList.toggle('hidden', next !== 'calibrating');
    this.countdownScreen.classList.toggle('hidden', next !== 'countdown');
    this.pauseScreen.classList.toggle('hidden', next !== 'paused');
    this.summaryScreen.classList.toggle('hidden', next !== 'summary');
    this.hudControls.classList.toggle('hidden', next !== 'playing');

    this.runJumpHud.classList.toggle(
      'hidden',
      !(this.settings.gameMode === 'runjump' && next === 'playing')
    );
    this.runJumpDemoControls.classList.toggle(
      'hidden',
      !(
        next === 'playing' &&
        this.activeControlMode === 'demo' &&
        (this.settings.gameMode === 'runjump' || this.settings.gameMode === 'tetris')
      )
    );
    this.broadcastCurrentTvState();
  }

  private formatSpeedLabel(scale: number): string {
    const formatted = `${scale.toFixed(1)}×`;
    if (scale <= 0.75) return `Muy fácil · ${formatted}`;
    if (scale <= 0.92) return `Fácil · ${formatted}`;
    if (scale <= 1.08) return `Normal · ${formatted}`;
    if (scale <= 1.28) return `Difícil · ${formatted}`;
    return `Extrema · ${formatted}`;
  }

  private syncSettingsUi(): void {
    const mode = this.settings.gameMode;
    const isRunJump = mode === 'runjump';
    const isTetris = mode === 'tetris';
    const isPong = mode === 'pong';
    const isKeeper = mode === 'keeper';
    const isBalloon = mode === 'balloon';

    this.btnModeArkanoid.classList.toggle('active', mode === 'arkanoid');
    this.btnModeRunJump.classList.toggle('active', isRunJump);
    this.btnModeTetris.classList.toggle('active', isTetris);
    this.btnModePong.classList.toggle('active', isPong);
    this.btnModeKeeper.classList.toggle('active', isKeeper);
    this.btnModeBalloon.classList.toggle('active', isBalloon);

    this.brandSubtitle.textContent = isRunJump
      ? 'Muévete entre carriles, trota y supera saltos o agachados puntuales.'
      : isTetris
        ? 'Muévete para colocar piezas, salta para girar y agáchate para bajar rápido.'
        : isPong
          ? 'Duelo Pong 1v1 entre dos móviles (o contra IA). Vídeo 100 % local.'
          : isKeeper
            ? 'Para penaltis con ambas manos, muévete bajo palos y agáchate en rasos.'
            : isBalloon
              ? '¡Que no caiga! Da toques con pies, rodillas o cabeza (1 o 2 jugadores en sala).'
              : 'Muévete lateralmente para controlar la pala. Vídeo 100 % local.';

    const speedLabelTitle = isRunJump
      ? 'Velocidad de carrera'
      : isTetris
        ? 'Velocidad de caída'
        : isKeeper
          ? 'Potencia de tiros'
          : isBalloon
            ? 'Gravedad de globos'
            : 'Velocidad de bola';
    this.speedSettingLabel.textContent = speedLabelTitle;
    this.pauseSpeedLabel.textContent = speedLabelTitle;

    if (isTetris) {
      this.btnRjLeft.textContent = '◀ IZQ';
      this.btnRjJump.textContent = '↻ GIRAR';
      this.btnRjDuck.textContent = '▼ BAJAR';
      this.btnRjRight.textContent = 'DER ▶';
    } else {
      this.btnRjLeft.textContent = '◀ CARRIL';
      this.btnRjJump.textContent = '▲ SALTA';
      this.btnRjDuck.textContent = '▼ AGÁCHATE';
      this.btnRjRight.textContent = 'CARRIL ▶';
    }

    const pct = Math.round(this.settings.laneWidth * 100);
    this.laneWidthSlider.value = String(pct);
    this.laneWidthValue.textContent = `${pct}%`;
    this.pauseLaneSlider.value = String(pct);
    this.pauseLaneValue.textContent = `${pct}%`;
    this.sensorLaneSlider.value = String(pct);
    this.sensorLaneValue.textContent = `${pct}%`;

    const activeSpeed = isRunJump
      ? this.settings.runJumpSpeedScale
      : isTetris
        ? this.settings.tetrisSpeedScale
        : isPong
          ? this.settings.pongSpeedScale
          : isKeeper
            ? this.settings.keeperSpeedScale
            : isBalloon
              ? this.settings.balloonSpeedScale
              : this.settings.ballSpeedScale;
    const speedPct = Math.round(activeSpeed * 100);
    const speedLabel = this.formatSpeedLabel(activeSpeed);
    this.ballSpeedSlider.value = String(speedPct);
    this.ballSpeedValue.textContent = speedLabel;
    this.pauseSpeedSlider.value = String(speedPct);
    this.pauseSpeedValue.textContent = speedLabel;

    const opPct = Math.round(this.settings.cameraOpacity * 100);
    this.camOpacitySlider.value = String(opPct);
    this.camOpacityValue.textContent = opPct === 0 ? 'Apagado' : `${opPct}%`;
    this.pauseOpacitySlider.value = String(opPct);
    this.pauseOpacityValue.textContent = opPct === 0 ? 'Apagado' : `${opPct}%`;

    for (const btn of this.durationButtons) {
      btn.classList.toggle('active', Number(btn.dataset.duration) === this.settings.durationSec);
    }
    this.keeperGoalRow.classList.toggle('hidden', !isKeeper);
    this.pauseKeeperGoalRow.classList.toggle('hidden', !isKeeper);
    for (const btn of this.keeperGoalButtons) {
      btn.classList.toggle('active', btn.dataset.goalSize === this.settings.keeperGoalSize);
    }
    for (const btn of this.pauseKeeperGoalButtons) {
      btn.classList.toggle('active', btn.dataset.pauseGoalSize === this.settings.keeperGoalSize);
    }

    const best = getHighScore(this.settings, mode, this.settings.durationSec);
    const durLabel = formatDurationLabel(this.settings.durationSec);
    this.highScoreHint.textContent = `Récord ${durLabel}: ${best.toLocaleString('es-ES')}`;

    this.btnMenuMute.textContent = this.settings.muted ? 'Sonido: OFF' : 'Sonido: ON';
    this.btnHudMute.textContent = this.settings.muted ? 'Mudo' : 'Sonido';
  }

  private formatDailyText(activity: DailyActivity): string {
    const mins = Math.round(activity.totalActiveSec / 60);
    const streakPart = activity.streakDays > 1 ? ` · Racha ${activity.streakDays}d` : '';
    return `Hoy: ${activity.sessionsCount} dosis (${mins} min) · ${activity.totalCrossings} acciones${streakPart}`;
  }

  private syncDailyUi(): void {
    const text = this.formatDailyText(this.dailyActivity);
    this.dailySummaryBar.textContent = text;
    this.summaryDailyNote.textContent = text;
  }

  private updateBadge(text: string, cls: 'badge-neutral' | 'badge-ok' | 'badge-warn' | 'badge-error'): void {
    this.trackerBadge.textContent = text;
    this.trackerBadge.className = `badge ${cls}`;
  }

  private checkOrientation(): void {
    const isPortrait = window.innerHeight > window.innerWidth && window.innerWidth < 900;
    this.orientationGate.classList.toggle('hidden', !isPortrait || this.ignoreOrientation);
  }

  private checkOfflineReady(): void {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      this.offlineBadge.classList.remove('hidden');
    }
  }

  private async requestWakeLock(): Promise<void> {
    try {
      if ('wakeLock' in navigator && !this.wakeLock) {
        this.wakeLock = await navigator.wakeLock.request('screen');
        this.wakeLock.addEventListener('release', () => {
          this.wakeLock = null;
        });
      }
    } catch {
      // No soportado
    }
  }

  private async releaseWakeLock(): Promise<void> {
    try {
      await this.wakeLock?.release();
      this.wakeLock = null;
    } catch {
      this.wakeLock = null;
    }
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const loop = (nowMs: number) => {
      const dtSec = Math.min((nowMs - this.lastFrameMs) / 1000, 0.05);
      this.lastFrameMs = nowMs;

      this.tick(dtSec, nowMs / 1000);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  private finishTwoStepCalibration(): void {
    const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    if (this.calibSamplesLeft.length < 3 || this.calibSamplesRight.length < 3) {
      this.menuError.textContent =
        'No se detectó tu cuerpo en ambos extremos. Inténtalo de nuevo frente a la cámara.';
      this.menuError.classList.remove('hidden');
      this.setPhase('menu');
      return;
    }

    const leftX = avg(this.calibSamplesLeft);
    const rightX = avg(this.calibSamplesRight);
    const span = Math.abs(rightX - leftX);
    if (span < 0.22) {
      this.menuError.textContent =
        'Los dos extremos estaban muy cerca. Da un paso lateral mayor entre izquierda y derecha.';
      this.menuError.classList.remove('hidden');
      this.setPhase('menu');
      return;
    }

    const nextWidth = clamp(span, 0.35, 0.95);
    const nextCenter = clamp((leftX + rightX) * 0.5, 0.15, 0.85);
    this.settings.laneWidth = Number(nextWidth.toFixed(2));
    this.settings.laneCenter = Number(nextCenter.toFixed(3));
    this.tracker.setLaneConfig({
      laneWidth: this.settings.laneWidth,
      laneCenter: this.settings.laneCenter
    });
    this.tracker.calibrateNow(false);
    saveSettings(this.settings);
    this.syncSettingsUi();
    this.sound.playCountdownBeep(true);
    this.setPhase('menu');
  }

  private syncRunJumpHud(): void {
    const e = this.runJumpEngine;
    this.rjScoreEl.textContent = e.score.toLocaleString('es-ES');
    this.rjComboEl.textContent = `x${e.combo}`;
    this.rjComboEl.classList.toggle('hidden', e.combo <= 1);

    const secs = Math.ceil(e.remainingTime);
    this.rjTimerEl.textContent = formatCountdown(e.remainingTime);
    this.rjTimerEl.classList.toggle('urgent', secs <= 10);

    this.rjJogSpmEl.textContent = `${e.cadenceSpm} ppm`;
    this.rjJogFillEl.style.width = `${Math.round(e.jogIntensity * 100)}%`;

    if (e.shieldTimer > 0) {
      this.rjShieldBadge.textContent = `TURBO ESCUDO ×2 · ${e.shieldTimer.toFixed(1)}s`;
      this.rjShieldBadge.classList.remove('hidden');
    } else {
      this.rjShieldBadge.classList.add('hidden');
    }

    if (e.lastFeedback) {
      this.rjFeedbackToast.textContent = e.lastFeedback.text;
      this.rjFeedbackToast.style.color = e.lastFeedback.color;
      this.rjFeedbackToast.classList.remove('hidden');
    } else {
      this.rjFeedbackToast.classList.add('hidden');
    }
  }

  private renderActiveGame(
    timeSec: number,
    dtSec: number,
    cameraBg?: CameraBackgroundOverlay
  ): void {
    if (this.settings.gameMode === 'runjump') {
      this.runJumpRenderer.render(this.runJumpEngine, timeSec, dtSec, cameraBg);
    } else if (this.settings.gameMode === 'tetris') {
      this.tetrisRenderer.render(this.tetrisEngine, timeSec, dtSec, cameraBg);
    } else if (this.settings.gameMode === 'pong') {
      const badge = this.pongNet
        ? this.pongNet.getTransportBadge()
        : this.tvHost
          ? this.tvHost.isSlotConnected('p2')
            ? 'TV · 2 SENSORES'
            : 'TV · SENSOR J1'
          : 'VS IA';
      this.pongRenderer.render(this.pongEngine, cameraBg, badge);
    } else if (this.settings.gameMode === 'keeper') {
      this.keeperRenderer.render(this.keeperEngine, timeSec, cameraBg);
    } else if (this.settings.gameMode === 'balloon') {
      this.balloonRenderer.render(this.balloonEngine, timeSec, cameraBg);
    } else {
      this.arkanoidRenderer.render(this.arkanoidEngine, cameraBg);
    }
  }

  private tick(dtSec: number, timeSec: number): void {
    if (this.phase === 'tv_sensor') {
      const localSample = this.tracker.getLatestSample();
      renderCalibrationPreview(
        this.sensorCanvas,
        this.videoEl,
        this.tracker.getLaneConfig(),
        localSample,
        this.cameraReady
      );

      if (this.lastTvPhaseSeen === 'countdown') {
        this.tracker.accumulateCalibrationNow();
      }
      if (localSample.stepTriggered) {
        this.sensorLatchedStep = true;
      }

      const nowMs = performance.now();
      const minInterval = this.phoneSensor?.getMode() === 'webrtc' ? 15 : 25;
      if (this.phoneSensor && nowMs - this.sensorLastSendMs >= minInterval) {
        this.sensorLastSendMs = nowMs;
        this.sensorSeq += 1;
        this.phoneSensor.sendSample(
          encodeSensorSample(
            this.phoneSensor.getSlot(),
            this.sensorSeq,
            localSample,
            this.sensorLatchedStep,
            this.tracker.getLaneConfig()
          )
        );
        this.sensorLatchedStep = false;
      }

      if (this.phoneSensor) {
        this.sensorNetBadge.textContent = this.phoneSensor.getTransportBadge();
      }
      return;
    }

    const sample = this.getPrimaryTrackingSample();

    if (this.phase === 'menu') {
      if (this.tvHost) {
        this.syncTvHostUi();
        if (!this.tvHost.isSlotConnected('p1')) {
          this.updateBadge('TV lista · Escanea QR en móvil', 'badge-warn');
        } else if (sample.source === 'hips') {
          this.updateBadge('Sensor J1: Caderas · Óptimo', 'badge-ok');
        } else if (sample.source === 'shoulders') {
          this.updateBadge('Sensor J1: Hombros · Estable', 'badge-warn');
        } else {
          this.updateBadge('Sensor J1 conectado · Colócate frente al móvil', 'badge-neutral');
        }
        const videoSrc = this.getActiveVideoSource();
        renderCalibrationPreview(
          this.calibrationCanvas,
          videoSrc.video,
          videoSrc.lane,
          sample,
          videoSrc.ready
        );
      } else {
        if (this.cameraReady) {
          if (sample.source === 'hips') {
            this.updateBadge('Caderas detectadas · Óptimo', 'badge-ok');
          } else if (sample.source === 'shoulders') {
            this.updateBadge('Hombros · Filtro anti-balanceo', 'badge-warn');
          } else {
            this.updateBadge('Colócate frente a la cámara', 'badge-neutral');
          }
        }
        renderCalibrationPreview(
          this.calibrationCanvas,
          this.videoEl,
          this.tracker.getLaneConfig(),
          sample,
          this.cameraReady
        );
      }
      this.arkanoidRenderer.render(this.arkanoidEngine);
      return;
    }

    if (this.phase === 'calibrating') {
      this.calibRemainingSec -= dtSec;

      if (this.calibStep === 'step_back') {
        const atDistance = sample.source !== 'lost' && sample.shoulderWidth <= 0.44;
        if (atDistance) {
          this.calibStepBackOkSec += dtSec;
        } else {
          this.calibStepBackOkSec = 0;
        }
        this.calibrateTimerEl.textContent = atDistance ? 'OK' : '…';

        if (this.calibStepBackOkSec >= 0.45 || this.calibRemainingSec <= 0) {
          this.sound.playCountdownBeep(false);
          this.calibStep = 'left';
          this.calibRemainingSec = 3.2;
          this.calibrateStepPill.textContent = 'PASO 1 DE 2';
          this.calibrateInstruction.textContent = 'Ve a tu límite IZQUIERDO cómodo';
        }
      } else {
        this.calibrateTimerEl.textContent = String(Math.max(1, Math.ceil(this.calibRemainingSec)));

        if (this.calibRemainingSec <= 1.2 && sample.source !== 'lost') {
          if (this.calibStep === 'left') {
            this.calibSamplesLeft.push(sample.rawMirroredX);
          } else {
            this.calibSamplesRight.push(sample.rawMirroredX);
          }
        }

        if (this.calibRemainingSec <= 0) {
          if (this.calibStep === 'left') {
            this.sound.playCountdownBeep(false);
            this.calibStep = 'right';
            this.calibRemainingSec = 3.2;
            this.calibrateStepPill.textContent = 'PASO 2 DE 2';
            this.calibrateInstruction.textContent = 'Ahora ve a tu límite DERECHO cómodo';
          } else {
            this.finishTwoStepCalibration();
          }
        }
      }

      renderCalibrationPreview(
        this.calibrateCanvas,
        this.videoEl,
        this.tracker.getLaneConfig(),
        sample,
        this.cameraReady
      );
      return;
    }

    if (this.phase === 'countdown') {
      const isSyncedPong = this.settings.gameMode === 'pong' && this.pongNet !== null;

      if (isSyncedPong && this.pongRematch.isLocalReady()) {
        this.btnSkipStepBack.classList.add('hidden');
        const remoteReady = this.pongRematch.isRemoteReady();
        this.countdownStatusPill.textContent = remoteReady
          ? '¡AMBOS LISTOS!'
          : 'TÚ LISTO · ESPERANDO RIVAL';
        this.countdownStatusPill.className = 'step-pill pill-ok';
        this.countdownNumber.textContent = remoteReady ? '¡YA!' : '•';
        this.countdownSubtitle.textContent = remoteReady
          ? 'Sincronizando saque simultáneo…'
          : `Sala ${this.pongNet?.getRoomCode() ?? ''} · Esperando calibración del 2º móvil`;

        renderCalibrationPreview(
          this.countdownCanvas,
          this.videoEl,
          this.tracker.getLaneConfig(),
          sample,
          this.cameraReady
        );

        if (
          this.pongRematch.isBothReady() &&
          this.pongMatchRole === 'host' &&
          this.pongStartAtServerMs === 0 &&
          this.pongNet
        ) {
          this.pongStartAtServerMs = this.pongNet.getServerNowMs() + 950;
          this.pongNet.sendReliable({
            t: 'ev',
            kind: 'start',
            from: 'host',
            matchId: this.pongRematch.matchId,
            startAtMs: this.pongStartAtServerMs,
            durationSec: this.settings.durationSec,
            speedScale: this.settings.pongSpeedScale
          });
        }

        if (
          this.pongStartAtServerMs > 0 &&
          this.pongNet &&
          this.pongNet.getServerNowMs() >= this.pongStartAtServerMs
        ) {
          this.sound.playCountdownBeep(true);
          this.pongEngine.startNewMatch(
            this.pongMatchRole,
            this.settings.durationSec,
            this.settings.pongSpeedScale
          );
          if (this.pongMatchRole === 'host') {
            this.sendHostSnapshot(true);
          }
          this.setPhase('playing');
        }
        return;
      }

      const gate = this.stepBackGate.update(sample, dtSec);
      const showSkip = gate.stage === 'waiting_distance' || gate.stage === 'waiting_steady';
      this.btnSkipStepBack.classList.toggle('hidden', !showSkip);

      if (gate.stage === 'waiting_distance') {
        this.countdownStatusPill.textContent = gate.tooClose
          ? 'ALÉJATE DEL MÓVIL (~2 M)'
          : 'MANTÉN LA DISTANCIA';
        this.countdownStatusPill.className = 'step-pill pill-warn';
        this.countdownNumber.textContent = '↺';
        this.countdownSubtitle.textContent = gate.tooClose
          ? 'Estás demasiado cerca de la cámara tras pulsar Jugar'
          : 'Perfecto, un momento…';
      } else if (gate.stage === 'waiting_steady') {
        this.countdownStatusPill.textContent = 'QUÉDATE QUIETO 1 S';
        this.countdownStatusPill.className = 'step-pill';
        this.countdownNumber.textContent = '•';
        this.countdownSubtitle.textContent = 'Ponte erguido en el centro para calibrar tu altura';
      } else if (gate.stage === 'countdown') {
        this.countdownStatusPill.textContent = gate.shouldAccumulateCalibration
          ? 'CALIBRANDO POSTURA · ¡LISTO!'
          : '¡PREPÁRATE!';
        this.countdownStatusPill.className = 'step-pill pill-ok';
        this.countdownNumber.textContent = String(gate.countdownSeconds);
        this.countdownSubtitle.textContent =
          this.settings.gameMode === 'runjump'
            ? 'Mantente erguido hasta el pitido inicial'
            : 'Postura erguida en el centro del carril';

        if (gate.countdownSeconds !== this.lastCountdownBeep) {
          this.lastCountdownBeep = gate.countdownSeconds;
          this.sound.playCountdownBeep(false);
        }
        if (gate.shouldAccumulateCalibration && !this.tvHost) {
          this.tracker.accumulateCalibrationNow();
        }
      }

      const videoSrc = this.getActiveVideoSource();
      renderCalibrationPreview(
        this.countdownCanvas,
        videoSrc.video,
        videoSrc.lane,
        sample,
        videoSrc.ready
      );

      if (gate.finished) {
        if (isSyncedPong && this.pongNet) {
          const readyMatchId = this.pongRematch.markLocalReady();
          this.tracker.commitCalibrationNow();
          this.sound.playCountdownBeep(false);
          this.pongNet.sendReliable({
            t: 'ev',
            kind: 'ready',
            from: this.pongMatchRole === 'guest' ? 'guest' : 'host',
            matchId: readyMatchId
          });
          return;
        }

        if (!this.tvHost) {
          this.tracker.commitCalibrationNow();
        }
        this.sound.playCountdownBeep(true);
        if (this.settings.gameMode === 'runjump') {
          this.runJumpEngine.startNewGame(
            this.settings.durationSec,
            this.settings.runJumpSpeedScale
          );
        } else if (this.settings.gameMode === 'tetris') {
          this.tetrisEngine.startNewGame(
            this.settings.durationSec,
            this.settings.tetrisSpeedScale
          );
        } else if (this.settings.gameMode === 'pong') {
          this.pongEngine.startNewMatch(
            this.tvHost ? this.pongMatchRole : 'solo_ai',
            this.settings.durationSec,
            this.settings.pongSpeedScale
          );
        } else if (this.settings.gameMode === 'keeper') {
          this.keeperEngine.startNewGame(
            this.settings.durationSec,
            this.settings.keeperSpeedScale,
            this.settings.keeperGoalSize
          );
        } else if (this.settings.gameMode === 'balloon') {
          this.balloonEngine.startNewGame(
            this.settings.durationSec,
            this.settings.balloonSpeedScale
          );
        } else {
          this.arkanoidEngine.startNewGame(
            this.settings.durationSec,
            sample.normX,
            this.settings.ballSpeedScale
          );
        }
        this.setPhase('playing');
      }
      return;
    }

    const activeVideo = this.getActiveVideoSource();
    const cameraBg: CameraBackgroundOverlay | undefined =
      this.activeControlMode === 'camera' && activeVideo.ready && activeVideo.video
        ? {
            video: activeVideo.video,
            cameraReady: activeVideo.ready,
            lane: activeVideo.lane,
            sample,
            opacity: this.settings.cameraOpacity
          }
        : undefined;

    if (this.phase === 'playing') {
      let finished = false;
      if (this.settings.gameMode === 'runjump') {
        if (this.activeControlMode === 'camera') {
          this.runJumpEngine.updateFromSample(sample);
        }
        finished = this.runJumpEngine.step(dtSec);
        this.syncRunJumpHud();
      } else if (this.settings.gameMode === 'tetris') {
        if (this.activeControlMode === 'camera') {
          this.tetrisEngine.updateFromSample(sample);
        }
        finished = this.tetrisEngine.step(dtSec);
      } else if (this.settings.gameMode === 'pong') {
        if (this.activeControlMode === 'demo') {
          const moveLeft = this.keysPressed.has('arrowleft') || this.keysPressed.has('a');
          const moveRight = this.keysPressed.has('arrowright') || this.keysPressed.has('d');
          if (moveLeft) this.demoNormX = Math.max(0, this.demoNormX - 1.15 * dtSec);
          if (moveRight) this.demoNormX = Math.min(1, this.demoNormX + 1.15 * dtSec);
          this.pongEngine.updateHostInput(this.demoNormX, 0);
        } else if (this.pongMatchRole === 'guest') {
          this.pongEngine.updateLocalGuestPrediction(sample.normX, sample.hipDropDelta);
          const nowMs = performance.now();
          const powerOut = this.pongEngine.consumePendingGuestPower();
          const minInputInterval = this.pongNet?.getMode() === 'webrtc' ? 15 : 25;
          if (this.pongNet && (powerOut || nowMs - this.pongLastInputSentMs >= minInputInterval)) {
            this.pongLastInputSentMs = nowMs;
            this.pongGuestInputSeq += 1;
            this.pongNet.sendRealtime(
              {
                t: 'in',
                m: this.pongRematch.matchId,
                seq: this.pongGuestInputSeq,
                normX: Math.round(sample.normX * 1000) / 1000,
                vx: Math.round(this.pongEngine.guestPaddle.vx),
                power: powerOut,
                sentAt: Date.now()
              },
              powerOut
            );
          }
        } else {
          this.pongEngine.updateHostInput(sample.normX, sample.hipDropDelta);
          if (this.tvHost && this.tvHost.isSlotConnected('p2') && this.pongMatchRole === 'host') {
            const p2Sample = this.tvHost.getLatestSample('p2');
            this.pongEngine.updateGuestInput(
              1 - p2Sample.normX,
              p2Sample.hipDropDelta >= 0.065,
              0
            );
          }
        }

        finished = this.pongEngine.step(dtSec);

        if (this.pongMatchRole === 'host' && this.pongNet) {
          const nowMs = performance.now();
          const minSnapInterval = this.pongNet.getMode() === 'webrtc' ? 16 : 26;
          if (nowMs - this.pongLastSnapSentMs >= minSnapInterval) {
            this.sendHostSnapshot(false);
          }
        }
      } else if (this.settings.gameMode === 'keeper') {
        if (this.activeControlMode === 'demo') {
          const moveLeft = this.keysPressed.has('arrowleft') || this.keysPressed.has('a');
          const moveRight = this.keysPressed.has('arrowright') || this.keysPressed.has('d');
          const moveUp = this.keysPressed.has('arrowup') || this.keysPressed.has('w');
          const moveDown = this.keysPressed.has('arrowdown') || this.keysPressed.has('s');
          if (moveLeft) this.demoNormX = Math.max(0, this.demoNormX - 1.15 * dtSec);
          if (moveRight) this.demoNormX = Math.min(1, this.demoNormX + 1.15 * dtSec);
          if (moveUp) this.demoNormY = Math.max(0, this.demoNormY - 1.05 * dtSec);
          if (moveDown) this.demoNormY = Math.min(1, this.demoNormY + 1.05 * dtSec);
          this.keeperEngine.updateFromDemoPointer(this.demoNormX, this.demoNormY, dtSec);
        } else {
          const videoAspect =
            activeVideo.video && activeVideo.video.videoHeight > 0
              ? activeVideo.video.videoWidth / activeVideo.video.videoHeight
              : 16 / 9;
          this.keeperEngine.updateFromSample(sample, activeVideo.lane, dtSec, videoAspect);
        }
        finished = this.keeperEngine.step(dtSec);
      } else if (this.settings.gameMode === 'balloon') {
        if (this.activeControlMode === 'demo') {
          const moveLeft = this.keysPressed.has('arrowleft') || this.keysPressed.has('a');
          const moveRight = this.keysPressed.has('arrowright') || this.keysPressed.has('d');
          const moveUp = this.keysPressed.has('arrowup') || this.keysPressed.has('w');
          const moveDown = this.keysPressed.has('arrowdown') || this.keysPressed.has('s');
          if (moveLeft) this.demoNormX = Math.max(0, this.demoNormX - 1.15 * dtSec);
          if (moveRight) this.demoNormX = Math.min(1, this.demoNormX + 1.15 * dtSec);
          if (moveUp) this.demoNormY = Math.max(0, this.demoNormY - 1.05 * dtSec);
          if (moveDown) this.demoNormY = Math.min(1, this.demoNormY + 1.05 * dtSec);
          const kickBoost = this.demoBalloonKickTimer > 0;
          if (this.demoBalloonKickTimer > 0) {
            this.demoBalloonKickTimer = Math.max(0, this.demoBalloonKickTimer - dtSec);
          }
          this.balloonEngine.updateFromDemoPointer(this.demoNormX, this.demoNormY, dtSec, kickBoost);
        } else {
          const videoAspect =
            activeVideo.video && activeVideo.video.videoHeight > 0
              ? activeVideo.video.videoWidth / activeVideo.video.videoHeight
              : 16 / 9;
          const secondTvSample =
            this.tvHost && this.tvHost.isSlotConnected('p2')
              ? this.tvHost.getLatestSample('p2')
              : null;
          this.balloonEngine.updateFromSamples(
            sample,
            activeVideo.lane,
            dtSec,
            videoAspect,
            secondTvSample
          );
        }
        finished = this.balloonEngine.step(dtSec);
      } else {
        if (this.activeControlMode === 'demo') {
          const moveLeft = this.keysPressed.has('arrowleft') || this.keysPressed.has('a');
          const moveRight = this.keysPressed.has('arrowright') || this.keysPressed.has('d');
          if (moveLeft) this.demoNormX = Math.max(0, this.demoNormX - 1.15 * dtSec);
          if (moveRight) this.demoNormX = Math.min(1, this.demoNormX + 1.15 * dtSec);
          this.arkanoidEngine.updateControl(this.demoNormX, 'demo', false, 0);
        } else {
          this.arkanoidEngine.updateControl(
            sample.normX,
            sample.source,
            sample.isLeaning,
            sample.hipDropDelta,
            sample.verticalDelta
          );
        }
        finished = this.arkanoidEngine.step(dtSec);
      }

      this.renderActiveGame(timeSec, dtSec, cameraBg);
      if (finished) {
        this.finishMatch();
      }
      return;
    }

    this.renderActiveGame(timeSec, dtSec, cameraBg);
  }

  private finishMatch(): void {
    void this.releaseWakeLock();
    this.sound.playGameOver();

    if (this.settings.gameMode === 'runjump') {
      const isNewRecord = updateHighScore(
        this.settings,
        this.settings.durationSec,
        this.runJumpEngine.score,
        'runjump'
      );
      const stats = this.runJumpEngine.getSummary(isNewRecord);
      this.dailyActivity = recordCompletedSession(
        stats.durationSec,
        stats.stepsCount + stats.obstaclesDodged
      );

      this.summaryScore.textContent = stats.score.toLocaleString('es-ES');
      this.recordBadge.classList.toggle('hidden', !stats.isNewRecord);

      this.labelStat1.textContent = 'Pasos (trote)';
      this.statCrossings.textContent = `${stats.stepsCount} · ${stats.avgCadenceSpm} ppm`;
      this.labelStat2.textContent = 'Distancia';
      this.statDistance.textContent = `${stats.distanceMeters} m`;
      this.labelStat3.textContent = 'Esquivados';
      this.statDashes.textContent = String(stats.obstaclesDodged);
      this.labelStat4.textContent = 'Boosts';
      this.statSquats.textContent = String(stats.boostsCollected);
      this.labelStat5.textContent = 'Saltos / Agach.';
      this.statCombo.textContent = `${stats.jumpsDone} / ${stats.ducksDone}`;
      this.labelStat6.textContent = 'Racha máx.';
      this.statBricks.textContent = `x${stats.maxCombo}`;
    } else if (this.settings.gameMode === 'tetris') {
      const isNewRecord = updateHighScore(
        this.settings,
        this.settings.durationSec,
        this.tetrisEngine.score,
        'tetris'
      );
      const stats = this.tetrisEngine.getSummary(isNewRecord);
      this.dailyActivity = recordCompletedSession(
        stats.durationSec,
        stats.piecesPlaced + stats.linesCleared
      );

      this.summaryScore.textContent = stats.score.toLocaleString('es-ES');
      this.recordBadge.classList.toggle('hidden', !stats.isNewRecord);

      this.labelStat1.textContent = 'Líneas';
      this.statCrossings.textContent = `${stats.linesCleared} · Nv.${stats.level}`;
      this.labelStat2.textContent = 'Piezas';
      this.statDistance.textContent = String(stats.piecesPlaced);
      this.labelStat3.textContent = 'Giros (saltos)';
      this.statDashes.textContent = String(stats.rotationsDone);
      this.labelStat4.textContent = 'Caídas rápidas';
      this.statSquats.textContent = String(stats.fastDropsUsed);
      this.labelStat5.textContent = 'Mejor jugada';
      this.statCombo.textContent =
        stats.bestClear >= 4 ? 'TETRIS (4)' : `${stats.bestClear} líneas`;
      this.labelStat6.textContent = 'Racha máx.';
      this.statBricks.textContent = `x${stats.maxCombo}`;
    } else if (this.settings.gameMode === 'pong') {
      if (this.pongMatchRole === 'host' && this.pongNet) {
        this.sendHostSnapshot(true);
        this.pongNet.sendReliable({
          t: 'ev',
          kind: 'match_end',
          from: 'host',
          matchId: this.pongRematch.matchId,
          hostScore: this.pongEngine.hostScore,
          guestScore: this.pongEngine.guestScore
        });
      }
      const tempStats = this.pongEngine.getSummary(
        false,
        this.pongNet?.getRttMs() ?? 0,
        this.pongNet ? this.pongNet.getTransportBadge() : 'VS IA'
      );
      const isNewRecord = updateHighScore(
        this.settings,
        this.settings.durationSec,
        tempStats.myScore,
        'pong'
      );
      const stats = { ...tempStats, isNewRecord };
      this.dailyActivity = recordCompletedSession(
        stats.durationSec,
        stats.maxRally + stats.dashStrikes
      );

      if (this.isActivePongMultiplayer()) {
        this.pongRematch.recordMatchOutcome(stats.outcome);
      }

      this.summaryScore.textContent = `${stats.myScore} - ${stats.rivalScore}`;
      this.recordBadge.classList.toggle('hidden', !stats.isNewRecord);

      const outcomeLabel =
        stats.outcome === 'win' ? 'VICTORIA' : stats.outcome === 'lose' ? 'DERROTA' : 'EMPATE';
      this.labelStat1.textContent = 'Resultado';
      this.statCrossings.textContent =
        this.isActivePongMultiplayer() && this.pongRematch.getSeriesTotalMatches() >= 1
          ? `${outcomeLabel} · Serie ${this.pongRematch.seriesWinsLocal}-${this.pongRematch.seriesWinsRemote}`
          : outcomeLabel;
      this.labelStat2.textContent = 'Tus goles';
      this.statDistance.textContent = String(stats.myScore);
      this.labelStat3.textContent = 'Rally máx.';
      this.statDashes.textContent = `${stats.maxRally} toques`;
      this.labelStat4.textContent = 'Remates / Poderes';
      this.statSquats.textContent = `${stats.dashStrikes} / ${stats.powersUsed}`;
      this.labelStat5.textContent = 'Conexión';
      this.statCombo.textContent = stats.transportLabel;
      this.labelStat6.textContent = 'Duración';
      this.statBricks.textContent = formatDurationLabel(stats.durationSec);
    } else if (this.settings.gameMode === 'keeper') {
      const isNewRecord = updateHighScore(
        this.settings,
        this.settings.durationSec,
        this.keeperEngine.score,
        'keeper'
      );
      const stats = this.keeperEngine.getSummary(isNewRecord);
      this.dailyActivity = recordCompletedSession(stats.durationSec, stats.saves);

      this.summaryScore.textContent = stats.score.toLocaleString('es-ES');
      this.recordBadge.classList.toggle('hidden', !stats.isNewRecord);

      this.labelStat1.textContent = 'Paradas';
      this.statCrossings.textContent = String(stats.saves);
      this.labelStat2.textContent = 'Efectividad';
      this.statDistance.textContent = `${stats.saveRatePct}%`;
      this.labelStat3.textContent = 'Escuadras';
      this.statDashes.textContent = String(stats.topCornerSaves);
      this.labelStat4.textContent = 'Modo Muro';
      this.statSquats.textContent = String(stats.wallModesTriggered);
      this.labelStat5.textContent = 'Racha máx.';
      this.statCombo.textContent = `x${stats.maxCombo}`;
      this.labelStat6.textContent = 'Goles encajados';
      this.statBricks.textContent = String(stats.goalsConceded);
    } else if (this.settings.gameMode === 'balloon') {
      const isNewRecord = updateHighScore(
        this.settings,
        this.settings.durationSec,
        this.balloonEngine.score,
        'balloon'
      );
      const stats = this.balloonEngine.getSummary(isNewRecord);
      this.dailyActivity = recordCompletedSession(stats.durationSec, stats.totalTouches);

      this.summaryScore.textContent = stats.score.toLocaleString('es-ES');
      this.recordBadge.classList.toggle('hidden', !stats.isNewRecord);

      this.labelStat1.textContent = 'Toques totales';
      this.statCrossings.textContent = String(stats.totalTouches);
      this.labelStat2.textContent = 'Toques de pie';
      this.statDistance.textContent = String(stats.footTouches);
      this.labelStat3.textContent = 'Pases coop';
      this.statDashes.textContent = String(stats.coopPasses);
      this.labelStat4.textContent = 'Racha en aire';
      this.statSquats.textContent = `${stats.bestAirTimeSec} s`;
      this.labelStat5.textContent = 'Estrellas';
      this.statCombo.textContent = String(stats.starsCollected);
      this.labelStat6.textContent = 'Caídas';
      this.statBricks.textContent = String(stats.drops);
    } else {
      const isNewRecord = updateHighScore(
        this.settings,
        this.settings.durationSec,
        this.arkanoidEngine.score,
        'arkanoid'
      );
      const stats = this.arkanoidEngine.getSummary(isNewRecord);
      this.dailyActivity = recordCompletedSession(stats.durationSec, stats.laneCrossings);

      this.summaryScore.textContent = stats.score.toLocaleString('es-ES');
      this.recordBadge.classList.toggle('hidden', !stats.isNewRecord);

      this.labelStat1.textContent = 'Cruces de carril';
      this.statCrossings.textContent = String(stats.laneCrossings);
      this.labelStat2.textContent = 'Distancia';
      this.statDistance.textContent = `${stats.totalDistanceCovered} carriles`;
      this.labelStat3.textContent = 'Golpes en carrera';
      this.statDashes.textContent = String(stats.dashStrikes);
      this.labelStat4.textContent = 'Poderes (eje Y)';
      this.statSquats.textContent = String(stats.squatsTriggered);
      this.labelStat5.textContent = 'Racha máx.';
      this.statCombo.textContent = `x${stats.maxCombo}`;
      this.labelStat6.textContent = 'Bloques / Oleada';
      this.statBricks.textContent = `${stats.bricksBroken} · #${stats.wave}`;
    }

    this.syncSettingsUi();
    this.syncDailyUi();
    this.syncSummaryRematchUi();
    this.setPhase('summary');
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    this.closePongSession();
    this.closeTvHostSession();
    this.closePhoneSensor();
    this.tracker.stopCamera();
    void this.releaseWakeLock();
  }
}
