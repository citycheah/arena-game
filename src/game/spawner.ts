import {
  ARENA_HEIGHT,
  ARENA_PADDING,
  ARENA_WIDTH,
  BOSS_NAME,
  BOSS_SPAWN_TIME,
  MAX_ENEMIES_DURING_BOSS,
  MAX_ENEMIES_NORMAL,
  MINIBOSS_NAME,
  MINIBOSS_SPAWN_TIME,
} from './constants';
import { clamp, distSq } from './math';
import { nextRandom, randomRange } from './rng';
import type { EnemyKind, EnemyState, GameState } from './types';

function allocateId(state: GameState): number {
  const id = state.nextId;
  state.nextId += 1;
  return id;
}

export function getWaveTier(elapsedTime: number): number {
  if (elapsedTime >= BOSS_SPAWN_TIME) return 7;
  return Math.min(6, Math.floor(elapsedTime / 30) + 1);
}

export function pickSpawnPoint(
  state: GameState,
  minDist: number,
  maxDist: number,
): { x: number; y: number } {
  const p = state.player;
  const margin = ARENA_PADDING + 26;
  const baseAngle = nextRandom(state) * Math.PI * 2;

  let bestX = clamp(p.x + Math.cos(baseAngle) * minDist, margin, ARENA_WIDTH - margin);
  let bestY = clamp(p.y + Math.sin(baseAngle) * minDist, margin, ARENA_HEIGHT - margin);
  let bestDistSq = distSq(p.x, p.y, bestX, bestY);

  for (let i = 0; i < 8; i++) {
    const angle = baseAngle + i * ((Math.PI * 2) / 8);
    const radius = randomRange(state, minDist, maxDist);
    const x = clamp(p.x + Math.cos(angle) * radius, margin, ARENA_WIDTH - margin);
    const y = clamp(p.y + Math.sin(angle) * radius, margin, ARENA_HEIGHT - margin);
    const d2 = distSq(p.x, p.y, x, y);
    if (d2 >= minDist * minDist * 0.85) {
      return { x, y };
    }
    if (d2 > bestDistSq) {
      bestX = x;
      bestY = y;
      bestDistSq = d2;
    }
  }

  return { x: bestX, y: bestY };
}

export function createEnemy(
  state: GameState,
  kind: EnemyKind,
  x: number,
  y: number,
): EnemyState {
  const hpScale = 1 + state.elapsedTime / 150;
  const id = allocateId(state);
  const orbitDir: 1 | -1 = nextRandom(state) < 0.5 ? 1 : -1;

  const base: EnemyState = {
    id,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    radius: 16,
    hp: 36,
    maxHp: 36,
    speed: 105,
    contactDamage: 12,
    xpValue: 10,
    scoreValue: 100,
    aiState: 'pursue',
    aiTimer: 0,
    attackCooldown: 1.6,
    telegraphAngle: 0,
    chillTimer: 0,
    hitFlashTimer: 0,
    bladeHitCooldown: 0,
    bossPhase: 1,
    laserAngle: 0,
    laserTelegraphTimer: 0,
    laserActiveTimer: 0,
    laserCooldownTimer: 3.5,
    summonCooldown: 5.5,
    orbitDir,
  };

  switch (kind) {
    case 'drifter':
      base.radius = 15;
      base.maxHp = Math.round(34 * hpScale);
      base.hp = base.maxHp;
      base.speed = 98 + Math.min(48, state.elapsedTime * 0.25);
      base.contactDamage = 12;
      base.xpValue = 12;
      base.scoreValue = 100;
      break;
    case 'mini_drifter':
      base.radius = 10;
      base.maxHp = Math.round(18 * hpScale);
      base.hp = base.maxHp;
      base.speed = 148 + Math.min(40, state.elapsedTime * 0.2);
      base.contactDamage = 8;
      base.xpValue = 7;
      base.scoreValue = 65;
      break;
    case 'charger':
      base.radius = 17;
      base.maxHp = Math.round(52 * hpScale);
      base.hp = base.maxHp;
      base.speed = 112;
      base.contactDamage = 18;
      base.xpValue = 18;
      base.scoreValue = 180;
      base.attackCooldown = randomRange(state, 1.4, 2.5);
      break;
    case 'orbiter_shooter':
      base.radius = 18;
      base.maxHp = Math.round(62 * hpScale);
      base.hp = base.maxHp;
      base.speed = 92;
      base.contactDamage = 12;
      base.xpValue = 22;
      base.scoreValue = 220;
      base.attackCooldown = randomRange(state, 1.8, 2.8);
      break;
    case 'splitter':
      base.radius = 23;
      base.maxHp = Math.round(92 * hpScale);
      base.hp = base.maxHp;
      base.speed = 76;
      base.contactDamage = 16;
      base.xpValue = 24;
      base.scoreValue = 250;
      break;
    case 'warden_miniboss':
      base.radius = 36;
      base.maxHp = Math.round(1150 * (0.95 + state.elapsedTime / 300));
      base.hp = base.maxHp;
      base.speed = 106;
      base.contactDamage = 24;
      base.xpValue = 180;
      base.scoreValue = 3000;
      base.attackCooldown = 2.0;
      break;
    case 'overlord_boss':
      base.radius = 52;
      base.maxHp = 4200;
      base.hp = 4200;
      base.speed = 92;
      base.contactDamage = 28;
      base.xpValue = 400;
      base.scoreValue = 15000;
      base.attackCooldown = 1.4;
      base.laserCooldownTimer = 3.2;
      base.summonCooldown = 6.0;
      break;
  }

  return base;
}

