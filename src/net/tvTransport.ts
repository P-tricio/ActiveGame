import {
  child,
  get,
  onChildAdded,
  onDisconnect,
  onValue,
  push,
  ref,
  remove,
  set,
  update,
  type Database,
  type Unsubscribe
} from 'firebase/database';
import type { LaneConfig, TrackingSample } from '../types';
import { getRealtimeDb } from './firebaseConfig';
import { generateRoomCode, normalizeRoomCode, type TransportMode } from './protocol';
import {
  createEmptyTrackingSample,
  decodeSensorSample,
  type SensorCommandMsg,
  type SensorSampleMsg,
  type TvSlot,
  type TvStateMsg,
  type TvWireMessage
} from './tvProtocol';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

const WEBRTC_FALLBACK_TIMEOUT_MS = 2000;
const RTDB_SENSOR_MIN_INTERVAL_MS = 25;
const SAMPLE_STALE_MS = 1200;

export type TvSlotStatus = 'offline' | 'loading_camera' | 'connecting' | 'ready';

interface SlotPeerState {
  slot: TvSlot;
  connected: boolean;
  cameraReady: boolean;
  mode: TransportMode;
  rttMs: number;
  pc: RTCPeerConnection | null;
  rtChannel: RTCDataChannel | null;
  ctlChannel: RTCDataChannel | null;
  fallbackTimer: ReturnType<typeof setTimeout> | null;
  offerSent: boolean;
  answerApplied: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  unsubs: Unsubscribe[];
  lastSeq: number;
  lastSample: TrackingSample;
  laneConfig: LaneConfig;
  lastSampleAtMs: number;
  lastPingId: number;
}

function createSlotState(slot: TvSlot): SlotPeerState {
  return {
    slot,
    connected: false,
    cameraReady: false,
    mode: 'disconnected',
    rttMs: 25,
    pc: null,
    rtChannel: null,
    ctlChannel: null,
    fallbackTimer: null,
    offerSent: false,
    answerApplied: false,
    pendingCandidates: [],
    unsubs: [],
    lastSeq: 0,
    lastSample: createEmptyTrackingSample(),
    laneConfig: { laneWidth: 0.6, laneCenter: 0.5 },
    lastSampleAtMs: 0,
    lastPingId: 0
  };
}

export interface TvHostCallbacks {
  onCommand?: (cmd: SensorCommandMsg) => void;
  onSlotsChange?: () => void;
  onRemoteVideoStream?: (stream: MediaStream | null) => void;
}

export class TvHostSession {
  private readonly callbacks: TvHostCallbacks;
  private db: Database | null = null;
  private roomCode = '';
  private closed = false;
  private unsubs: Unsubscribe[] = [];
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingSeq = 0;
  private lastTvState: TvStateMsg | null = null;

  private readonly slots: Record<TvSlot, SlotPeerState> = {
    p1: createSlotState('p1'),
    p2: createSlotState('p2')
  };

  constructor(callbacks: TvHostCallbacks = {}) {
    this.callbacks = callbacks;
  }

  getRoomCode(): string {
    return this.roomCode;
  }

  isSlotConnected(slot: TvSlot): boolean {
    return this.slots[slot].connected;
  }

  getSlotStatus(slot: TvSlot): TvSlotStatus {
    const s = this.slots[slot];
    if (!s.connected) return 'offline';
    if (!s.cameraReady) return 'loading_camera';
    if (s.mode === 'connecting') return 'connecting';
    return 'ready';
  }

  getSlotBadge(slot: TvSlot): string {
    const s = this.slots[slot];
    if (!s.connected) return 'Sin sensor';
    if (!s.cameraReady) return 'Cargando cámara…';
    if (s.mode === 'webrtc') return `P2P · ${Math.round(s.rttMs)} ms`;
    if (s.mode === 'rtdb') return `Nube · ${Math.round(s.rttMs)} ms`;
    return 'Enlazando P2P…';
  }

  getLatestSample(slot: TvSlot): TrackingSample {
    const s = this.slots[slot];
    if (!s.connected || performance.now() - s.lastSampleAtMs > SAMPLE_STALE_MS) {
      return createEmptyTrackingSample();
    }
    return s.lastSample;
  }

  getSlotLaneConfig(slot: TvSlot): LaneConfig {
    return { ...this.slots[slot].laneConfig };
  }

