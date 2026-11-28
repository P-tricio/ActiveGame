export const LOGICAL_WIDTH = 1280;
export const LOGICAL_HEIGHT = 720;

export const PLAYFIELD_PADDING_X = 40;
export const PLAYFIELD_TOP = 88;
export const PLAYFIELD_LEFT = 88;
export const PLAYFIELD_RIGHT = LOGICAL_WIDTH - 88;

export const PADDLE_WIDTH = 196;
export const PADDLE_MIN_WIDTH = 156;
export const PADDLE_MAX_WIDTH = 236;
export const PADDLE_HEIGHT = 22;
export const PADDLE_Y = 650;

export const BALL_RADIUS = 13;
export const BALL_BASE_SPEED = 560;
export const BALL_MAX_SPEED = 860;
export const BALL_RESPAWN_DELAY_SEC = 5.0;
export const BALL_SERVE_GRACE_SEC = 0.25;
export const JUMP_SERVE_THRESHOLD = -0.036;

export const MAX_COMBO = 5;
export const WAVE_CLEAR_BONUS = 250;

// Mecánicas de movimiento real y eje Y
export const DASH_SPEED_THRESHOLD = 420;
export const DASH_BONUS_POINTS = 50;
export const TARGET_BRICK_SCORE = 300;
export const TARGET_RESPAWN_DELAY_SEC = 2.2;
export const POWER_DURATION_SEC = 2.5;
export const POWER_COOLDOWN_SEC = 7.0;
export const POWER_SLOWMO_FACTOR = 0.78;
export const SQUAT_DROP_THRESHOLD = 0.065;

export const COLORS = {
  bg: '#141210',
  bgPanel: '#1D1B18',
  gridLine: 'rgba(239, 236, 228, 0.07)',
  paddle: '#38BDF8',
  paddleGlow: 'rgba(56, 189, 248, 0.45)',
  ball: '#EFECE4',
  ballTrail: 'rgba(56, 189, 248, 0.25)',
  edgeGold: '#EBB83D',
  armored: '#A855F7',
  target: '#EC4899',
  fireball: '#FF521B',
  cyan: '#22D3EE',
  emerald: '#69DE6E',
  coral: '#FB7185',
  danger: '#E8453C',
  textPrimary: '#EFECE4',
  textMuted: '#A8A194'
} as const;
