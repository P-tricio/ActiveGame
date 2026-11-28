/**
 * Filtro One-Euro adaptativo para señales de tracking ruidosas con baja latencia en movimientos rápidos.
 * Basado en Casiez et al. (CHI 2012).
 */
export class OneEuroFilter {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;

  private initialized = false;
  private lastTimestampSec = 0;
  private xHat = 0;
  private dxHat = 0;

  constructor(minCutoff = 1.6, beta = 0.08, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  private alpha(cutoffHz: number, dtSec: number): number {
    const tau = 1.0 / (2 * Math.PI * cutoffHz);
    return 1.0 / (1.0 + tau / dtSec);
  }

  private lowPass(prev: number, next: number, alpha: number): number {
    return alpha * next + (1 - alpha) * prev;
  }

  filter(value: number, timestampSec: number): number {
    if (!this.initialized) {
      this.initialized = true;
      this.lastTimestampSec = timestampSec;
      this.xHat = value;
      this.dxHat = 0;
      return value;
    }

    const dtSec = Math.max(timestampSec - this.lastTimestampSec, 1 / 120);
    this.lastTimestampSec = timestampSec;

    const dx = (value - this.xHat) / dtSec;
    const edAlpha = this.alpha(this.dCutoff, dtSec);
    this.dxHat = this.lowPass(this.dxHat, dx, edAlpha);

    const cutoff = this.minCutoff + this.beta * Math.abs(this.dxHat);
    const xAlpha = this.alpha(cutoff, dtSec);
    this.xHat = this.lowPass(this.xHat, value, xAlpha);
    return this.xHat;
  }

  reset(initialValue?: number, timestampSec?: number): void {
    if (initialValue === undefined) {
      this.initialized = false;
      this.xHat = 0;
      this.dxHat = 0;
      this.lastTimestampSec = 0;
      return;
    }
    this.initialized = true;
    this.xHat = initialValue;
    this.dxHat = 0;
    this.lastTimestampSec = timestampSec ?? 0;
  }
}
