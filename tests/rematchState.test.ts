import { describe, expect, it } from 'vitest';
import { PongRematchCoordinator } from '../src/net/rematchState';

describe('PongRematchCoordinator', () => {
  it('completa flujo mutuo normal: solicitud local espera al rival y al recibir rematch avanza matchId', () => {
    const coord = new PongRematchCoordinator();
    expect(coord.matchId).toBe(1);
    expect(coord.getSummaryUiState()).toBe('idle');

    const localReq = coord.requestLocalRematch();
    expect(localReq).toEqual({
      requestedMatchId: 1,
      shouldStartRematch: false,
      nextMatchId: 1
    });
    expect(coord.getSummaryUiState()).toBe('waiting_rival');

    const remoteRes = coord.receiveRemoteRematch(1);
    expect(remoteRes).toEqual({
      shouldStartRematch: true,
      nextMatchId: 2
    });
    expect(coord.matchId).toBe(2);
    expect(coord.getSummaryUiState()).toBe('idle');
  });

  it('completa flujo inverso: rival solicita primero y al aceptar local arranca revancha', () => {
    const coord = new PongRematchCoordinator();

    const remoteFirst = coord.receiveRemoteRematch(1);
    expect(remoteFirst).toEqual({
      shouldStartRematch: false,
      nextMatchId: 1
    });
    expect(coord.getSummaryUiState()).toBe('rival_requested');

    const accept = coord.requestLocalRematch();
    expect(accept).toEqual({
      requestedMatchId: 1,
      shouldStartRematch: true,
      nextMatchId: 2
    });
    expect(coord.matchId).toBe(2);
    expect(coord.getSummaryUiState()).toBe('idle');
  });

  it('maneja carrera al terminar partida cuando rival pide rematch antes de que local pulse', () => {
    const host = new PongRematchCoordinator();
    const guest = new PongRematchCoordinator();

    // Guest termina milisegundos antes y pide revancha de partida 1
    const gReq = guest.requestLocalRematch();
    expect(gReq.shouldStartRematch).toBe(false);
    expect(guest.getSummaryUiState()).toBe('waiting_rival');

    // Host recibe la solicitud mientras cierra summary y muestra rival_requested
    const hRecv = host.receiveRemoteRematch(gReq.requestedMatchId);
    expect(hRecv.shouldStartRematch).toBe(false);
    expect(host.getSummaryUiState()).toBe('rival_requested');

    // Host acepta -> arranca en matchId 2 y envía rematch(1) a Guest
    const hAccept = host.requestLocalRematch();
    expect(hAccept.shouldStartRematch).toBe(true);
    expect(host.matchId).toBe(2);

    const gStart = guest.receiveRemoteRematch(hAccept.requestedMatchId);
    expect(gStart.shouldStartRematch).toBe(true);
    expect(guest.matchId).toBe(2);
  });

  it('evita deadlock en ready si el rival calibra la nueva generación antes que el jugador local', () => {
    const coord = new PongRematchCoordinator();

    // Rival ya pasó a matchId 2 y envió ready(2) antes de que este cliente avance desde 1
    coord.receiveRemoteReady(2);
    expect(coord.isRemoteReady()).toBe(true);

    // Ahora este cliente completa la revancha y avanza a matchId 2
    coord.requestLocalRematch();
    coord.receiveRemoteRematch(1);
    expect(coord.matchId).toBe(2);
    expect(coord.isLocalReady()).toBe(false);
    expect(coord.isRemoteReady()).toBe(true);

    const readyId = coord.markLocalReady();
    expect(readyId).toBe(2);
    expect(coord.isBothReady()).toBe(true);
  });

  it('marca salida del rival e ignora solicitudes/mensajes obsoletos tras peer_left', () => {
    const coord = new PongRematchCoordinator();
    coord.requestLocalRematch();
    coord.receiveRemoteRematch(1); // matchId = 2

    // Ignorar paquete viejo del matchId 1
    const stale = coord.receiveRemoteRematch(1);
    expect(stale).toEqual({ shouldStartRematch: false, nextMatchId: 2 });

    coord.markPeerLeft();
    expect(coord.peerLeft).toBe(true);
    expect(coord.getSummaryUiState()).toBe('peer_left');
    expect(coord.requestLocalRematch()).toEqual({
      requestedMatchId: 2,
      shouldStartRematch: false,
      nextMatchId: 2
    });
  });

  it('acumula el marcador de serie entre revanchas de forma idempotente', () => {
    const coord = new PongRematchCoordinator();
    coord.recordMatchOutcome('win');
    coord.recordMatchOutcome('win'); // duplicado mismo matchId no suma
    expect(coord.seriesWinsLocal).toBe(1);
    expect(coord.getSeriesTotalMatches()).toBe(1);

    coord.requestLocalRematch();
    coord.receiveRemoteRematch(1); // matchId = 2
    coord.recordMatchOutcome('lose');
    expect(coord.seriesWinsLocal).toBe(1);
    expect(coord.seriesWinsRemote).toBe(1);

    coord.requestLocalRematch();
    coord.receiveRemoteRematch(2); // matchId = 3
    coord.recordMatchOutcome('draw');
    expect(coord.seriesDraws).toBe(1);
    expect(coord.getSeriesTotalMatches()).toBe(3);

    coord.resetForNewRoom();
    expect(coord.getSeriesTotalMatches()).toBe(0);
    expect(coord.seriesWinsLocal).toBe(0);
    expect(coord.seriesWinsRemote).toBe(0);
  });
});