  async createTvRoom(): Promise<string> {
    this.close();
    this.closed = false;

    const db = getRealtimeDb();
    this.db = db;

    let chosenCode = '';
    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = generateRoomCode();
      const snap = await get(ref(db, `rooms/${candidate}`));
      const val = snap.val() as { updatedAt?: number } | null;
      if (!val || !val.updatedAt || Date.now() - val.updatedAt > 20 * 60 * 1000) {
        chosenCode = candidate;
        break;
      }
    }
    if (!chosenCode) {
      throw new Error('No se pudo reservar un código para el modo TV.');
    }

    this.roomCode = chosenCode;
    const roomRef = ref(db, `rooms/${chosenCode}`);
    await set(roomRef, {
      updatedAt: Date.now(),
      roomType: 'tv',
      tvOnline: true,
      slots: {
        p1: { online: false },
        p2: { online: false }
      }
    });
    void onDisconnect(roomRef).remove();

    const unsubCmd = onChildAdded(ref(db, `rooms/${chosenCode}/cmd`), (snap) => {
      const val = snap.val() as TvWireMessage | null;
      if (val && val.t === 'cmd') {
        this.callbacks.onCommand?.(val);
      }
    });
    this.unsubs.push(unsubCmd);

    this.watchSlot(db, chosenCode, 'p1');
    this.watchSlot(db, chosenCode, 'p2');

    this.pingTimer = setInterval(() => {
      if (this.closed) return;
      this.pingSeq += 1;
      for (const slot of ['p1', 'p2'] as const) {
        if (this.slots[slot].connected) {
          this.sendPingToSlot(slot, { t: 'pi', slot, id: this.pingSeq, sentAt: Date.now() });
        }
      }
    }, 1200);

