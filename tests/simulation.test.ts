import { describe, expect, it } from 'vitest';
import {
  ARENA_HEIGHT,
  ARENA_PADDING,
  FIXED_DT,
  PLAYER_BASE_HP,
  PLAYER_BASE_SPEED,
  PLAYER_DASH_SPEED,
  createEmptyInput,
  createEnemy,
  createInitialGameState,
  restartRun,
  startRun,
  stepSimulation,
} from '../src/game';

describe('Core simulation mechanics', () => {
  it('moves player at consistent speed cardinally and diagonally (normalized)', () => {
    const sCard = createInitialGameState(1);
    startRun(sCard);
    sCard.enemies = [];
    const startX = sCard.player.x;
    const inputCard = createEmptyInput();
    inputCard.moveX = 1;
    stepSimulation(sCard, inputCard, FIXED_DT);
    const cardinalDist = sCard.player.x - startX;

    const sDiag = createInitialGameState(1);
    startRun(sDiag);
    sDiag.enemies = [];
    const startDX = sDiag.player.x;
    const startDY = sDiag.player.y;
    const inputDiag = createEmptyInput();
    inputDiag.moveX = 1;
    inputDiag.moveY = 1;
    stepSimulation(sDiag, inputDiag, FIXED_DT);
    const diagDist = Math.hypot(sDiag.player.x - startDX, sDiag.player.y - startDY);

    expect(cardinalDist).toBeCloseTo(PLAYER_BASE_SPEED * FIXED_DT, 4);
    expect(diagDist).toBeCloseTo(cardinalDist, 4);
  });

  it('clamps player inside arena boundaries', () => {
    const state = createInitialGameState(2);
    startRun(state);
    state.enemies = [];
    state.player.x = ARENA_PADDING + state.player.radius + 1;
    state.player.y = ARENA_HEIGHT - ARENA_PADDING - state.player.radius - 1;

    const input = createEmptyInput();
    input.moveX = -1;
    input.moveY = 1;
    for (let i = 0; i < 30; i++) {
      stepSimulation(state, input, FIXED_DT);
    }

    expect(state.player.x).toBe(ARENA_PADDING + state.player.radius);
    expect(state.player.y).toBe(ARENA_HEIGHT - ARENA_PADDING - state.player.radius);
  });

  it('triggers dash burst with invulnerability and cooldown', () => {
    const state = createInitialGameState(3);
    startRun(state);
    state.enemies = [];

    const dashInput = createEmptyInput();
    dashInput.moveX = 1;
    dashInput.dashPressed = true;
    stepSimulation(state, dashInput, FIXED_DT);

    expect(state.player.dashTimer).toBeGreaterThan(0);
    expect(state.player.invulnTimer).toBeGreaterThan(0);
    expect(state.player.dashCooldownTimer).toBeGreaterThan(0);
    expect(state.player.vx).toBeCloseTo(PLAYER_DASH_SPEED, 2);

    // Second dash press while on cooldown does not reset dash timer.
    const prevCooldown = state.player.dashCooldownTimer;
    stepSimulation(state, dashInput, FIXED_DT);
    expect(state.player.dashCooldownTimer).toBeLessThan(prevCooldown);
  });

  it('auto-aims, shoots projectiles, kills enemy, awards score, and spawns XP', () => {
    const state = createInitialGameState(4);
    startRun(state);
    state.enemies = [];
    const target = createEnemy(state, 'drifter', state.player.x + 150, state.player.y);
    target.hp = 15;
    state.enemies.push(target);

    for (let i = 0; i < 30; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (state.kills > 0) break;
    }

    expect(state.kills).toBe(1);
    expect(state.score).toBeGreaterThanOrEqual(100);
    expect(state.pickups.some((p) => p.kind === 'xp')).toBe(true);
    expect(state.events.some((e) => e.type === 'player_shoot')).toBe(true);
    expect(state.events.some((e) => e.type === 'enemy_killed')).toBe(true);
  });

  it('runs charger telegraph -> charge -> recover state machine', () => {
    const state = createInitialGameState(5);
    startRun(state);
    state.enemies = [];
    const charger = createEnemy(state, 'charger', state.player.x + 260, state.player.y);
    charger.attackCooldown = 0.01;
    state.enemies.push(charger);

    // Prevent player auto-fire from killing the charger during the test.
    state.player.primaryCooldownTimer = 10;

    let sawTelegraph = false;
    let sawCharge = false;
    let sawRecover = false;
    for (let i = 0; i < 140; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (charger.aiState === 'telegraph') sawTelegraph = true;
      if (charger.aiState === 'charge') sawCharge = true;
      if (charger.aiState === 'recover') sawRecover = true;
    }

    expect(sawTelegraph).toBe(true);
    expect(sawCharge).toBe(true);
    expect(sawRecover).toBe(true);
    expect(state.events.some((e) => e.type === 'enemy_telegraph')).toBe(true);
  });

  it('splits splitter enemy into two mini_drifters on death', () => {
    const state = createInitialGameState(6);
    startRun(state);
    state.enemies = [];
    const splitter = createEnemy(state, 'splitter', state.player.x + 110, state.player.y);
    splitter.hp = 10;
    state.enemies.push(splitter);

    for (let i = 0; i < 20; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (state.kills > 0) break;
    }

    expect(state.kills).toBe(1);
    expect(state.enemies.filter((e) => e.kind === 'mini_drifter').length).toBe(2);
  });

  it('makes orbiter_shooter fire enemy orbs toward the player', () => {
    const state = createInitialGameState(7);
    startRun(state);
    state.enemies = [];
    state.player.primaryCooldownTimer = 10;
    const shooter = createEnemy(state, 'orbiter_shooter', state.player.x + 300, state.player.y);
    shooter.attackCooldown = 0.01;
    state.enemies.push(shooter);

    for (let i = 0; i < 60; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }

    expect(state.projectiles.some((p) => p.owner === 'enemy' && p.kind === 'enemy_orb')).toBe(true);
  });

  it('freezes elapsed time and entities while paused', () => {
    const state = createInitialGameState(8);
    startRun(state);
    const pauseInput = createEmptyInput();
    pauseInput.pausePressed = true;

    stepSimulation(state, pauseInput, FIXED_DT);
    expect(state.phase).toBe('paused');

    const timeAtPause = state.elapsedTime;
    const xAtPause = state.player.x;
    const moveInput = createEmptyInput();
    moveInput.moveX = 1;
    stepSimulation(state, moveInput, FIXED_DT);

    expect(state.elapsedTime).toBe(timeAtPause);
    expect(state.player.x).toBe(xAtPause);

    stepSimulation(state, pauseInput, FIXED_DT);
    expect(state.phase).toBe('playing');
  });

  it('respects damage invulnerability frames and triggers gameover at 0 HP', () => {
    const state = createInitialGameState(9);
    startRun(state);
    state.enemies = [];
    state.player.primaryCooldownTimer = 10;
    const enemy = createEnemy(state, 'drifter', state.player.x, state.player.y);
    enemy.contactDamage = 60;
    state.enemies.push(enemy);

    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.player.hp).toBe(PLAYER_BASE_HP - 60);
    expect(state.player.invulnTimer).toBeGreaterThan(0);

    // Next tick still invulnerable: no double hit.
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.player.hp).toBe(PLAYER_BASE_HP - 60);

    // Expire i-frames and verify gameover transition.
    state.player.invulnTimer = 0;
    enemy.x = state.player.x;
    enemy.y = state.player.y;
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.player.hp).toBe(0);
    expect(state.phase).toBe('gameover');
    expect(state.events.some((e) => e.type === 'game_over' && !e.victory)).toBe(true);
  });

  it('cleanly resets every field on restartRun', () => {
    const state = createInitialGameState(10);
    startRun(state);
    state.score = 4200;
    state.kills = 19;
    state.elapsedTime = 123;
    state.player.hp = 12;
    state.player.level = 5;
    state.player.upgrades.chain_lightning = 3;
    state.phase = 'gameover';

    const fresh = restartRun(99);
    expect(fresh.phase).toBe('playing');
    expect(fresh.score).toBe(0);
    expect(fresh.kills).toBe(0);
    expect(fresh.elapsedTime).toBe(0);
    expect(fresh.player.hp).toBe(PLAYER_BASE_HP);
    expect(fresh.player.level).toBe(1);
    expect(fresh.player.upgrades.chain_lightning).toBe(0);
    expect(fresh.enemies.length).toBe(4);
    expect(fresh.projectiles.length).toBe(0);
    expect(fresh.pickups.length).toBe(0);
    expect(fresh.hazards.length).toBe(0);
  });
});
