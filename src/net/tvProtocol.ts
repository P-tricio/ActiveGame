import type { GameDurationSec, GameModeId, GamePhase, LaneConfig, TrackingSample, TrackingSource } from '../types';

export type TvSlot = 'p1' | 'p2';

export interface SensorSampleMsg {
  t: 'sp';
  slot: TvSlot;
  seq: number;
  nx: number;
  rx: number;
  src: 'h' | 's' | 'l';
  ln: 0 | 1;
  hd: number;
  vd: number;
  sw: number;
  bx: number;
  jc: number;
  ji: number;
  st: 0 | 1;
  ts: number;
  lw?: number;
  lc?: number;
  ay?: number;
  lwx?: number;
  lwy?: number;
  rwx?: number;
  rwy?: number;
}

export interface SensorCommandMsg {
  t: 'cmd';
  slot: TvSlot;
  kind:
    | 'set_mode'
    | 'set_duration'
    | 'start'
    | 'pause'
    | 'resume'
    | 'menu'
    | 'replay'
    | 'skip_stepback';
  mode?: GameModeId;
  durationSec?: GameDurationSec;
}

export interface TvStateMsg {
  t: 'tv';
  phase: GamePhase;
  mode: GameModeId;
  durationSec: GameDurationSec;
  p1Connected: boolean;
  p2Connected: boolean;
  statusText: string;
}

export interface TvPingMsg {
  t: 'pi';
  slot: TvSlot;
  id: number;
  sentAt: number;
}

export interface TvPongMsg {
  t: 'po';
  slot: TvSlot;
  id: number;
  sentAt: number;
}

export type TvWireMessage =
  | SensorSampleMsg
  | SensorCommandMsg
  | TvStateMsg
  | TvPingMsg
  | TvPongMsg;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function encodeSource(src: TrackingSource): 'h' | 's' | 'l' {
  if (src === 'hips') return 'h';
  if (src === 'shoulders') return 's';
  return 'l';
}

function decodeSource(src: 'h' | 's' | 'l'): TrackingSource {
  if (src === 'h') return 'hips';
  if (src === 's') return 'shoulders';
  return 'lost';
}

export function createEmptyTrackingSample(): TrackingSample {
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

export function encodeSensorSample(
  slot: TvSlot,
  seq: number,
  sample: TrackingSample,
  latchedStep = false,
  lane?: LaneConfig
): SensorSampleMsg {
  const msg: SensorSampleMsg = {
    t: 'sp',
    slot,
    seq,
    nx: round3(clamp(sample.normX, 0, 1)),
    rx: round3(clamp(sample.rawMirroredX, 0, 1)),
    src: encodeSource(sample.source),
    ln: sample.isLeaning ? 1 : 0,
    hd: round3(sample.hipDropDelta),
    vd: round3(sample.verticalDelta),
    sw: round3(sample.shoulderWidth),
    bx: round3(clamp(sample.bodyCenterX, 0, 1)),
    jc: Math.round(sample.jogCadenceSpm),
    ji: round3(clamp(sample.jogIntensity, 0, 1)),
    st: sample.stepTriggered || latchedStep ? 1 : 0,
    ts: Math.round(sample.timestampMs)
  };
  if (sample.overlayPoints.activeMid) {
    msg.ay = round3(clamp(sample.overlayPoints.activeMid.y, 0, 1));
  }
  if (sample.overlayPoints.leftWrist) {
    msg.lwx = round3(clamp(sample.overlayPoints.leftWrist.x, 0, 1));
    msg.lwy = round3(clamp(sample.overlayPoints.leftWrist.y, 0, 1));
  }
  if (sample.overlayPoints.rightWrist) {
    msg.rwx = round3(clamp(sample.overlayPoints.rightWrist.x, 0, 1));
    msg.rwy = round3(clamp(sample.overlayPoints.rightWrist.y, 0, 1));
  }
  if (lane) {
    msg.lw = round3(clamp(lane.laneWidth, 0.2, 1));
    msg.lc = round3(clamp(lane.laneCenter, 0.05, 0.95));
  }
  return msg;
}

export function decodeSensorSample(msg: SensorSampleMsg): TrackingSample {
  const source = decodeSource(msg.src);
  const normX = clamp(msg.nx, 0, 1);
  return {
    normX,
    rawMirroredX: clamp(msg.rx, 0, 1),
    source,
    isLeaning: msg.ln === 1,
    confidence: source === 'lost' ? 0 : 0.9,
    hipY: source === 'hips' ? 0.58 + msg.hd : null,
    hipDropDelta: msg.hd,
    verticalDelta: msg.vd,
    shoulderWidth: msg.sw,
    bodyCenterX: clamp(msg.bx, 0, 1),
    shoulderMidY: source === 'lost' ? null : 0.34 + msg.vd,
    jogCadenceSpm: msg.jc,
    jogIntensity: clamp(msg.ji, 0, 1),
    stepTriggered: msg.st === 1,
    overlayPoints: {
      leftHip: null,
      rightHip: null,
      leftShoulder: null,
      rightShoulder: null,
      leftWrist:
        typeof msg.lwx === 'number' && typeof msg.lwy === 'number'
          ? { x: clamp(msg.lwx, 0, 1), y: clamp(msg.lwy, 0, 1) }
          : null,
      rightWrist:
        typeof msg.rwx === 'number' && typeof msg.rwy === 'number'
          ? { x: clamp(msg.rwx, 0, 1), y: clamp(msg.rwy, 0, 1) }
          : null,
      leftKnee: null,
      rightKnee: null,
      activeMid:
        source === 'lost'
          ? null
          : {
              x: clamp(msg.rx, 0, 1),
              y: typeof msg.ay === 'number' ? clamp(msg.ay, 0, 1) : 0.5
            }
    },
    timestampMs: msg.ts
  };
}
