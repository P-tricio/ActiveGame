import type { Brick } from '../types';
import { COLORS, PLAYFIELD_LEFT, PLAYFIELD_RIGHT, PLAYFIELD_TOP } from './constants';

const COLS = 10;
const BRICK_GAP = 10;
const BRICK_HEIGHT = 34;

/**
 * Códigos de celda en cada patrón de oleada:
 * '.' = vacío
 * '1' = bloque estándar (100 pts)
 * '2' = bloque blindado 2 HP (150 pts)
 * 'G' = bloque dorado de borde/esquina 1 HP (200 pts, fuerza desplazamiento lateral)
 */
const WAVE_PATTERNS: string[][] = [
  // 1. Torres Laterales: extremos cargados y hueco central para obligar pasos largos
  [
    'GG..11..GG',
    'G1..22..1G',
    '11.1111.11',
    'G1......1G'
  ],
  // 2. V Abierta con esquinas doradas
  [
    'G11111111G',
    '.12.11.21.',
    '..11..11..',
    'G...22...G'
  ],
  // 3. Puentes con extremos blindados y dorados
  [
    'G2.1111.2G',
    'G1.2222.1G',
    '11......11',
    'G21....12G'
  ],
  // 4. Fortaleza Alterna
  [
    'G.2.11.2.G',
    '1.1.22.1.1',
    'G.2.11.2.G',
    '21......12'
  ],
  // 5. Diamante Rápido + flancos dorados
  [
    'G...22...G',
    '..112211..',
    'G.111111.G',
    '1...22...1'
  ]
];

const ROW_PALETTE = [COLORS.cyan, COLORS.paddle, COLORS.emerald, COLORS.coral];

export function createWaveBricks(waveNumber: number): Brick[] {
  const pattern = WAVE_PATTERNS[(waveNumber - 1) % WAVE_PATTERNS.length];
  const INNER_MARGIN = 16;
  const usableWidth = PLAYFIELD_RIGHT - PLAYFIELD_LEFT - INNER_MARGIN * 2;
  const brickWidth = (usableWidth - BRICK_GAP * (COLS - 1)) / COLS;
  const startY = PLAYFIELD_TOP + 26;

  const bricks: Brick[] = [];
  let nextId = 1;

  for (let row = 0; row < pattern.length; row++) {
    const line = pattern[row];
    for (let col = 0; col < COLS; col++) {
      const code = line[col] ?? '.';
      if (code === '.') continue;

      const x = PLAYFIELD_LEFT + INNER_MARGIN + col * (brickWidth + BRICK_GAP);
      const y = startY + row * (BRICK_HEIGHT + BRICK_GAP);

      if (code === 'G') {
        bricks.push({
          id: nextId++,
          x,
          y,
          width: brickWidth,
          height: BRICK_HEIGHT,
          hp: 1,
          maxHp: 1,
          score: 200,
          color: COLORS.edgeGold,
          isEdgeBonus: true,
          hitFlash: 0
        });
      } else if (code === '2') {
        bricks.push({
          id: nextId++,
          x,
          y,
          width: brickWidth,
          height: BRICK_HEIGHT,
          hp: 2,
          maxHp: 2,
          score: 150,
          color: COLORS.armored,
          isEdgeBonus: false,
          hitFlash: 0
        });
      } else {
        bricks.push({
          id: nextId++,
          x,
          y,
          width: brickWidth,
          height: BRICK_HEIGHT,
          hp: 1,
          maxHp: 1,
          score: 100,
          color: ROW_PALETTE[row % ROW_PALETTE.length],
          isEdgeBonus: false,
          hitFlash: 0
        });
      }
    }
  }

  return bricks;
}
