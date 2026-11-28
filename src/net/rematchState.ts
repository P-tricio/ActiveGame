export type RematchUiState = 'idle' | 'waiting_rival' | 'rival_requested' | 'peer_left';

/**
 * Máquina de estados pura para revancha mutua 1v1 en Pong y aislamiento por generación (`matchId`).
 */
export class PongRematchCoordinator {
  matchId = 1;
  peerLeft = false;
  seriesWinsLocal = 0;
  seriesWinsRemote = 0;
  seriesDraws = 0;

  private localRematchMatchId = 0;
  private remoteRematchMatchId = 0;
  private localReadyMatchId = 0;
  private remoteReadyMatchId = 0;
  private lastRecordedMatchId = 0;

  resetForNewRoom(): void {
    this.matchId = 1;
    this.peerLeft = false;
    this.seriesWinsLocal = 0;
    this.seriesWinsRemote = 0;
    this.seriesDraws = 0;
    this.localRematchMatchId = 0;
    this.remoteRematchMatchId = 0;
    this.localReadyMatchId = 0;
    this.remoteReadyMatchId = 0;
    this.lastRecordedMatchId = 0;
  }

  recordMatchOutcome(outcome: 'win' | 'lose' | 'draw'): void {
    if (this.lastRecordedMatchId === this.matchId) return;
    this.lastRecordedMatchId = this.matchId;
    if (outcome === 'win') {
      this.seriesWinsLocal += 1;
    } else if (outcome === 'lose') {
      this.seriesWinsRemote += 1;
    } else {
      this.seriesDraws += 1;
    }
  }

  getSeriesTotalMatches(): number {
    return this.seriesWinsLocal + this.seriesWinsRemote + this.seriesDraws;
  }

  requestLocalRematch(): {
    requestedMatchId: number;
    shouldStartRematch: boolean;
    nextMatchId: number;
  } {
    if (this.peerLeft) {
      return {
        requestedMatchId: this.matchId,
        shouldStartRematch: false,
        nextMatchId: this.matchId
      };
    }

    const requestedMatchId = this.matchId;
    this.localRematchMatchId = Math.max(this.localRematchMatchId, requestedMatchId);

    if (this.remoteRematchMatchId >= requestedMatchId) {
      this.matchId += 1;
      return {
        requestedMatchId,
        shouldStartRematch: true,
        nextMatchId: this.matchId
      };
    }

    return {
      requestedMatchId,
      shouldStartRematch: false,
      nextMatchId: this.matchId
    };
  }

  receiveRemoteRematch(forMatchId: number): {
    shouldStartRematch: boolean;
    nextMatchId: number;
  } {
    if (this.peerLeft || forMatchId < this.matchId) {
      return {
        shouldStartRematch: false,
        nextMatchId: this.matchId
      };
    }

    this.remoteRematchMatchId = Math.max(this.remoteRematchMatchId, forMatchId);

    if (this.localRematchMatchId >= this.matchId && this.remoteRematchMatchId >= this.matchId) {
      this.matchId += 1;
      return {
        shouldStartRematch: true,
        nextMatchId: this.matchId
      };
    }

    return {
      shouldStartRematch: false,
      nextMatchId: this.matchId
    };
  }

  markLocalReady(): number {
    this.localReadyMatchId = this.matchId;
    return this.matchId;
  }

  receiveRemoteReady(forMatchId: number): void {
    this.remoteReadyMatchId = Math.max(this.remoteReadyMatchId, forMatchId);
  }

  isLocalReady(): boolean {
    return this.localReadyMatchId === this.matchId;
  }

  isRemoteReady(): boolean {
    return this.remoteReadyMatchId >= this.matchId;
  }

  isBothReady(): boolean {
    return this.isLocalReady() && this.isRemoteReady();
  }

  markPeerLeft(): void {
    this.peerLeft = true;
  }

  getSummaryUiState(): RematchUiState {
    if (this.peerLeft) return 'peer_left';
    if (this.localRematchMatchId >= this.matchId && this.remoteRematchMatchId < this.matchId) {
      return 'waiting_rival';
    }
    if (this.remoteRematchMatchId >= this.matchId && this.localRematchMatchId < this.matchId) {
      return 'rival_requested';
    }
    return 'idle';
  }
}