export function spawnInitialWave(state: GameState): void {
  const count = 4;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + randomRange(state, -0.25, 0.25);
    const radius = randomRange(state, 320, 410);
    const x = clamp(state.player.x + Math.cos(angle) * radius, ARENA_PADDING + 40, ARENA_WIDTH - ARENA_PADDING - 40);
    const y = clamp(state.player.y + Math.sin(angle) * radius, ARENA_PADDING + 40, ARENA_HEIGHT - ARENA_PADDING - 40);
    state.enemies.push(createEnemy(state, 'drifter', x, y));
  }
}

export function pickEnemyKindForTime(state: GameState): EnemyKind {
  const t = state.elapsedTime;
  const roll = nextRandom(state);

  if (t < 30) {
    return 'drifter';
  }
  if (t < 60) {
    return roll < 0.72 ? 'drifter' : 'charger';
  }
  if (t < 90) {
    if (roll < 0.54) return 'drifter';
    if (roll < 0.8) return 'charger';
    return 'orbiter_shooter';
  }
  if (t < 120) {
    if (roll < 0.42) return 'drifter';
    if (roll < 0.66) return 'charger';
    if (roll < 0.84) return 'orbiter_shooter';
    return 'splitter';
  }
  if (roll < 0.34) return 'drifter';
  if (roll < 0.58) return 'charger';
  if (roll < 0.8) return 'orbiter_shooter';
  return 'splitter';
}

export function getSpawnRate(elapsedTime: number): number {
  if (elapsedTime >= BOSS_SPAWN_TIME) return 0.45;
  if (elapsedTime < 30) return 1.55 + (elapsedTime / 30) * 0.6;
  if (elapsedTime < 60) return 2.15 + ((elapsedTime - 30) / 30) * 0.6;
  if (elapsedTime < 90) return 2.55 + ((elapsedTime - 60) / 30) * 0.45;
  if (elapsedTime < 120) return 2.75 + ((elapsedTime - 90) / 30) * 0.35;
  return Math.min(3.9, 3.1 + ((elapsedTime - 120) / 60) * 0.8);
}

export function updateSpawner(state: GameState, dt: number): void {
  state.waveTier = getWaveTier(state.elapsedTime);

  if (!state.minibossSpawned && state.elapsedTime >= MINIBOSS_SPAWN_TIME) {
    state.minibossSpawned = true;
    const pos = pickSpawnPoint(state, 440, 540);
    state.enemies.push(createEnemy(state, 'warden_miniboss', pos.x, pos.y));
    state.events.push({
      type: 'boss_spawn',
      kind: 'warden_miniboss',
      name: MINIBOSS_NAME,
    });
  }

  if (!state.bossSpawned && state.elapsedTime >= BOSS_SPAWN_TIME) {
    state.bossSpawned = true;
    const pos = pickSpawnPoint(state, 460, 560);
    state.enemies.push(createEnemy(state, 'overlord_boss', pos.x, pos.y));
    state.events.push({
      type: 'boss_spawn',
      kind: 'overlord_boss',
      name: BOSS_NAME,
    });
  }

  const hasBoss = state.enemies.some((e) => e.kind === 'overlord_boss');
  const cap = hasBoss ? MAX_ENEMIES_DURING_BOSS : MAX_ENEMIES_NORMAL;
  const regularCount = state.enemies.filter(
    (e) => e.kind !== 'warden_miniboss' && e.kind !== 'overlord_boss',
  ).length;

  state.spawnAccumulator += getSpawnRate(state.elapsedTime) * dt;
  while (state.spawnAccumulator >= 1) {
    state.spawnAccumulator -= 1;
    if (regularCount < cap) {
      const pos = pickSpawnPoint(state, 400, 560);
      const kind = pickEnemyKindForTime(state);
      state.enemies.push(createEnemy(state, kind, pos.x, pos.y));
    }
  }
}
