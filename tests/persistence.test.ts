import { beforeEach, describe, expect, it } from 'vitest';
import {
  getHighScore,
  loadDailyActivity,
  loadSettings,
  recordCompletedSession,
  saveSettings,
  updateHighScore
} from '../src/storage/persistence';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    }
  };
}

describe('daily activity persistence', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: Storage }).localStorage = createMemoryStorage();
  });

  it('acumula dosis y cruces en el mismo día y mantiene racha al día siguiente', () => {
    const d1a = recordCompletedSession(60, 12, '2026-11-25');
    expect(d1a.sessionsCount).toBe(1);
    expect(d1a.totalCrossings).toBe(12);
    expect(d1a.streakDays).toBe(1);

    const d1b = recordCompletedSession(90, 18, '2026-11-25');
    expect(d1b.sessionsCount).toBe(2);
    expect(d1b.totalCrossings).toBe(30);
    expect(d1b.totalActiveSec).toBe(150);
    expect(d1b.streakDays).toBe(1);

    const d2Load = loadDailyActivity('2026-11-26');
    expect(d2Load.sessionsCount).toBe(0);
    expect(d2Load.streakDays).toBe(1);

    const d2 = recordCompletedSession(60, 10, '2026-11-26');
    expect(d2.streakDays).toBe(2);
  });

  it('reinicia la racha si pasa un día sin actividad', () => {
    recordCompletedSession(60, 10, '2026-11-25');
    const afterGap = recordCompletedSession(60, 8, '2026-11-27');
    expect(afterGap.streakDays).toBe(1);
    expect(afterGap.sessionsCount).toBe(1);
  });

  it('persiste ballSpeedScale, runJumpSpeedScale y keeperGoalSize de forma independiente', () => {
    const s = loadSettings();
    s.ballSpeedScale = 1.3;
    s.runJumpSpeedScale = 0.8;
    s.keeperGoalSize = 'large';
    saveSettings(s);

    const reloaded = loadSettings();
    expect(reloaded.ballSpeedScale).toBeCloseTo(1.3, 3);
    expect(reloaded.runJumpSpeedScale).toBeCloseTo(0.8, 3);
    expect(reloaded.keeperGoalSize).toBe('large');
  });

  it('persiste duraciones extendidas (5, 10, 30 min) y récords por modo/duración', () => {
    const s = loadSettings();
    s.durationSec = 1800;
    saveSettings(s);
    expect(loadSettings().durationSec).toBe(1800);

    s.durationSec = 300;
    saveSettings(s);
    expect(loadSettings().durationSec).toBe(300);

    const updated = updateHighScore(s, 600, 4200, 'tetris');
    expect(updated).toBe(true);
    expect(getHighScore(loadSettings(), 'tetris', 600)).toBe(4200);
    expect(getHighScore(loadSettings(), 'runjump', 600)).toBe(0);
  });

  it('migra récords legacy (highScore60 / highScore90) al nuevo mapa highScores', () => {
    localStorage.setItem(
      'activegame.settings.v1',
      JSON.stringify({ highScore60: 1500, highScoreRunJump90: 2800, durationSec: 90 })
    );
    const loaded = loadSettings();
    expect(loaded.durationSec).toBe(90);
    expect(getHighScore(loaded, 'arkanoid', 60)).toBe(1500);
    expect(getHighScore(loaded, 'runjump', 90)).toBe(2800);
  });
});
