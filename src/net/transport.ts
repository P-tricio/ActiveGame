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
import { getRealtimeDb } from './firebaseConfig';
import {
  generateRoomCode,
  normalizeRoomCode,
  type NetMessage,
  type TransportMode
} from './protocol';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

const WEBRTC_FALLBACK_TIMEOUT_MS = 3500;
const RTDB_REALTIME_MIN_INTERVAL_MS = 25; // ~40 Hz máx si cae a fallback RTDB

export interface PongNetCallbacks {
  onMessage?: (msg: NetMessage) => void;
  onStatusChange?: (mode: TransportMode) => void;
  onPeerConnected?: () => void;
  onPeerDisconnected?: () => void;
}

export class PongNetSession {
  private readonly callbacks: PongNetCallbacks;
  private db: Database | null = null;
  private role: 'host' | 'guest' = 'host';
  private roomCode = '';
  private mode: TransportMode = 'disconnected';
  private serverTimeOffsetMs = 0;
  private rttMs = 35;

  private pc: RTCPeerConnection | null = null;
  private rtChannel: RTCDataChannel | null = null;
  private ctlChannel: RTCDataChannel | null = null;

  private unsubs: Unsubscribe[] = [];
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingSeq = 0;
  private peerEverJoined = false;
  private offerSent = false;
  private offerApplied = false;
  private answerApplied = false;
  private pendingRemoteCandidates: RTCIceCandidateInit[] = [];
  private lastHandledPingId = 0;
  private lastHandledPongId = 0;
  private lastRtdbSendMs = 0;
  private closed = false;

  constructor(callbacks: PongNetCallbacks = {}) {
    this.callbacks = callbacks;
  }

  getRoomCode(): string {
    return this.roomCode;
  }

  getRole(): 'host' | 'guest' {
    return this.role;
  }

  getMode(): TransportMode {
    return this.mode;
  }

  getRttMs(): number {
    return this.rttMs;
  }

  getServerNowMs(): number {
    return Date.now() + this.serverTimeOffsetMs;
  }

  getTransportBadge(): string {
    if (this.mode === 'webrtc') return `P2P · ${Math.round(this.rttMs)} ms`;
    if (this.mode === 'rtdb') return `Nube · ${Math.round(this.rttMs)} ms`;
    if (this.mode === 'connecting') return 'Conectando…';
    if (this.mode === 'peer_lost') return 'Rival desconectado';
    return 'Sin red';
  }

  private setMode(next: TransportMode): void {
    if (this.mode === next) return;
    this.mode = next;
    this.callbacks.onStatusChange?.(next);
  }

  private subscribeServerOffset(db: Database): void {
    const offsetRef = ref(db, '.info/serverTimeOffset');
    const unsub = onValue(offsetRef, (snap) => {
      const val = snap.val();
      if (typeof val === 'number' && Number.isFinite(val)) {
        this.serverTimeOffsetMs = val;
      }
    });
    this.unsubs.push(unsub);
  }

  async createRoom(durationSec: number, speedScale: number): Promise<string> {
    this.close();
    this.closed = false;
    this.role = 'host';
    this.setMode('connecting');

    const db = getRealtimeDb();
    this.db = db;
    this.subscribeServerOffset(db);

    let chosenCode = '';
    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = generateRoomCode();
      const candidateRef = ref(db, `rooms/${candidate}`);
      const snap = await get(candidateRef);
      const val = snap.val() as { updatedAt?: number } | null;
      // Libre si no existe o caducó hace más de 20 min
      if (!val || !val.updatedAt || Date.now() - val.updatedAt > 20 * 60 * 1000) {
        chosenCode = candidate;
        break;
      }
    }
    if (!chosenCode) {
      throw new Error('No se pudo reservar un código de sala libre.');
    }

    this.roomCode = chosenCode;
    const roomRef = ref(db, `rooms/${chosenCode}`);

    await set(roomRef, {
      updatedAt: Date.now(),
      durationSec,
      speedScale,
      hostOnline: true,
      guestOnline: false
    });
    void onDisconnect(roomRef).remove();

    this.setupRtdbFallbackListeners(db, chosenCode, 'host');
    this.initPeerConnection('host', db, chosenCode);

