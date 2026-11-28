import { describe, expect, it } from 'vitest';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '../src/game/constants';
import {
  GUEST_PADDLE_Y,
  HOST_PADDLE_Y,
  PADDLE_HEIGHT,
  PongEngine
} from '../src/game/pongEngine';

describe('PongEngine', () => {
  it('rebota en las palas Host y Guest e incrementa el rally', () => {
    const engine = new PongEngine();
    engine.startNewMatch('host', 60, 1.0);
    engine.servePauseTimer = 0;

    // Colocar pala Host en centro y bola cayendo sobre ella
    engine.updateHostInput(0.5, 0);
    for (let i = 0; i < 20; i++) engine.step(0.02);

    engine.ball.x = engine.hostPaddle.x + engine.hostPaddle.width * 0.5;
    engine.ball.y = HOST_PADDLE_Y - engine.ball.radius + 2;
    engine.ball.vx = 0;
    engine.ball.vy = 450;

    engine.step(0.02);
    expect(engine.ball.vy).toBeLessThan(0);
    expect(engine.rally).toBe(1);

    // Ahora probar rebote en pala Guest (arriba)
    engine.updateGuestInput(0.5, false, 40);
    for (let i = 0; i < 20; i++) engine.step(0.02);
    engine.ball.x = engine.guestPaddle.x + engine.guestPaddle.width * 0.5;
    engine.ball.y = GUEST_PADDLE_Y + PADDLE_HEIGHT + engine.ball.radius - 2;
    engine.ball.vx = 0;
    engine.ball.vy = -450;

    engine.step(0.02);
    expect(engine.ball.vy).toBeGreaterThan(0);
    expect(engine.rally).toBe(2);
  });

  it('acelera la bola y registra golpes en carrera al mover rápido la pala', () => {
    const engine = new PongEngine();
    engine.startNewMatch('solo_ai', 60, 1.0);
    engine.servePauseTimer = 0;

    engine.updateHostInput(0.3, 0);
    for (let i = 0; i < 30; i++) engine.step(0.016);
    engine.updateHostInput(0.7, 0);
    engine.step(0.016);

    expect(Math.abs(engine.hostPaddle.vx)).toBeGreaterThan(420);
    engine.ball.x = engine.hostPaddle.x + engine.hostPaddle.width * 0.75;
    engine.ball.y = HOST_PADDLE_Y - engine.ball.radius + 2;
    engine.ball.vx = 0;
    engine.ball.vy = 480;

    engine.step(0.016);
    expect(engine.dashStrikes).toBe(1);
    expect(engine.ball.speed).toBeGreaterThan(600);
  });

  it('activa tiro de fuego al agacharse y aplica cooldown', () => {
    const engine = new PongEngine();
    engine.startNewMatch('host', 60, 1.0);
    engine.updateHostInput(0.5, 0.08);

    expect(engine.hostFireTimer).toBeGreaterThan(0);
    expect(engine.hostPowerCooldown).toBeGreaterThan(0);
    expect(engine.powersUsed).toBe(1);

    // Segundo intento inmediato no reactiva poder por cooldown
    engine.updateHostInput(0.5, 0.1);
    expect(engine.powersUsed).toBe(1);
  });

  it('anota goles al superar las porterías superior e inferior', () => {
    const engine = new PongEngine();
    engine.startNewMatch('host', 60, 1.0);
    engine.servePauseTimer = 0;

    engine.ball.x = LOGICAL_WIDTH * 0.5;
    engine.ball.y = -25;
    engine.ball.vy = -400;
    engine.step(0.02);
    expect(engine.hostScore).toBe(1);
    expect(engine.servePauseTimer).toBeGreaterThan(0);

    engine.servePauseTimer = 0;
    engine.ball.x = LOGICAL_WIDTH * 0.5;
    engine.ball.y = LOGICAL_HEIGHT + 25;
    engine.ball.vy = 400;
    engine.step(0.02);
    expect(engine.guestScore).toBe(1);
  });

  it('reconcilia snapshots en cliente Guest espejando su control 1:1', () => {
    const host = new PongEngine();
    host.startNewMatch('host', 60, 1.0);
    host.hostScore = 3;
    host.guestScore = 2;
    const snap = host.createSnapshot();

    const guest = new PongEngine();
    guest.startNewMatch('guest', 60, 1.0);
    guest.updateLocalGuestPrediction(0.2, 0);
    guest.step(0.05);
    // normX=0.2 del Guest equivale a worldNormX=0.8 en Host (extremo derecho)
    expect(guest.guestPaddle.x).toBeGreaterThan(LOGICAL_WIDTH * 0.5);

    guest.applyHostSnapshot(snap, 30);
    expect(guest.hostScore).toBe(3);
    expect(guest.guestScore).toBe(2);
    expect(guest.getSummary(false, 20, 'P2P').outcome).toBe('lose');
  });

  it('mueve la pala IA hacia la bola en modo solo_ai', () => {
    const engine = new PongEngine();
    engine.startNewMatch('solo_ai', 60, 1.0);
    engine.servePauseTimer = 0;
    const startX = engine.guestPaddle.x;

    engine.ball.x = LOGICAL_WIDTH - 100;
    engine.ball.vy = -350;
    for (let i = 0; i < 20; i++) engine.step(0.02);

    expect(engine.guestPaddle.x).toBeGreaterThan(startX);
  });

  it('extrapola la entrada del Guest con vx y descarta secuencias antiguas', () => {
    const engine = new PongEngine();
    engine.startNewMatch('host', 60, 1.0);

    // seq=10 coloca guest en normX=0.5 (centro) con vx positivo (+900 px/s) y 100ms RTT
    engine.updateGuestInput(0.5, false, 100, 900, 10);
    for (let i = 0; i < 6; i++) engine.step(0.016);
    const extrapolatedX = engine.guestPaddle.x;
    expect(extrapolatedX).toBeGreaterThan((LOGICAL_WIDTH - engine.guestPaddle.width) * 0.5);

    // Paquete fuera de orden (seq=9 < 10) intentando mover al extremo opuesto es ignorado
    engine.updateGuestInput(0.95, false, 100, -1200, 9);
    for (let i = 0; i < 6; i++) engine.step(0.016);
    expect(engine.guestPaddle.x).toBeCloseTo(extrapolatedX, 0);
  });

  it('interpola la pala del Host en cliente Guest a 60 Hz usando hvx y descarta ticks antiguos', () => {
    const host = new PongEngine();
    host.startNewMatch('host', 60, 1.0);
    host.step(0.016);
    const snap1 = host.createSnapshot();
    snap1.tick = 10;
    snap1.hx = 500;
    snap1.hvx = 800;

    const guest = new PongEngine();
    guest.startNewMatch('guest', 60, 1.0);
    const initialX = guest.hostPaddle.x;

    guest.applyHostSnapshot(snap1, 40);
    guest.step(0.016);
    guest.step(0.016);
    const afterInterpX = guest.hostPaddle.x;
    expect(afterInterpX).not.toBe(initialX);

    // Snapshot antiguo (tick=9 < 10) con posición extrema es ignorado
    guest.applyHostSnapshot({ ...snap1, tick: 9, hx: 50, hvx: 0 }, 40);
    guest.step(0.016);
    expect(guest.hostPaddle.x).toBeGreaterThan(200);
  });

  it('predice visualmente el rebote de la bola en la pala del Guest sin atravesarla', () => {
    const guest = new PongEngine();
    guest.startNewMatch('guest', 60, 1.0);
    guest.updateLocalGuestPrediction(0.5, 0);
    for (let i = 0; i < 10; i++) guest.step(0.02);

    guest.ball.x = guest.guestPaddle.x + guest.guestPaddle.width * 0.5;
    guest.ball.y = GUEST_PADDLE_Y + PADDLE_HEIGHT + guest.ball.radius - 2;
    guest.ball.vx = 0;
    guest.ball.vy = -500;

    guest.step(0.016);
    expect(guest.ball.vy).toBeGreaterThan(0);
    expect(guest.ball.y).toBeGreaterThanOrEqual(GUEST_PADDLE_Y + PADDLE_HEIGHT + guest.ball.radius);
  });
});
