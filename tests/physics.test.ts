import { describe, expect, it } from 'vitest';
import {
  BALL_BASE_SPEED,
  BALL_RESPAWN_DELAY_SEC,
  PADDLE_MAX_WIDTH,
  PADDLE_MIN_WIDTH,
  PLAYFIELD_LEFT,
  PLAYFIELD_RIGHT
} from '../src/game/constants';
import { ArkanoidEngine, computePaddleWidth } from '../src/game/engine';
import { createWaveBricks } from '../src/game/levels';
import { computePaddleBounce, resolveBrickCollision, stepBallSubsteps } from '../src/game/physics';
import type { Ball, Brick, Paddle } from '../src/types';

describe('physics', () => {
  it('rebota hacia la izquierda en el extremo izquierdo y hacia la derecha en el derecho', () => {
    const paddle = { x: 400, width: 200 };
    const leftBounce = computePaddleBounce(410, paddle, 0, 600);
    const centerBounce = computePaddleBounce(500, paddle, 0, 600);
    const rightBounce = computePaddleBounce(590, paddle, 0, 600);

    expect(leftBounce.vx).toBeLessThan(-250);
    expect(leftBounce.vy).toBeLessThan(0);

    expect(Math.abs(centerBounce.vx)).toBeLessThan(1e-6);
    expect(centerBounce.vy).toBeCloseTo(-600, 3);

    expect(rightBounce.vx).toBeGreaterThan(250);
    expect(rightBounce.vy).toBeLessThan(0);
  });

  it('mantiene una componente vertical mínima tras rebotar', () => {
    const bounce = computePaddleBounce(600, { x: 400, width: 200 }, 2000, 600);
    expect(Math.abs(bounce.vy)).toBeGreaterThanOrEqual(600 * 0.31);
  });

  it('detecta colisión círculo-bloque y reduce hp', () => {
    const brick: Brick = {
      id: 1,
      x: 100,
      y: 100,
      width: 100,
      height: 30,
      hp: 2,
      maxHp: 2,
      score: 150,
      color: '#A855F7',
      isEdgeBonus: false,
      hitFlash: 0
    };

    const hitRes = resolveBrickCollision(
      { x: 150, y: 140, vx: 0, vy: -400, radius: 13 },
      brick
    );
    expect(hitRes.hit).toBe(true);
    expect(hitRes.axis).toBe('y');

    const ball: Ball = {
      x: 150,
      y: 142,
      vx: 0,
      vy: -500,
      radius: 13,
      speed: 500,
      trail: []
    };
    const paddle: Paddle = {
      x: 500,
      y: 650,
      width: 196,
      height: 22,
      vx: 0,
      targetNormX: 0.5
    };

    const events = stepBallSubsteps(ball, paddle, [brick], 0.016, 4);
    expect(events.hitBrickIds).toEqual([1]);
    expect(brick.hp).toBe(1);
    expect(ball.vy).toBeGreaterThan(0);
  });

  it('aplica el multiplicador de velocidad configurable y adapta el ancho de pala', () => {
    expect(computePaddleWidth(0.6)).toBe(PADDLE_MAX_WIDTH);
    expect(computePaddleWidth(1.5)).toBe(PADDLE_MIN_WIDTH);

    const engine = new ArkanoidEngine();
    engine.startNewGame(60, 0.5, 0.7);
    expect(engine.ball.speed).toBeCloseTo(BALL_BASE_SPEED * 0.7, 3);
    expect(engine.paddle.width).toBe(computePaddleWidth(0.7));

    engine.startNewGame(60, 0.5, 1.4);
    expect(engine.ball.speed).toBeCloseTo(BALL_BASE_SPEED * 1.4, 3);
    expect(engine.paddle.width).toBe(computePaddleWidth(1.4));
  });

  it('atraviesa y destruye bloques blindados en modo bola de fuego (eje Y)', () => {
    const brick: Brick = {
      id: 1,
      x: 100,
      y: 100,
      width: 100,
      height: 30,
      hp: 2,
      maxHp: 2,
      score: 150,
      color: '#A855F7',
      isEdgeBonus: false,
      hitFlash: 0
    };
    const ball: Ball = {
      x: 150,
      y: 142,
      vx: 0,
      vy: -500,
      radius: 13,
      speed: 500,
      trail: []
    };
    const paddle: Paddle = {
      x: 500,
      y: 650,
      width: 196,
      height: 22,
      vx: 0,
      targetNormX: 0.5
    };

    const events = stepBallSubsteps(ball, paddle, [brick], 0.016, 4, true);
    expect(events.hitBrickIds).toEqual([1]);
    expect(brick.hp).toBe(0);
    expect(ball.vy).toBeLessThan(0);
  });

  it('activa poder al detectar bajada de cadera (hipDropDelta) con cooldown y marca objetivo opuesto', () => {
    const engine = new ArkanoidEngine();
    engine.startNewGame(60, 0.05, 1.0);

    const target = engine.bricks.find((b) => b.isTarget);
    expect(target).toBeDefined();
    // Como el jugador arranca a la izquierda (0.05), el objetivo debe estar en la mitad derecha
    expect((target?.x ?? 0) > 640).toBe(true);

    engine.updateControl(0.05, 'hips', false, 0.08);
    expect(engine.fireballTimer).toBeGreaterThan(0);
    expect(engine.squatsTriggered).toBe(1);

    // No se reactiva mientras está en cooldown
    engine.updateControl(0.05, 'hips', false, 0.09);
    expect(engine.squatsTriggered).toBe(1);
  });

  it('limita rebote de bola, pala y bloques dentro de PLAYFIELD_LEFT y PLAYFIELD_RIGHT', () => {
    const bricks = createWaveBricks(1);
    for (const b of bricks) {
      expect(b.x).toBeGreaterThanOrEqual(PLAYFIELD_LEFT);
      expect(b.x + b.width).toBeLessThanOrEqual(PLAYFIELD_RIGHT);
    }

    const paddle: Paddle = {
      x: PLAYFIELD_LEFT,
      y: 650,
      width: 196,
      height: 22,
      vx: 0,
      targetNormX: 0
    };
    const leftBall: Ball = {
      x: PLAYFIELD_LEFT + 14,
      y: 350,
      vx: -600,
      vy: 0,
      radius: 13,
      speed: 600,
      trail: []
    };
    const evL = stepBallSubsteps(leftBall, paddle, [], 0.02, 4);
    expect(evL.wallHit).toBe(true);
    expect(leftBall.x - leftBall.radius).toBeGreaterThanOrEqual(PLAYFIELD_LEFT);
    expect(leftBall.vx).toBeGreaterThan(0);

    const rightBall: Ball = {
      x: PLAYFIELD_RIGHT - 14,
      y: 350,
      vx: 600,
      vy: 0,
      radius: 13,
      speed: 600,
      trail: []
    };
    const evR = stepBallSubsteps(rightBall, paddle, [], 0.02, 4);
    expect(evR.wallHit).toBe(true);
    expect(rightBall.x + rightBall.radius).toBeLessThanOrEqual(PLAYFIELD_RIGHT);
    expect(rightBall.vx).toBeLessThan(0);

    const engine = new ArkanoidEngine();
    engine.startNewGame(60, 0, 1.0);
    expect(engine.paddle.x).toBeGreaterThanOrEqual(PLAYFIELD_LEFT);
    engine.updateControl(1.0, 'hips', false, 0, 0);
    for (let i = 0; i < 40; i++) engine.step(0.03);
    expect(engine.paddle.x + engine.paddle.width).toBeLessThanOrEqual(PLAYFIELD_RIGHT + 0.01);
  });

  it('al perder bola inicia espera de 5 s y saca de inmediato al detectar un salto', () => {
    const engine = new ArkanoidEngine();
    engine.startNewGame(60, 0.5, 1.0);
    engine.bricks = [];
    engine.ball.y = 750;
    engine.ball.vy = 500;
    engine.step(0.02);

    expect(engine.misses).toBe(1);
    expect(engine.respawnTimer).toBeCloseTo(BALL_RESPAWN_DELAY_SEC, 1);

    // Supera la ventana de gracia de 0.25 s acompañando a la pala
    for (let i = 0; i < 7; i++) engine.step(0.05);
    expect(engine.respawnTimer).toBeGreaterThan(4.0);
    expect(engine.ball.x).toBeCloseTo(engine.paddle.x + engine.paddle.width * 0.5, 1);

    // Salto lanza la bola sin esperar los 5 s y no consume el poder de bola de fuego
    engine.updateControl(0.5, 'hips', false, 0, -0.05);
    expect(engine.respawnTimer).toBe(0);
    expect(engine.ball.vy).toBeLessThan(0);
    expect(engine.fireballTimer).toBe(0);
  });

  it('lanza la bola automáticamente si pasan 5 s sin saltar', () => {
    const engine = new ArkanoidEngine();
    engine.startNewGame(60, 0.5, 1.0);
    engine.bricks = [];
    engine.ball.y = 750;
    engine.ball.vy = 500;
    engine.step(0.02);

    expect(engine.respawnTimer).toBeGreaterThan(4.5);
    for (let i = 0; i < 105; i++) {
      engine.step(0.05);
    }
    expect(engine.respawnTimer).toBe(0);
    expect(engine.ball.vy).toBeLessThan(0);
  });
});