    return chosenCode;
  }

  broadcastTvState(state: TvStateMsg): void {
    this.lastTvState = state;
    if (this.closed) return;
    const raw = JSON.stringify(state);
    for (const slot of ['p1', 'p2'] as const) {
      const ch = this.slots[slot].ctlChannel;
      if (ch?.readyState === 'open') {
        try {
          ch.send(raw);
        } catch {
          // fallback abajo
        }
      }
    }
    if (this.db && this.roomCode) {
      void set(ref(this.db, `rooms/${this.roomCode}/tvState`), state);
    }
  }

  private watchSlot(db: Database, code: string, slot: TvSlot): void {
    const slotRef = ref(db, `rooms/${code}/slots/${slot}`);
    const unsub = onValue(slotRef, (snap) => {
      const val = snap.val() as { online?: boolean; cameraReady?: boolean } | null;
      const online = Boolean(val?.online);
      const camReady = Boolean(val?.cameraReady);
      const st = this.slots[slot];

      if (online && !st.connected) {
        st.connected = true;
        st.cameraReady = camReady;
        st.mode = 'connecting';
        this.setupSlotPeer(db, code, slot);
        if (this.lastTvState) {
          this.broadcastTvState(this.lastTvState);
        }
        this.callbacks.onSlotsChange?.();
      } else if (online && st.connected && st.cameraReady !== camReady) {
        st.cameraReady = camReady;
        this.callbacks.onSlotsChange?.();
      } else if (!online && st.connected && !this.closed) {
        this.teardownSlotPeer(slot);
        this.callbacks.onSlotsChange?.();
      }
    });
    this.unsubs.push(unsub);
  }

  private teardownSlotPeer(slot: TvSlot): void {
    const st = this.slots[slot];
    if (st.fallbackTimer) {
      clearTimeout(st.fallbackTimer);
      st.fallbackTimer = null;
    }
    for (const u of st.unsubs) u();
    st.unsubs = [];
    try {
      st.rtChannel?.close();
      st.ctlChannel?.close();
      st.pc?.close();
    } catch {
      // Ignorar
    }
    this.slots[slot] = createSlotState(slot);
    if (slot === 'p1') {
      this.callbacks.onRemoteVideoStream?.(null);
    }
  }

  private setupSlotPeer(db: Database, code: string, slot: TvSlot): void {
    const st = this.slots[slot];
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    st.pc = pc;

    if (slot === 'p1') {
      try {
        if (typeof pc.addTransceiver === 'function') {
          pc.addTransceiver('video', { direction: 'recvonly' });
        }
      } catch {
        // Navegador sin soporte de transceptores de vídeo
      }
      pc.ontrack = (ev) => {
        if (ev.track.kind !== 'video') return;
        const stream = ev.streams[0] ?? new MediaStream([ev.track]);
        this.callbacks.onRemoteVideoStream?.(stream);
      };
    }

    const rt = pc.createDataChannel('rt', { ordered: false, maxRetransmits: 0 });
    const ctl = pc.createDataChannel('ctl', { ordered: true });
    st.rtChannel = rt;
    st.ctlChannel = ctl;

    rt.onopen = () => {
      if (st.fallbackTimer) {
        clearTimeout(st.fallbackTimer);
        st.fallbackTimer = null;
      }
      st.mode = 'webrtc';
      this.callbacks.onSlotsChange?.();
    };
    rt.onclose = () => {
      if (!this.closed && st.connected && st.mode === 'webrtc') {
        st.mode = 'rtdb';
        this.callbacks.onSlotsChange?.();
      }
    };
    rt.onmessage = (e) => this.handleSlotRawMessage(slot, e.data as string);

    ctl.onopen = () => {
      if (this.lastTvState) {
        try {
          ctl.send(JSON.stringify(this.lastTvState));
        } catch {
          // Ignorar
        }
      }
    };
    ctl.onmessage = (e) => this.handleSlotRawMessage(slot, e.data as string);

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        void push(ref(db, `rooms/${code}/signal/${slot}/tvCandidates`), e.candidate.toJSON());
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        if (!this.closed && st.connected && st.mode === 'webrtc') {
          st.mode = 'rtdb';
          this.callbacks.onSlotsChange?.();
        }
        if (slot === 'p1' && pc.connectionState === 'failed') {
          this.callbacks.onRemoteVideoStream?.(null);
        }
      }
    };

    const unsubAnswer = onValue(ref(db, `rooms/${code}/signal/${slot}/answer`), async (s) => {
      const answer = s.val() as RTCSessionDescriptionInit | null;
      if (answer && !st.answerApplied && st.pc) {
        st.answerApplied = true;
        await st.pc.setRemoteDescription(answer);
        for (const cand of st.pendingCandidates.splice(0)) {
          await st.pc.addIceCandidate(cand).catch(() => undefined);
        }
      }
    });
    st.unsubs.push(unsubAnswer);

    const unsubCands = onChildAdded(
      ref(db, `rooms/${code}/signal/${slot}/sensorCandidates`),
      (s) => {
        const cand = s.val() as RTCIceCandidateInit | null;
        if (!cand || !st.pc) return;
        if (st.pc.remoteDescription) {
          void st.pc.addIceCandidate(cand).catch(() => undefined);
        } else {
          st.pendingCandidates.push(cand);
        }
      }
    );
    st.unsubs.push(unsubCands);

    const unsubRtFallback = onValue(ref(db, `rooms/${code}/rt/${slot}`), (s) => {
      const msg = s.val() as TvWireMessage | null;
      if (msg && msg.t === 'sp') {
        if (st.mode === 'connecting') {
          st.mode = 'rtdb';
          this.callbacks.onSlotsChange?.();
        }
        this.applyIncomingSample(slot, msg);
      }
    });
    st.unsubs.push(unsubRtFallback);

    const unsubPongFallback = onValue(ref(db, `rooms/${code}/ping/${slot}/toTv`), (s) => {
      const msg = s.val() as TvWireMessage | null;
      if (msg && msg.t === 'po') {
        this.handleWireMsg(slot, msg);
      }
    });
    st.unsubs.push(unsubPongFallback);

    st.fallbackTimer = setTimeout(() => {
      if (!this.closed && st.connected && st.mode === 'connecting') {
        st.mode = 'rtdb';
        this.callbacks.onSlotsChange?.();
      }
    }, WEBRTC_FALLBACK_TIMEOUT_MS);

    void this.sendOfferForSlot(db, code, slot);
  }

  private async sendOfferForSlot(db: Database, code: string, slot: TvSlot): Promise<void> {
    const st = this.slots[slot];
    if (!st.pc || st.offerSent) return;
    st.offerSent = true;
    const offer = await st.pc.createOffer();
    await st.pc.setLocalDescription(offer);
    await set(ref(db, `rooms/${code}/signal/${slot}/offer`), {
      type: offer.type,
      sdp: offer.sdp
    });
  }

  private handleSlotRawMessage(slot: TvSlot, raw: string): void {
    try {
      const parsed = JSON.parse(raw) as TvWireMessage;
      this.handleWireMsg(slot, parsed);
    } catch {
      // Paquete inválido
    }
  }

  private handleWireMsg(slot: TvSlot, msg: TvWireMessage): void {
    if (msg.t === 'sp') {
      this.applyIncomingSample(slot, msg);
      return;
    }
    if (msg.t === 'cmd') {
      this.callbacks.onCommand?.(msg);
      return;
    }
    if (msg.t === 'po') {
      const st = this.slots[slot];
      if (msg.id <= st.lastPingId) return;
      st.lastPingId = msg.id;
      const sampleRtt = Math.max(2, Math.min(400, Date.now() - msg.sentAt));
      st.rttMs = st.rttMs * 0.65 + sampleRtt * 0.35;
    }
  }

  private applyIncomingSample(slot: TvSlot, msg: SensorSampleMsg): void {
    const st = this.slots[slot];
    if (msg.seq <= st.lastSeq) return;
    st.lastSeq = msg.seq;
    st.lastSample = decodeSensorSample(msg);
    if (typeof msg.lw === 'number' && typeof msg.lc === 'number') {
      st.laneConfig = { laneWidth: msg.lw, laneCenter: msg.lc };
    }
    st.lastSampleAtMs = performance.now();
  }

  private sendPingToSlot(slot: TvSlot, msg: TvWireMessage): void {
    const st = this.slots[slot];
    if (st.rtChannel?.readyState === 'open') {
      try {
        st.rtChannel.send(JSON.stringify(msg));
        return;
      } catch {
        // Fallback RTDB
      }
    }
    if (this.db && this.roomCode) {
      void set(ref(this.db, `rooms/${this.roomCode}/ping/${slot}/toSensor`), msg);
    }
  }

  close(): void {
    this.closed = true;
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    for (const u of this.unsubs) u();
    this.unsubs = [];

    this.teardownSlotPeer('p1');
    this.teardownSlotPeer('p2');

    if (this.db && this.roomCode) {
      void remove(ref(this.db, `rooms/${this.roomCode}`));
    }
    this.roomCode = '';
    this.lastTvState = null;
  }
}

