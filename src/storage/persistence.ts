import {
  GAME_DURATIONS_SEC,
  type DailyActivity,
  type GameDurationSec,
  type GameModeId,
  type GameSettings,
  type KeeperGoalSize
} from '../types';

const STORAGE_KEY = 'activegame.settings.v1';
const DAILY_STORAGE_KEY = 'activegame.daily.v1';

const DEFAULT_SETTINGS: GameSettings = {
  laneWidth: 0.6,
  laneCenter: 0.5,
  ballSpeedScale: 1.0,
  runJumpSpeedScale: 1.0,
  tetrisSpeedScale: 1.0,
  pongSpeedScale: 1.0,
  keeperSpeedScale: 1.0,
  keeperGoalSize: 'medium',
  balloonSpeedScale: 1.0,
  cameraOpacity: 0.55,
  durationSec: 60,
  gameMode: 'arkanoid',
  muted: false,
  controlMode: 'camera',
  highScores: {}
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isValidDuration(value: unknown): value is GameDurationSec {
  return (
    typeof value === 'number' &&
    (GAME_DURATIONS_SEC as readonly number[]).includes(value)
  );
}

export function highScoreKey(mode: GameModeId, durationSec: GameDurationSec): string {
  return `${mode}:${durationSec}`;
}

export function getHighScore(
  settings: GameSettings,
  mode: GameModeId,
  durationSec: GameDurationSec
): number {
  return settings.highScores[highScoreKey(mode, durationSec)] ?? 0;
}

interface LegacySettingsShape extends Partial<GameSettings> {
  highScore60?: number;
  highScore90?: number;
  highScoreRunJump60?: number;
  highScoreRunJump90?: number;
  highScoreTetris60?: number;
  highScoreTetris90?: number;
}

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, highScores: {} };
    const parsed = JSON.parse(raw) as LegacySettingsShape;

    const highScores: Record<string, number> = {};
    if (parsed.highScores && typeof parsed.highScores === 'object') {
      for (const [k, v] of Object.entries(parsed.highScores)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          highScores[k] = v;
        }
      }
    }

    const legacyMap: Array<[keyof LegacySettingsShape, GameModeId, GameDurationSec]> = [
      ['highScore60', 'arkanoid', 60],
      ['highScore90', 'arkanoid', 90],
      ['highScoreRunJump60', 'runjump', 60],
      ['highScoreRunJump90', 'runjump', 90],
      ['highScoreTetris60', 'tetris', 60],
      ['highScoreTetris90', 'tetris', 90]
    ];
    for (const [field, mode, dur] of legacyMap) {
      const legacyVal = parsed[field];
      if (typeof legacyVal === 'number' && Number.isFinite(legacyVal) && legacyVal > 0) {
        const key = highScoreKey(mode, dur);
        highScores[key] = Math.max(highScores[key] ?? 0, legacyVal);
      }
    }

    return {
      laneWidth:
        typeof parsed.laneWidth === 'number'
          ? clamp(parsed.laneWidth, 0.35, 0.95)
          : DEFAULT_SETTINGS.laneWidth,
      laneCenter:
        typeof parsed.laneCenter === 'number'
          ? clamp(parsed.laneCenter, 0.15, 0.85)
          : DEFAULT_SETTINGS.laneCenter,
      ballSpeedScale:
        typeof parsed.ballSpeedScale === 'number'
          ? clamp(parsed.ballSpeedScale, 0.6, 1.5)
          : DEFAULT_SETTINGS.ballSpeedScale,
      runJumpSpeedScale:
        typeof parsed.runJumpSpeedScale === 'number'
          ? clamp(parsed.runJumpSpeedScale, 0.6, 1.5)
          : DEFAULT_SETTINGS.runJumpSpeedScale,
      tetrisSpeedScale:
        typeof parsed.tetrisSpeedScale === 'number'
          ? clamp(parsed.tetrisSpeedScale, 0.6, 1.5)
          : DEFAULT_SETTINGS.tetrisSpeedScale,
      pongSpeedScale:
        typeof parsed.pongSpeedScale === 'number'
          ? clamp(parsed.pongSpeedScale, 0.6, 1.5)
          : DEFAULT_SETTINGS.pongSpeedScale,
      keeperSpeedScale:
        typeof parsed.keeperSpeedScale === 'number'
          ? clamp(parsed.keeperSpeedScale, 0.6, 1.5)
          : DEFAULT_SETTINGS.keeperSpeedScale,
      keeperGoalSize:
        parsed.keeperGoalSize === 'small' || parsed.keeperGoalSize === 'large'
          ? (parsed.keeperGoalSize as KeeperGoalSize)
          : 'medium',
      balloonSpeedScale:
        typeof parsed.balloonSpeedScale === 'number'
          ? clamp(parsed.balloonSpeedScale, 0.6, 1.5)
          : DEFAULT_SETTINGS.balloonSpeedScale,
      cameraOpacity:
        typeof parsed.cameraOpacity === 'number'
          ? clamp(parsed.cameraOpacity, 0, 1)
          : DEFAULT_SETTINGS.cameraOpacity,
      durationSec: isValidDuration(parsed.durationSec)
        ? parsed.durationSec
        : DEFAULT_SETTINGS.durationSec,
      gameMode:
        parsed.gameMode === 'runjump' ||
        parsed.gameMode === 'tetris' ||
        parsed.gameMode === 'pong' ||
        parsed.gameMode === 'keeper' ||
        parsed.gameMode === 'balloon'
          ? parsed.gameMode
          : 'arkanoid',
      muted: Boolean(parsed.muted),
      controlMode: parsed.controlMode === 'demo' ? 'demo' : 'camera',
      highScores
    };
  } catch {
    return { ...DEFAULT_SETTINGS, highScores: {} };
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignorar errores de cuota o modo privado restringido
  }
}

