import type { Ball, Brick, Paddle } from '../types';
import { PLAYFIELD_LEFT, PLAYFIELD_RIGHT, PLAYFIELD_TOP } from './constants';

const MAX_BOUNCE_ANGLE_RAD = (62 * Math.PI) / 180;
const MIN_VERTICAL_RATIO = 0.32;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function computePaddleBounce(
  ballX: number,
  paddle: Pick<Paddle, 'x' | 'width'>,
  paddleVx: number,
  speed: number
): { vx: number; vy: number } {
  const paddleCenter = paddle.x + paddle.width * 0.5;
  const hitOffset = clamp((ballX - paddleCenter) / (paddle.width * 0.5), -1, 1);

  // Efecto sutil del movimiento lateral de la pala
  const spinInfluence = clamp(paddleVx / 1400, -0.22, 0.22);
  const effectiveOffset = clamp(hitOffset + spinInfluence, -1, 1);

  const angle = effectiveOffset * MAX_BOUNCE_ANGLE_RAD;
  let vx = Math.sin(angle) * speed;
  let vy = -Math.cos(angle) * speed;

  // Garantiza que la bola nunca salga demasiado horizontal
  const minAbsVy = speed * MIN_VERTICAL_RATIO;
  if (Math.abs(vy) < minAbsVy) {
    vy = -minAbsVy;
    const signX = vx >= 0 ? 1 : -1;
    vx = signX * Math.sqrt(Math.max(0, speed * speed - vy * vy));
  }

  return { vx, vy };
}

export function resolveBrickCollision(
  ball: Pick<Ball, 'x' | 'y' | 'vx' | 'vy' | 'radius'>,
  brick: Pick<Brick, 'x' | 'y' | 'width' | 'height'>
): { hit: boolean; axis: 'x' | 'y' | null } {
  const closestX = clamp(ball.x, brick.x, brick.x + brick.width);
  const closestY = clamp(ball.y, brick.y, brick.y + brick.height);

  const dx = ball.x - closestX;
  const dy = ball.y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq > ball.radius * ball.radius) {
    return { hit: false, axis: null };
  }

  // Determina eje de penetración mínimo respecto a los bordes del bloque
  const overlapLeft = ball.x + ball.radius - brick.x;
  const overlapRight = brick.x + brick.width - (ball.x - ball.radius);
  const overlapTop = ball.y + ball.radius - brick.y;
  const overlapBottom = brick.y + brick.height - (ball.y - ball.radius);

  const minOverlapX = Math.min(overlapLeft, overlapRight);
  const minOverlapY = Math.min(overlapTop, overlapBottom);

  return {
    hit: true,
    axis: minOverlapX < minOverlapY ? 'x' : 'y'
  };
}

export interface SubstepEvents {
  paddleHit: boolean;
  wallHit: boolean;
  missed: boolean;
  hitBrickIds: number[];
}

export function stepBallSubsteps(
  ball: Ball,
  paddle: Paddle,
  bricks: Brick[],
  dtSec: number,
  substeps = 4,
  pierceBricks = false,
  bounds: { left: number; right: number } = { left: PLAYFIELD_LEFT, right: PLAYFIELD_RIGHT }
): SubstepEvents {
  const events: SubstepEvents = {
    paddleHit: false,
    wallHit: false,
    missed: false,
    hitBrickIds: []
  };

  const stepDt = dtSec / substeps;

  for (let s = 0; s < substeps; s++) {
    ball.x += ball.vx * stepDt;
    ball.y += ball.vy * stepDt;

    // Paredes laterales
    if (ball.x - ball.radius <= bounds.left) {
      ball.x = bounds.left + ball.radius;
      ball.vx = Math.abs(ball.vx);
      events.wallHit = true;
    } else if (ball.x + ball.radius >= bounds.right) {
      ball.x = bounds.right - ball.radius;
      ball.vx = -Math.abs(ball.vx);
      events.wallHit = true;
    }

    // Techo del área de juego (debajo del HUD superior)
    if (ball.y - ball.radius <= PLAYFIELD_TOP) {
      ball.y = PLAYFIELD_TOP + ball.radius;
      ball.vy = Math.abs(ball.vy);
      events.wallHit = true;
    }

    // Colisión con la pala (solo cuando cae hacia abajo)
    if (
      ball.vy > 0 &&
      ball.y + ball.radius >= paddle.y &&
      ball.y - ball.radius <= paddle.y + paddle.height &&
      ball.x + ball.radius * 0.7 >= paddle.x &&
      ball.x - ball.radius * 0.7 <= paddle.x + paddle.width
    ) {
      ball.y = paddle.y - ball.radius;
      const bounce = computePaddleBounce(ball.x, paddle, paddle.vx, ball.speed);
      ball.vx = bounce.vx;
      ball.vy = bounce.vy;
      events.paddleHit = true;
    }

    // Colisión con bloques (como máximo 1 bloque por subpaso, con separación posicional limpia salvo modo perforación)
    for (const brick of bricks) {
      if (brick.hp <= 0) continue;
      const res = resolveBrickCollision(ball, brick);
      if (res.hit) {
        if (pierceBricks) {
          brick.hp = 0;
          brick.hitFlash = 0.14;
          events.hitBrickIds.push(brick.id);
          continue;
        }
        if (res.axis === 'x') {
          if (ball.vx > 0) {
            ball.x = brick.x - ball.radius - 0.5;
            ball.vx = -Math.abs(ball.vx);
          } else {
            ball.x = brick.x + brick.width + ball.radius + 0.5;
            ball.vx = Math.abs(ball.vx);
          }
        } else {
          if (ball.vy > 0) {
            ball.y = brick.y - ball.radius - 0.5;
            ball.vy = -Math.abs(ball.vy);
          } else {
            ball.y = brick.y + brick.height + ball.radius + 0.5;
            ball.vy = Math.abs(ball.vy);
          }
        }
        brick.hp -= 1;
        brick.hitFlash = 0.14;
        events.hitBrickIds.push(brick.id);
        break;
      }
    }

    // Caída por el borde inferior
    if (ball.y - ball.radius > 740) {
      events.missed = true;
      break;
    }
  }

  return events;
}
