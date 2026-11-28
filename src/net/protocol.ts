export const PUBLIC_APP_URL = 'https://activegame.web.app';
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
}

export interface GuestInputMsg {
  t: 'in';
  m?: number;
  seq: number;
  normX: number;
  vx: number;
  power: boolean;
  sentAt: number;
}

export interface HostSnapshotMsg {
  t: 'sn';
  m?: number;
  tick: number;
  bx: number;
  by: number;
  bvx: number;
  bvy: number;
  hx: number;
  hvx?: number;
  gx: number;
  hs: number;
  gs: number;
  rem: number;
  hFire: number;
  gFire: number;
  rally: number;
  sentAt: number;
}

export interface ControlEventMsg {
  t: 'ev';
  kind: 'ready' | 'start' | 'goal' | 'hit' | 'pause' | 'resume' | 'rematch' | 'leave' | 'match_end';
  from: 'host' | 'guest';
  matchId?: number;
  startAtMs?: number;
  scorer?: 'host' | 'guest';
  durationSec?: number;
  speedScale?: number;
  hostScore?: number;
  guestScore?: number;
}

export interface PingMsg {
  t: 'pi';
  id: number;
  sentAt: number;
}

export interface PongMsg {
  t: 'po';
  id: number;
  sentAt: number;
}

export type NetMessage = GuestInputMsg | HostSnapshotMsg | ControlEventMsg | PingMsg | PongMsg;

export type TransportMode = 'connecting' | 'webrtc' | 'rtdb' | 'peer_lost' | 'disconnected';
