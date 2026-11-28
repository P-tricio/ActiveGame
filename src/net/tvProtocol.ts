import type {
  BodyHitPoints,
  GameDurationSec,
  GameModeId,
  GamePhase,
  LaneConfig,
  TrackingSample,
  TrackingSource
} from '../types';

export type TvSlot = 'p1' | 'p2';

export interface CompactBodyMsg {
  bx: number;
  hx?: number;
  hy?: number;
  lkx?: number;
  lky?: number;
  rkx?: number;
  rky?: number;
  lfx?: number;
  lfy?: number;
  rfx?: number;
  rfy?: number;
}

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
  hx?: number;
  hy?: number;
  lkx?: number;
  lky?: number;
  rkx?: number;
  rky?: number;
  lfx?: number;
  lfy?: number;
  rfx?: number;
  rfy?: number;
  p2b?: CompactBodyMsg;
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
    timestampMs: 0
  };
}

function encodeBodyToCompact(body: BodyHitPoints): CompactBodyMsg {
  const out: CompactBodyMsg = { bx: round3(clamp(body.bodyX, 0, 1)) };
  if (body.head) {
    out.hx = round3(clamp(body.head.x, 0, 1));
    out.hy = round3(clamp(body.head.y, 0, 1));
  }
  if (body.leftKnee) {
    out.lkx = round3(clamp(body.leftKnee.x, 0, 1));
    out.lky = round3(clamp(body.leftKnee.y, 0, 1));
  }
  if (body.rightKnee) {
    out.rkx = round3(clamp(body.rightKnee.x, 0, 1));
    out.rky = round3(clamp(body.rightKnee.y, 0, 1));
  }
  if (body.leftFoot) {
    out.lfx = round3(clamp(body.leftFoot.x, 0, 1));
    out.lfy = round3(clamp(body.leftFoot.y, 0, 1));
  }
  if (body.rightFoot) {
    out.rfx = round3(clamp(body.rightFoot.x, 0, 1));
    out.rfy = round3(clamp(body.rightFoot.y, 0, 1));
  }
  return out;
}

function pt(x?: number, y?: number): { x: number; y: number } | null {
  return typeof x === 'number' && typeof y === 'number'
    ? { x: clamp(x, 0, 1), y: clamp(y, 0, 1) }
    : null;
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
  const op = sample.overlayPoints;
  if (op.activeMid) {
    msg.ay = round3(clamp(op.activeMid.y, 0, 1));
  }
  if (op.leftWrist) {
    msg.lwx = round3(clamp(op.leftWrist.x, 0, 1));
    msg.lwy = round3(clamp(op.leftWrist.y, 0, 1));
  }
  if (op.rightWrist) {
    msg.rwx = round3(clamp(op.rightWrist.x, 0, 1));
    msg.rwy = round3(clamp(op.rightWrist.y, 0, 1));
  }
  if (op.head) {
    msg.hx = round3(clamp(op.head.x, 0, 1));
    msg.hy = round3(clamp(op.head.y, 0, 1));
  }
  if (op.leftKnee) {
    msg.lkx = round3(clamp(op.leftKnee.x, 0, 1));
    msg.lky = round3(clamp(op.leftKnee.y, 0, 1));
  }
  if (op.rightKnee) {
    msg.rkx = round3(clamp(op.rightKnee.x, 0, 1));
    msg.rky = round3(clamp(op.rightKnee.y, 0, 1));
  }
  if (op.leftFoot) {
    msg.lfx = round3(clamp(op.leftFoot.x, 0, 1));
    msg.lfy = round3(clamp(op.leftFoot.y, 0, 1));
  }
  if (op.rightFoot) {
    msg.rfx = round3(clamp(op.rightFoot.x, 0, 1));
    msg.rfy = round3(clamp(op.rightFoot.y, 0, 1));
  }
  if (sample.extraPlayers?.[0]) {
    msg.p2b = encodeBodyToCompact(sample.extraPlayers[0]);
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
  const extraPlayers: BodyHitPoints[] | undefined = msg.p2b
    ? [
        {
          bodyX: clamp(msg.p2b.bx, 0, 1),
          head: pt(msg.p2b.hx, msg.p2b.hy),
          leftKnee: pt(msg.p2b.lkx, msg.p2b.lky),
          rightKnee: pt(msg.p2b.rkx, msg.p2b.rky),
          leftFoot: pt(msg.p2b.lfx, msg.p2b.lfy),
          rightFoot: pt(msg.p2b.rfx, msg.p2b.rfy)
        }
      ]
    : undefined;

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
      head: pt(msg.hx, msg.hy),
      leftHip: null,
      rightHip: null,
      leftShoulder: null,
      rightShoulder: null,
      leftWrist: pt(msg.lwx, msg.lwy),
      rightWrist: pt(msg.rwx, msg.rwy),
      leftKnee: pt(msg.lkx, msg.lky),
      rightKnee: pt(msg.rkx, msg.rky),
      leftFoot: pt(msg.lfx, msg.lfy),
      rightFoot: pt(msg.rfx, msg.rfy),
      activeMid:
        source === 'lost'
          ? null
          : {
              x: clamp(msg.rx, 0, 1),
              y: typeof msg.ay === 'number' ? clamp(msg.ay, 0, 1) : 0.5
            }
    },
    extraPlayers,
    timestampMs: msg.ts
  };
}
