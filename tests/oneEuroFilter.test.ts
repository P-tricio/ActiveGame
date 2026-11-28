import { describe, expect, it } from 'vitest';
import { OneEuroFilter } from '../src/tracking/oneEuroFilter';

describe('OneEuroFilter', () => {
  it('amortigua micro-ruido cuando la señal permanece centrada', () => {
    const filter = new OneEuroFilter(1.6, 0.08, 1.0);
    const base = 0.5;
    let maxDev = 0;

    for (let i = 0; i < 30; i++) {
      const noisy = base + (i % 2 === 0 ? 0.012 : -0.012);
      const out = filter.filter(noisy, i * 0.033);
      if (i > 3) {
        maxDev = Math.max(maxDev, Math.abs(out - base));
      }
    }

    expect(maxDev).toBeLessThan(0.008);
  });

  it('responde con rapidez ante un desplazamiento lateral real', () => {
    const filter = new OneEuroFilter(1.6, 0.08, 1.0);
    for (let i = 0; i < 10; i++) {
      filter.filter(0.2, i * 0.033);
    }

    let out = 0.2;
    for (let i = 10; i < 20; i++) {
      out = filter.filter(0.85, i * 0.033);
    }

    expect(out).toBeGreaterThan(0.75);
  });

  it('reinicia correctamente su estado interno', () => {
    const filter = new OneEuroFilter();
    filter.filter(0.9, 1);
    filter.reset(0.1, 2);
    expect(filter.filter(0.1, 2.033)).toBeCloseTo(0.1, 4);
  });
});
