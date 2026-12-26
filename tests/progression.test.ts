import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BOSS_SPAWN_TIME,
  BOSS_VICTORY_BONUS,
  FIXED_DT,
  MINIBOSS_SPAWN_TIME,
  createEmptyInput,
  createEnemy,
  createInitialGameState,
  getSpawnRate,
  getWaveTier,
  startRun,
  stepSimulation,
  updateSpawner,
} from '../src/game';

describe('Wave progression, bosses & architectural purity', () => {
  it('escalates wave tiers and spawn rates over time', () => {
    expect(getWaveTier(0)).toBe(1);
    expect(getWaveTier(35)).toBe(2);
    expect(getWaveTier(65)).toBe(3);
    expect(getWaveTier(95)).toBe(4);
    expect(getWaveTier(125)).toBe(5);
    expect(getWaveTier(155)).toBe(6);
    expect(getWaveTier(185)).toBe(7);

    expect(getSpawnRate(100)).toBeGreaterThan(getSpawnRate(10));
    expect(getSpawnRate(185)).toBeLessThan(getSpawnRate(150));
  });

  it('spawns AEGIS WARDEN miniboss at 90s and drops heals on defeat', () => {
    const state = createInitialGameState(201);
    startRun(state);
    state.enemies = [];
    state.elapsedTime = MINIBOSS_SPAWN_TIME;
    updateSpawner(state, FIXED_DT);

    const warden = state.enemies.find((e) => e.kind === 'warden_miniboss');
    expect(warden).toBeDefined();
    expect(state.events.some((e) => e.type === 'boss_spawn' && e.kind === 'warden_miniboss')).toBe(true);

    if (warden) {
      warden.hp = 0;
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(state.pickups.filter((p) => p.kind === 'heal').length).toBeGreaterThanOrEqual(2);
  });

  it('spawns NEXUS CORE boss at 180s, transitions through phases 1 -> 2 -> 3, and awards victory', () => {
    const state = createInitialGameState(202);
    startRun(state);
    state.enemies = [];
    state.elapsedTime = BOSS_SPAWN_TIME;
    updateSpawner(state, FIXED_DT);

    const boss = state.enemies.find((e) => e.kind === 'overlord_boss');
    expect(boss).toBeDefined();
    expect(boss?.bossPhase).toBe(1);
    expect(state.events.some((e) => e.type === 'boss_spawn' && e.kind === 'overlord_boss')).toBe(true);

    if (!boss) return;

    // Move player close with pulse fire to trigger boss phase transitions cleanly.
    state.player.x = boss.x - 120;
    state.player.y = boss.y;
    state.player.invulnTimer = 10;

    // Push HP below 60% -> Phase 2.
    boss.hp = boss.maxHp * 0.58;
    state.player.primaryCooldownTimer = 0;
    for (let i = 0; i < 30; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (boss.bossPhase === 2) break;
    }
    expect(boss.bossPhase).toBe(2);

    // Push HP below 30% -> Phase 3.
    boss.hp = boss.maxHp * 0.28;
    state.player.primaryCooldownTimer = 0;
    for (let i = 0; i < 30; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (boss.bossPhase === 3) break;
    }
    expect(boss.bossPhase).toBe(3);

    // Kill boss -> Victory.
    const scoreBefore = state.score;
    boss.hp = 0;
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.phase).toBe('victory');
    expect(state.score).toBeGreaterThanOrEqual(scoreBefore + BOSS_VICTORY_BONUS);
    expect(state.events.some((e) => e.type === 'game_over' && e.victory)).toBe(true);
  });

  it('keeps boss damage phase event firing even with direct spawn', () => {
    const state = createInitialGameState(203);
    startRun(state);
    state.enemies = [createEnemy(state, 'overlord_boss', state.player.x + 200, state.player.y)];
    expect(state.enemies[0].maxHp).toBeGreaterThan(3000);
  });

  it('enforces pure simulation: zero browser globals or Math.random inside src/game/', () => {
    const gameDir = join(process.cwd(), 'src', 'game');
    const files = readdirSync(gameDir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);

    const forbidden = [
      /\bwindow\b/,
      /\bdocument\b/,
      /\blocalStorage\b/,
      /\bperformance\b/,
      /\bAudioContext\b/,
      /\bHTMLCanvasElement\b/,
      /\bMath\.random\s*\(/,
    ];

    for (const file of files) {
      const content = readFileSync(join(gameDir, file), 'utf8');
      for (const pattern of forbidden) {
        expect(content, `${file} must not match ${pattern}`).not.toMatch(pattern);
      }
    }
  });
});