export interface PhoneSensorCallbacks {
  onTvState?: (state: TvStateMsg) => void;
  onStatusChange?: (mode: TransportMode) => void;
  onTvDisconnected?: () => void;
}

export class PhoneSensorSession {
  private readonly callbacks: PhoneSensorCallbacks;
  private db: Database | null = null;
  private roomCode = '';
  private slot: TvSlot = 'p1';
  private mode: TransportMode = 'disconnected';
  private closed = false;

  private pc: RTCPeerConnection | null = null;
  private rtChannel: RTCDataChannel | null = null;
  private ctlChannel: RTCDataChannel | null = null;
  private localVideoTrack: MediaStreamTrack | null = null;
  private videoSender: RTCRtpSender | null = null;
  private unsubs: Unsubscribe[] = [];
  private pendingRemoteCandidates: RTCIceCandidateInit[] = [];
  private offerApplied = false;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRtdbSendMs = 0;

  constructor(callbacks: PhoneSensorCallbacks = {}) {
    this.callbacks = callbacks;
  }

  getSlot(): TvSlot {
    return this.slot;
  }

  getRoomCode(): string {
    return this.roomCode;
  }

  getMode(): TransportMode {
    return this.mode;
  }

  getTransportBadge(): string {
    if (this.mode === 'webrtc') return 'P2P · Baja latencia';
    if (this.mode === 'rtdb') return 'Nube · RTDB';
    if (this.mode === 'connecting') return 'Conectando TV…';
    if (this.mode === 'peer_lost') return 'TV desconectada';
    return 'Sin red';
  }

  setCameraReady(ready: boolean): void {
    if (this.closed || !this.db || !this.roomCode) return;
    void set(ref(this.db, `rooms/${this.roomCode}/slots/${this.slot}/cameraReady`), ready);
  }

  setLocalVideoStream(stream: MediaStream | null): void {
    const track = stream?.getVideoTracks()[0] ?? null;
    this.localVideoTrack = track;
    if (this.closed || this.slot !== 'p1' || !this.videoSender) return;
    if (track && track.readyState === 'live') {
      void this.attachVideoTrackToSender(this.videoSender, track);
    } else {
      void this.videoSender.replaceTrack(null).catch(() => undefined);
    }
  }