export function updateHighScore(
  settings: GameSettings,
  durationSec: GameDurationSec,
  score: number,
  mode: GameModeId = 'arkanoid'
): boolean {
  const key = highScoreKey(mode, durationSec);
  const current = settings.highScores[key] ?? 0;
  if (score > current) {
    settings.highScores[key] = score;
    saveSettings(settings);
    return true;
  }
  return false;
}

export function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() - 1);
  return getLocalDateKey(dt);
}

export function loadDailyActivity(todayKey = getLocalDateKey()): DailyActivity {
  const empty: DailyActivity = {
    date: todayKey,
    sessionsCount: 0,
    totalCrossings: 0,
    totalActiveSec: 0,
    streakDays: 0,
    lastActiveDate: null
  };

  try {
    const raw = localStorage.getItem(DAILY_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<DailyActivity>;
    const lastActive = typeof parsed.lastActiveDate === 'string' ? parsed.lastActiveDate : null;
    const prevKey = getPreviousDateKey(todayKey);

    if (parsed.date === todayKey) {
      return {
        date: todayKey,
        sessionsCount: Number(parsed.sessionsCount) || 0,
        totalCrossings: Number(parsed.totalCrossings) || 0,
        totalActiveSec: Number(parsed.totalActiveSec) || 0,
        streakDays: Number(parsed.streakDays) || 0,
        lastActiveDate: lastActive
      };
    }

    const preservedStreak = lastActive === prevKey ? Number(parsed.streakDays) || 0 : 0;
    return {
      date: todayKey,
      sessionsCount: 0,
      totalCrossings: 0,
      totalActiveSec: 0,
      streakDays: preservedStreak,
      lastActiveDate: lastActive
    };
  } catch {
    return empty;
  }
}

export function recordCompletedSession(
  durationSec: number,
  laneCrossings: number,
  todayKey = getLocalDateKey()
): DailyActivity {
  const current = loadDailyActivity(todayKey);
  const prevKey = getPreviousDateKey(todayKey);

  let nextStreak = current.streakDays;
  if (current.lastActiveDate !== todayKey) {
    nextStreak = current.lastActiveDate === prevKey ? current.streakDays + 1 : 1;
  }

  const next: DailyActivity = {
    date: todayKey,
    sessionsCount: current.sessionsCount + 1,
    totalCrossings: current.totalCrossings + Math.max(0, Math.round(laneCrossings)),
    totalActiveSec: current.totalActiveSec + Math.max(0, Math.round(durationSec)),
    streakDays: nextStreak,
    lastActiveDate: todayKey
  };

  try {
    localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignorar errores de almacenamiento
  }
  return next;
}
