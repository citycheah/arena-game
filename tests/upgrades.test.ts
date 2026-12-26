import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  UPGRADE_DEFINITIONS,
  UPGRADE_IDS,
  applyUpgrade,
  chooseUpgrade,
  createEmptyInput,
  createEnemy,
  createInitialGameState,
  rollUpgradeChoices,
  startRun,
  stepSimulation,
} from '../src/game';

describe('Upgrades & signature weapons', () => {
  it('magnetizes XP shard and enters level_up with 3 choices (at least 2 signature weapons at level 2)', () => {
    const state = createInitialGameState(101);
    startRun(state);
    state.enemies = [];
    state.pickups.push({
      id: 999,
      kind: 'xp',
      x: state.player.x + 50,
      y: state.player.y,
      vx: 0,
      vy: 0,
      value: 50,
      magnetized: false,
    });

    for (let i = 0; i < 20; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (state.phase === 'level_up') break;
    }

    expect(state.phase).toBe('level_up');
    expect(state.player.level).toBe(2);
    expect(state.pendingChoices.length).toBe(3);

    const sigCount = state.pendingChoices.filter(
      (c) => UPGRADE_DEFINITIONS[c.id].isSignatureWeapon,
    ).length;
    expect(sigCount).toBeGreaterThanOrEqual(2);

    const selectedId = state.pendingChoices[0].id;
    expect(chooseUpgrade(state, 0)).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.player.upgrades[selectedId]).toBe(1);
  });

  it('enforces max level cap and excludes maxed upgrades from rolls', () => {
    const state = createInitialGameState(102);
    startRun(state);
    for (const id of UPGRADE_IDS) {
      for (let i = 0; i < 6; i++) {
        applyUpgrade(state, id);
      }
      expect(state.player.upgrades[id]).toBe(UPGRADE_DEFINITIONS[id].maxLevel);
    }
    expect(rollUpgradeChoices(state)).toEqual([]);
  });

  it('fires chain_lightning across multiple targets and deals +25% bonus vs chilled enemies', () => {
    const state = createInitialGameState(103);
    startRun(state);
    state.enemies = [];
    state.player.primaryCooldownTimer = 10;
    applyUpgrade(state, 'chain_lightning');
    state.player.chainCooldownTimer = 0;

    const e1 = createEnemy(state, 'drifter', state.player.x + 120, state.player.y);
    e1.hp = 200;
    e1.chillTimer = 0;
    const e2 = createEnemy(state, 'drifter', state.player.x + 210, state.player.y);
    e2.hp = 200;
    e2.chillTimer = 2.0; // Chilled!
    state.enemies.push(e1, e2);

    stepSimulation(state, createEmptyInput(), FIXED_DT);

    const arcEvent = state.events.find((e) => e.type === 'chain_lightning');
    expect(arcEvent).toBeDefined();
    if (arcEvent && arcEvent.type === 'chain_lightning') {
      expect(arcEvent.points.length).toBe(3); // player + e1 + e2
    }
    const dmg1 = 200 - e1.hp;
    const dmg2 = 200 - e2.hp;
    expect(dmg1).toBeCloseTo(34, 1);
    expect(dmg2).toBeCloseTo(34 * 1.25, 1);
  });

  it('damages enemies with orbiting_blades and enforces per-enemy cooldown', () => {
    const state = createInitialGameState(104);
    startRun(state);
    state.enemies = [];
    state.player.primaryCooldownTimer = 10;
    applyUpgrade(state, 'orbiting_blades');

    // Place enemy right on blade 0 orbit position (radius 74).
    const enemy = createEnemy(state, 'drifter', state.player.x + 74, state.player.y);
    enemy.hp = 200;
    enemy.speed = 0;
    state.enemies.push(enemy);

    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(enemy.hp).toBeLessThan(200);
    const hpAfterFirstHit = enemy.hp;

    // Immediately next frame: blade cooldown protects enemy from double hit.
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(enemy.hp).toBe(hpAfterFirstHit);
  });

  it('triggers frost_nova, chilling and slowing enemies in range', () => {
    const state = createInitialGameState(105);
    startRun(state);
    state.enemies = [];
    state.player.primaryCooldownTimer = 10;
    applyUpgrade(state, 'frost_nova');
    state.player.frostCooldownTimer = 0;

    const enemy = createEnemy(state, 'drifter', state.player.x + 90, state.player.y);
    enemy.hp = 200;
    state.enemies.push(enemy);

    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.events.some((e) => e.type === 'frost_nova')).toBe(true);
    expect(enemy.chillTimer).toBeGreaterThan(2.5);
    expect(enemy.hp).toBeLessThan(200);
  });

  it('spawns and detonates dash_bomb mines (origin & arrival at level 3)', () => {
    const state = createInitialGameState(106);
    startRun(state);
    state.enemies = [];
    state.player.primaryCooldownTimer = 10;
    applyUpgrade(state, 'dash_bomb');
    applyUpgrade(state, 'dash_bomb');
    applyUpgrade(state, 'dash_bomb');

    const mineTarget = createEnemy(state, 'drifter', state.player.x, state.player.y);
    mineTarget.hp = 500;
    mineTarget.speed = 0;
    state.enemies.push(mineTarget);

    const dashInput = createEmptyInput();
    dashInput.moveX = 1;
    dashInput.dashPressed = true;
    stepSimulation(state, dashInput, FIXED_DT);
    expect(state.hazards.filter((h) => h.kind === 'dash_mine').length).toBe(1);

    // Run until dash finishes (arrival mine drops) and origin mine detonates.
    let sawTwoMines = false;
    let sawExplosion = false;
    for (let i = 0; i < 65; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (state.hazards.filter((h) => h.kind === 'dash_mine').length >= 2) sawTwoMines = true;
      if (state.events.some((e) => e.type === 'explosion' && e.color === '#ffb800')) sawExplosion = true;
    }

    expect(sawTwoMines).toBe(true);
    expect(sawExplosion).toBe(true);
    expect(mineTarget.hp).toBeLessThan(500);
  });

  it('bounces ricochet_laser between nearby enemies', () => {
    const state = createInitialGameState(107);
    startRun(state);
    state.enemies = [];
    state.player.primaryCooldownTimer = 10;
    applyUpgrade(state, 'ricochet_laser');
    state.player.laserCooldownTimer = 0;

    const e1 = createEnemy(state, 'drifter', state.player.x + 120, state.player.y);
    e1.hp = 200;
    e1.speed = 0;
    const e2 = createEnemy(state, 'drifter', state.player.x + 120, state.player.y + 110);
    e2.hp = 200;
    e2.speed = 0;
    state.enemies.push(e1, e2);

    for (let i = 0; i < 40; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }

    expect(e1.hp).toBeLessThan(200);
    expect(e2.hp).toBeLessThan(200);
    expect(state.events.some((e) => e.type === 'laser_bounce')).toBe(true);
  });
});
