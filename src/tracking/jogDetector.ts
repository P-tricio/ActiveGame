function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export interface JogSample {
  cadenceSpm: number;
  intensity: number;
  stepTriggered: boolean;
}

/**
 * Detector puro de cadencia de trote/marcha en el sitio:
 * - Primario: alternancia vertical entre rodilla izquierda (25) y derecha (26).
 * - Fallback: micro-rebote rítmico vertical del tronco cuando las rodillas están ocultas.
 */
export class JogCadenceDetector {
  private readonly stepTimestampsMs: number[] = [];
  private lastStepMs = -1000;

  // Estado primario (rodillas)
  private prevKneeSign: -1 | 0 | 1 = 0;
  private peakKneeDiff = 0;

  // Estado fallback (oscilación vertical tronco)
  private slowY: number | null = null;
  private prevBodySign: -1 | 0 | 1 = 0;
  private peakBodyOsc = 0;

  reset(): void {
    this.stepTimestampsMs.length = 0;
    this.lastStepMs = -1000;
    this.prevKneeSign = 0;
    this.peakKneeDiff = 0;
    this.slowY = null;
    this.prevBodySign = 0;
    this.peakBodyOsc = 0;
  }

  update(params: {
    leftKneeY: number | null;
    rightKneeY: number | null;
    bodyY: number | null;
    verticalDelta: number;
    timestampMs: number;
  }): JogSample {
    const { leftKneeY, rightKneeY, bodyY, verticalDelta, timestampMs } = params;
    let stepTriggered = false;

    if (leftKneeY !== null && rightKneeY !== null) {
      const diff = leftKneeY - rightKneeY;
      this.peakKneeDiff = Math.max(this.peakKneeDiff * 0.94, Math.abs(diff));

      const threshold = 0.022;
      if (Math.abs(diff) >= threshold) {
        const sign: -1 | 1 = diff > 0 ? 1 : -1;
        if (
          this.prevKneeSign !== 0 &&
          sign !== this.prevKneeSign &&
          this.peakKneeDiff >= 0.026 &&
          timestampMs - this.lastStepMs >= 170
        ) {
          stepTriggered = true;
          this.lastStepMs = timestampMs;
          this.stepTimestampsMs.push(timestampMs);
          this.peakKneeDiff = Math.abs(diff);
        }
        this.prevKneeSign = sign;
      }
      // Mantener sincronizada la media lenta por si luego desaparecen rodillas
      if (bodyY !== null) {
        this.slowY = this.slowY === null ? bodyY : this.slowY * 0.85 + bodyY * 0.15;
      }
    } else if (bodyY !== null) {
      this.prevKneeSign = 0;
      this.slowY = this.slowY === null ? bodyY : this.slowY * 0.86 + bodyY * 0.14;
      const osc = bodyY - this.slowY;
      this.peakBodyOsc = Math.max(this.peakBodyOsc * 0.92, Math.abs(osc));

      // Ignora saltos o sentadillas completas para no confundir con trote
      if (Math.abs(verticalDelta) <= 0.042 && Math.abs(osc) >= 0.0055) {
        const sign: -1 | 1 = osc > 0 ? 1 : -1;
        if (
          this.prevBodySign !== 0 &&
          sign !== this.prevBodySign &&
          this.peakBodyOsc >= 0.007 &&
          timestampMs - this.lastStepMs >= 210
        ) {
          stepTriggered = true;
          this.lastStepMs = timestampMs;
          this.stepTimestampsMs.push(timestampMs);
          this.peakBodyOsc = Math.abs(osc);
        }
        this.prevBodySign = sign;
      }
    }

    // Ventana deslizante de 2.6 s para calcular pasos por minuto (ppm)
    const windowMs = 2600;
    while (this.stepTimestampsMs.length > 0 && timestampMs - this.stepTimestampsMs[0] > windowMs) {
      this.stepTimestampsMs.shift();
    }

    let cadenceSpm = 0;
    if (this.stepTimestampsMs.length >= 2) {
      const spanMs = Math.max(
        350,
        this.stepTimestampsMs[this.stepTimestampsMs.length - 1] - this.stepTimestampsMs[0]
      );
      const intervals = this.stepTimestampsMs.length - 1;
      const rawSpm = (intervals / spanMs) * 60000;
      // Atenúa si hace >0.9 s desde el último paso
      const sinceLastMs = timestampMs - this.lastStepMs;
      const decay = sinceLastMs > 900 ? clamp(1 - (sinceLastMs - 900) / 1400, 0, 1) : 1;
      cadenceSpm = clamp(Math.round(rawSpm * decay), 0, 220);
    }

    const intensity = clamp(cadenceSpm / 155, 0, 1);
    return { cadenceSpm, intensity, stepTriggered };
  }
}
