/**
 * Sintetizador Web Audio API sin archivos externos.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Debe llamarse dentro de un gesto de usuario (click/tap) para desbloquear audio móvil. */
  unlock(): void {
    if (this.muted) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.14,
    endFreq?: number
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  playPaddleHit(): void {
    this.playTone(340, 0.08, 'triangle', 0.16, 480);
  }

  playWallHit(): void {
    this.playTone(210, 0.05, 'sine', 0.08);
  }

  playBrickBreak(combo: number, isEdgeBonus: boolean): void {
    // Escala pentatónica ascendente según la racha
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const base = pentatonic[Math.min(combo - 1, pentatonic.length - 1)];
    this.playTone(isEdgeBonus ? base * 1.25 : base, 0.11, 'triangle', 0.15, base * 1.15);
  }

  playArmorHit(): void {
    this.playTone(260, 0.07, 'square', 0.09, 190);
  }

  playWaveClear(): void {
    if (this.muted || !this.ctx) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.14, 'triangle', 0.14), idx * 70);
    });
  }

  playMiss(): void {
    this.playTone(190, 0.22, 'sawtooth', 0.12, 95);
  }

  playCountdownBeep(finalGo = false): void {
    this.playTone(finalGo ? 880 : 440, finalGo ? 0.18 : 0.09, 'sine', 0.14);
  }

  playGameOver(): void {
    if (this.muted || !this.ctx) return;
    [659.25, 783.99, 987.77, 1318.5].forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.18, 'triangle', 0.15), idx * 90);
    });
  }

  playDashStrike(): void {
    this.playTone(460, 0.14, 'sawtooth', 0.12, 920);
  }

  playPowerActivate(): void {
    if (this.muted || !this.ctx) return;
    this.playTone(220, 0.16, 'triangle', 0.16, 660);
    setTimeout(() => this.playTone(880, 0.18, 'sine', 0.14, 1174), 70);
  }

  playRotate(): void {
    this.playTone(520, 0.065, 'triangle', 0.12, 700);
  }

  playPieceLock(): void {
    this.playTone(170, 0.06, 'sine', 0.11, 105);
  }

  playLineClear(lines: number): void {
    if (this.muted || !this.ctx) return;
    const notes =
      lines >= 4
        ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
        : lines >= 2
          ? [523.25, 659.25, 880.0]
          : [523.25, 698.46];
    notes.forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.13, 'triangle', 0.15), idx * 55);
    });
  }
}