    // Esperar a que el rival entre en la sala
    const guestOnlineRef = child(roomRef, 'guestOnline');
    const unsubGuest = onValue(guestOnlineRef, (snap) => {
      const online = Boolean(snap.val());
      if (online && !this.peerEverJoined) {
        this.peerEverJoined = true;
        this.callbacks.onPeerConnected?.();
        void this.sendOffer(db, chosenCode);
        this.armFallbackTimer();
        this.startPingLoop();
      } else if (!online && this.peerEverJoined && !this.closed) {
        this.setMode('peer_lost');
        this.callbacks.onPeerDisconnected?.();
      }
    });
    this.unsubs.push(unsubGuest);

    return chosenCode;
  }

  async joinRoom(rawCode: string): Promise<{ durationSec: number; speedScale: number }> {
    const code = normalizeRoomCode(rawCode);
    if (code.length !== 4) {
      throw new Error('Introduce un código válido de 4 letras o números.');
    }

    this.close();
    this.closed = false;
    this.role = 'guest';
    this.setMode('connecting');

    const db = getRealtimeDb();
    this.db = db;
    this.subscribeServerOffset(db);

    const roomRef = ref(db, `rooms/${code}`);
    const snap = await get(roomRef);
    const data = snap.val() as {
      updatedAt?: number;
      hostOnline?: boolean;
      guestOnline?: boolean;
      durationSec?: number;
      speedScale?: number;
    } | null;

    if (!data || !data.hostOnline) {
      throw new Error(`No existe ninguna sala activa con el código ${code}.`);
    }
    if (data.guestOnline) {
      throw new Error(`La sala ${code} ya está llena (2 jugadores).`);
    }

    this.roomCode = code;
    this.peerEverJoined = true;

    await update(roomRef, {
      guestOnline: true,
      updatedAt: Date.now()
    });
    void onDisconnect(child(roomRef, 'guestOnline')).set(false);

    this.setupRtdbFallbackListeners(db, code, 'guest');
    this.initPeerConnection('guest', db, code);
    this.armFallbackTimer();
    this.startPingLoop();

    const hostOnlineRef = child(roomRef, 'hostOnline');
    const unsubHost = onValue(hostOnlineRef, (s) => {
      if (!s.val() && !this.closed) {
        this.setMode('peer_lost');
        this.callbacks.onPeerDisconnected?.();
      }
    });
    this.unsubs.push(unsubHost);

    // Escuchar oferta SDP del Host
    const offerRef = ref(db, `rooms/${code}/signal/offer`);
    const unsubOffer = onValue(offerRef, (s) => {
      const offer = s.val() as RTCSessionDescriptionInit | null;
      if (offer && this.pc && !this.offerApplied && !this.pc.currentRemoteDescription) {
        void this.handleIncomingOffer(db, code, offer);
      }
    });
    this.unsubs.push(unsubOffer);

    this.callbacks.onPeerConnected?.();

    return {
      durationSec: typeof data.durationSec === 'number' ? data.durationSec : 60,
      speedScale: typeof data.speedScale === 'number' ? data.speedScale : 1.0
    };
  }

  private initPeerConnection(role: 'host' | 'guest', db: Database, code: string): void {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    this.pendingRemoteCandidates = [];
    this.offerApplied = false;

    const myCandPath = role === 'host' ? 'hostCandidates' : 'guestCandidates';
    const rivalCandPath = role === 'host' ? 'guestCandidates' : 'hostCandidates';

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        void push(ref(db, `rooms/${code}/signal/${myCandPath}`), e.candidate.toJSON());
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        if (!this.closed && this.peerEverJoined && this.mode === 'webrtc') {
          this.setMode('rtdb');
        }
      }
    };

    if (role === 'host') {
      const rt = pc.createDataChannel('rt', { ordered: false, maxRetransmits: 0 });
      const ctl = pc.createDataChannel('ctl', { ordered: true });
      this.attachDataChannels(rt, ctl);

      const answerRef = ref(db, `rooms/${code}/signal/answer`);
      const unsubAnswer = onValue(answerRef, async (s) => {
        const answer = s.val() as RTCSessionDescriptionInit | null;
        if (answer && !this.answerApplied && this.pc) {
          this.answerApplied = true;
          await this.pc.setRemoteDescription(answer);
          for (const cand of this.pendingRemoteCandidates.splice(0)) {
            await this.pc.addIceCandidate(cand).catch(() => undefined);
          }
        }
      });
      this.unsubs.push(unsubAnswer);
    } else {
      pc.ondatachannel = (ev) => {
        if (ev.channel.label === 'rt') {
          this.attachRtChannel(ev.channel);
        } else if (ev.channel.label === 'ctl') {
          this.attachCtlChannel(ev.channel);
        }
      };
    }

    const rivalCandRef = ref(db, `rooms/${code}/signal/${rivalCandPath}`);
    const unsubCands = onChildAdded(rivalCandRef, (s) => {
      const cand = s.val() as RTCIceCandidateInit | null;
      if (!cand || !this.pc) return;
      if (this.pc.remoteDescription) {
        void this.pc.addIceCandidate(cand).catch(() => undefined);
      } else {
        this.pendingRemoteCandidates.push(cand);
      }
    });
    this.unsubs.push(unsubCands);
  }

  private attachDataChannels(rt: RTCDataChannel, ctl: RTCDataChannel): void {
    this.attachRtChannel(rt);
    this.attachCtlChannel(ctl);
  }

  private attachRtChannel(ch: RTCDataChannel): void {
    this.rtChannel = ch;
    ch.onopen = () => {
      if (this.fallbackTimer) {
        clearTimeout(this.fallbackTimer);
        this.fallbackTimer = null;
      }
      this.setMode('webrtc');
    };
    ch.onclose = () => {
      if (!this.closed && this.mode === 'webrtc' && this.peerEverJoined) {
        this.setMode('rtdb');
      }
    };
    ch.onmessage = (e) => this.handleRawWireMessage(e.data as string);
  }

  private attachCtlChannel(ch: RTCDataChannel): void {
    this.ctlChannel = ch;
    ch.onmessage = (e) => this.handleRawWireMessage(e.data as string);
  }

  private async sendOffer(db: Database, code: string): Promise<void> {
    if (!this.pc || this.offerSent) return;
    this.offerSent = true;
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await set(ref(db, `rooms/${code}/signal/offer`), {
      type: offer.type,
      sdp: offer.sdp
    });
  }

  private async handleIncomingOffer(
    db: Database,
    code: string,
    offer: RTCSessionDescriptionInit
  ): Promise<void> {
    if (!this.pc || this.offerApplied) return;
    this.offerApplied = true;
    await this.pc.setRemoteDescription(offer);
    for (const cand of this.pendingRemoteCandidates.splice(0)) {
      await this.pc.addIceCandidate(cand).catch(() => undefined);
    }
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await set(ref(db, `rooms/${code}/signal/answer`), {
      type: answer.type,
      sdp: answer.sdp
    });
  }

  private armFallbackTimer(): void {
    if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
    this.fallbackTimer = setTimeout(() => {
      if (!this.closed && this.mode === 'connecting') {
        this.setMode('rtdb');
      }
    }, WEBRTC_FALLBACK_TIMEOUT_MS);
  }

  private setupRtdbFallbackListeners(db: Database, code: string, role: 'host' | 'guest'): void {
    const rtSubPath = role === 'host' ? 'rt/in' : 'rt/sn';
    const unsubRt = onValue(ref(db, `rooms/${code}/${rtSubPath}`), (s) => {
      const msg = s.val() as NetMessage | null;
      if (msg) {
        // Si llegan datos vía RTDB antes de que cierre WebRTC, permite jugar al instante
        if (this.mode === 'connecting') this.setMode('rtdb');
        this.handleNetMessage(msg);
      }
    });
    this.unsubs.push(unsubRt);

    const pingSubPath = role === 'host' ? 'ping/toHost' : 'ping/toGuest';
    const unsubPing = onValue(ref(db, `rooms/${code}/${pingSubPath}`), (s) => {
      const msg = s.val() as NetMessage | null;
      if (!msg) return;
      if (msg.t === 'pi') {
        if (msg.id <= this.lastHandledPingId) return;
        this.lastHandledPingId = msg.id;
        this.handleNetMessage(msg);
      } else if (msg.t === 'po') {
        if (msg.id <= this.lastHandledPongId) return;
        this.lastHandledPongId = msg.id;
        this.handleNetMessage(msg);
      }
    });
    this.unsubs.push(unsubPing);

    const evSubPath = role === 'host' ? 'ev/toHost' : 'ev/toGuest';
    const unsubEv = onChildAdded(ref(db, `rooms/${code}/${evSubPath}`), (s) => {
      const msg = s.val() as NetMessage | null;
      if (msg) {
        this.handleNetMessage(msg);
      }
    });
    this.unsubs.push(unsubEv);
  }

  private handleRawWireMessage(raw: string): void {
    try {
      const parsed = JSON.parse(raw) as NetMessage;
      this.handleNetMessage(parsed);
    } catch {
      // Ignorar paquete malformado
    }
  }

  private handleNetMessage(msg: NetMessage): void {
    if (msg.t === 'pi') {
      const pong: NetMessage = { t: 'po', id: msg.id, sentAt: msg.sentAt };
      this.sendDirectPingPong(pong);
      return;
    }
    if (msg.t === 'po') {
      const sampleRtt = Math.max(2, Math.min(400, Date.now() - msg.sentAt));
      this.rttMs = this.rttMs * 0.65 + sampleRtt * 0.35;
      return;
    }
    this.callbacks.onMessage?.(msg);
  }

  private sendDirectPingPong(msg: NetMessage): void {
    if (this.rtChannel?.readyState === 'open') {
      try {
        this.rtChannel.send(JSON.stringify(msg));
        return;
      } catch {
        // fallback abajo
      }
    }
    if (this.db && this.roomCode) {
      const targetPing = this.role === 'host' ? 'ping/toGuest' : 'ping/toHost';
      void set(ref(this.db, `rooms/${this.roomCode}/${targetPing}`), msg);
    }
  }

  private startPingLoop(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (this.closed) return;
      this.pingSeq += 1;
      this.sendDirectPingPong({ t: 'pi', id: this.pingSeq, sentAt: Date.now() });
    }, 1000);
  }

  sendRealtime(msg: NetMessage, urgent = false): void {
    if (this.closed) return;
    if (this.rtChannel?.readyState === 'open') {
      if (!urgent && this.rtChannel.bufferedAmount >= 16384) return;
      try {
        this.rtChannel.send(JSON.stringify(msg));
        return;
      } catch {
        // pasa a RTDB
      }
    }
    if (!this.db || !this.roomCode) return;
    const now = performance.now();
    if (!urgent && now - this.lastRtdbSendMs < RTDB_REALTIME_MIN_INTERVAL_MS) return;
    this.lastRtdbSendMs = now;
    const subPath = msg.t === 'in' ? 'rt/in' : 'rt/sn';
    void set(ref(this.db, `rooms/${this.roomCode}/${subPath}`), msg);
  }

  sendReliable(msg: NetMessage): void {
    if (this.closed) return;
    if (this.ctlChannel?.readyState === 'open') {
      try {
        this.ctlChannel.send(JSON.stringify(msg));
        return;
      } catch {
        // pasa a RTDB
      }
    }
    if (!this.db || !this.roomCode) return;
    const targetEv = this.role === 'host' ? 'ev/toGuest' : 'ev/toHost';
    void push(ref(this.db, `rooms/${this.roomCode}/${targetEv}`), msg);
  }

  close(): void {
    this.closed = true;
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs = [];

    try {
      this.rtChannel?.close();
      this.ctlChannel?.close();
      this.pc?.close();
    } catch {
      // Ignorar errores al cerrar RTC
    }
    this.rtChannel = null;
    this.ctlChannel = null;
    this.pc = null;

    if (this.db && this.roomCode) {
      const code = this.roomCode;
      if (this.role === 'host') {
        void remove(ref(this.db, `rooms/${code}`));
      } else {
        void set(ref(this.db, `rooms/${code}/guestOnline`), false);
      }
    }

    this.roomCode = '';
    this.peerEverJoined = false;
    this.offerSent = false;
    this.offerApplied = false;
    this.answerApplied = false;
    this.pendingRemoteCandidates = [];
    this.lastHandledPingId = 0;
    this.lastHandledPongId = 0;
    this.setMode('disconnected');
  }
}