  private async applyVideoEncodingCaps(sender: RTCRtpSender): Promise<void> {
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = 300_000;
      params.encodings[0].maxFramerate = 15;
      params.encodings[0].scaleResolutionDownBy = 2;
      await sender.setParameters(params);
    } catch {
      // Algunos dispositivos móviles ignoran o restringen parámetros parciales
    }
  }

  private async attachVideoTrackToSender(
    sender: RTCRtpSender,
    track: MediaStreamTrack
  ): Promise<void> {
    try {
      await sender.replaceTrack(track);
      await this.applyVideoEncodingCaps(sender);
    } catch {
      // Continuar sin bloquear los canales de control a 60 Hz
    }
  }

  private setMode(next: TransportMode): void {
    if (this.mode === next) return;
    this.mode = next;
    this.callbacks.onStatusChange?.(next);
  }

  async joinTvRoom(
    rawCode: string,
    cameraReady = false,
    localStream: MediaStream | null = null
  ): Promise<TvSlot> {
    const code = normalizeRoomCode(rawCode);
    if (code.length !== 4) {
      throw new Error('Código de sala TV inválido.');
    }

    this.close();
    this.closed = false;
    this.localVideoTrack = localStream?.getVideoTracks()[0] ?? null;
    this.setMode('connecting');

    const db = getRealtimeDb();
    this.db = db;

    const roomRef = ref(db, `rooms/${code}`);
    const snap = await get(roomRef);
    const data = snap.val() as {
      roomType?: string;
      tvOnline?: boolean;
      slots?: { p1?: { online?: boolean }; p2?: { online?: boolean } };
    } | null;

    if (!data || data.roomType !== 'tv' || !data.tvOnline) {
      throw new Error(`No hay ninguna TV esperando en la sala ${code}.`);
    }

    const p1Busy = Boolean(data.slots?.p1?.online);
    const p2Busy = Boolean(data.slots?.p2?.online);
    if (p1Busy && p2Busy) {
      throw new Error(`La TV (${code}) ya tiene 2 sensores conectados.`);
    }

    const chosenSlot: TvSlot = p1Busy ? 'p2' : 'p1';
    this.slot = chosenSlot;
    this.roomCode = code;

    await update(ref(db, `rooms/${code}/slots/${chosenSlot}`), {
      online: true,
      cameraReady
    });
    await update(roomRef, { updatedAt: Date.now() });
    void onDisconnect(child(roomRef, `slots/${chosenSlot}/online`)).set(false);

    const unsubTvOnline = onValue(child(roomRef, 'tvOnline'), (s) => {
      if (!s.val() && !this.closed) {
        this.setMode('peer_lost');
        this.callbacks.onTvDisconnected?.();
      }
    });
    this.unsubs.push(unsubTvOnline);

    const unsubTvState = onValue(child(roomRef, 'tvState'), (s) => {
      const val = s.val() as TvStateMsg | null;
      if (val && val.t === 'tv') {
        this.callbacks.onTvState?.(val);
      }
    });
    this.unsubs.push(unsubTvState);

    this.initPeer(db, code, chosenSlot);

    this.fallbackTimer = setTimeout(() => {
      if (!this.closed && this.mode === 'connecting') {
        this.setMode('rtdb');
      }
    }, WEBRTC_FALLBACK_TIMEOUT_MS);

    return chosenSlot;
  }

  private initPeer(db: Database, code: string, slot: TvSlot): void {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    this.pendingRemoteCandidates = [];
    this.offerApplied = false;

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        void push(
          ref(db, `rooms/${code}/signal/${slot}/sensorCandidates`),
          e.candidate.toJSON()
        );
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        if (!this.closed && this.mode === 'webrtc') {
          this.setMode('rtdb');
        }
      }
    };

    pc.ondatachannel = (ev) => {
      if (ev.channel.label === 'rt') {
        this.rtChannel = ev.channel;
        ev.channel.onopen = () => {
          if (this.fallbackTimer) {
            clearTimeout(this.fallbackTimer);
            this.fallbackTimer = null;
          }
          this.setMode('webrtc');
        };
        ev.channel.onclose = () => {
          if (!this.closed && this.mode === 'webrtc') {
            this.setMode('rtdb');
          }
        };
        ev.channel.onmessage = (e) => this.handleRawMsg(e.data as string);
      } else if (ev.channel.label === 'ctl') {
        this.ctlChannel = ev.channel;
        ev.channel.onmessage = (e) => this.handleRawMsg(e.data as string);
      }
    };

    const unsubOffer = onValue(ref(db, `rooms/${code}/signal/${slot}/offer`), async (s) => {
      const offer = s.val() as RTCSessionDescriptionInit | null;
      if (offer && this.pc && !this.offerApplied && !this.pc.currentRemoteDescription) {
        this.offerApplied = true;
        await this.pc.setRemoteDescription(offer);
        if (slot === 'p1' && typeof this.pc.getTransceivers === 'function') {
          const videoTransceiver = this.pc
            .getTransceivers()
            .find((t) => t.receiver.track?.kind === 'video');
          if (videoTransceiver) {
            try {
              videoTransceiver.direction = 'sendonly';
            } catch {
              // Ignorar si es de solo lectura
            }
            this.videoSender = videoTransceiver.sender;
            if (this.localVideoTrack && this.localVideoTrack.readyState === 'live') {
              await this.attachVideoTrackToSender(this.videoSender, this.localVideoTrack);
            }
          }
        }
        for (const cand of this.pendingRemoteCandidates.splice(0)) {
          await this.pc.addIceCandidate(cand).catch(() => undefined);
        }
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        await set(ref(db, `rooms/${code}/signal/${slot}/answer`), {
          type: answer.type,
          sdp: answer.sdp
        });
      }
    });
    this.unsubs.push(unsubOffer);

    const unsubCands = onChildAdded(
      ref(db, `rooms/${code}/signal/${slot}/tvCandidates`),
      (s) => {
        const cand = s.val() as RTCIceCandidateInit | null;
        if (!cand || !this.pc) return;
        if (this.pc.remoteDescription) {
          void this.pc.addIceCandidate(cand).catch(() => undefined);
        } else {
          this.pendingRemoteCandidates.push(cand);
        }
      }
    );
    this.unsubs.push(unsubCands);

    const unsubPing = onValue(ref(db, `rooms/${code}/ping/${slot}/toSensor`), (s) => {
      const msg = s.val() as TvWireMessage | null;
      if (msg && msg.t === 'pi') {
        void set(ref(db, `rooms/${code}/ping/${slot}/toTv`), {
          t: 'po',
          slot,
          id: msg.id,
          sentAt: msg.sentAt
        });
      }
    });
    this.unsubs.push(unsubPing);
  }

  private handleRawMsg(raw: string): void {
    try {
      const parsed = JSON.parse(raw) as TvWireMessage;
      if (parsed.t === 'pi') {
        const pong: TvWireMessage = {
          t: 'po',
          slot: this.slot,
          id: parsed.id,
          sentAt: parsed.sentAt
        };
        if (this.rtChannel?.readyState === 'open') {
          this.rtChannel.send(JSON.stringify(pong));
        }
        return;
      }
      if (parsed.t === 'tv') {
        this.callbacks.onTvState?.(parsed);
      }
    } catch {
      // Ignorar
    }
  }

  sendSample(msg: SensorSampleMsg): void {
    if (this.closed) return;
    if (this.rtChannel?.readyState === 'open') {
      if (this.rtChannel.bufferedAmount >= 16384) return;
      try {
        this.rtChannel.send(JSON.stringify(msg));
        return;
      } catch {
        // Fallback RTDB
      }
    }
    if (!this.db || !this.roomCode) return;
    const now = performance.now();
    if (now - this.lastRtdbSendMs < RTDB_SENSOR_MIN_INTERVAL_MS) return;
    this.lastRtdbSendMs = now;
    void set(ref(this.db, `rooms/${this.roomCode}/rt/${this.slot}`), msg);
  }

  sendCommand(cmd: Omit<SensorCommandMsg, 't' | 'slot'>): void {
    if (this.closed) return;
    const payload: SensorCommandMsg = {
      t: 'cmd',
      slot: this.slot,
      ...cmd
    };
    if (this.ctlChannel?.readyState === 'open') {
      try {
        this.ctlChannel.send(JSON.stringify(payload));
        return;
      } catch {
        // Fallback RTDB
      }
    }
    if (!this.db || !this.roomCode) return;
    void push(ref(this.db, `rooms/${this.roomCode}/cmd`), payload);
  }

  close(): void {
    this.closed = true;
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    for (const u of this.unsubs) u();
    this.unsubs = [];
    try {
      this.rtChannel?.close();
      this.ctlChannel?.close();
      this.pc?.close();
    } catch {
      // Ignorar
    }
    this.rtChannel = null;
    this.ctlChannel = null;
    this.videoSender = null;
    this.localVideoTrack = null;
    this.pc = null;
    this.pendingRemoteCandidates = [];
    this.offerApplied = false;

    if (this.db && this.roomCode) {
      void set(ref(this.db, `rooms/${this.roomCode}/slots/${this.slot}/online`), false);
    }
    this.roomCode = '';
    this.setMode('disconnected');
  }
}
