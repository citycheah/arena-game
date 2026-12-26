import {
  ARENA_HEIGHT,
  ARENA_PADDING,
  ARENA_WIDTH,
  BASE_XP_TO_NEXT,
  BLADE_HIT_COOLDOWN,
  BLADE_HIT_RADIUS,
  BLADE_ORBIT_RADIUS,
  BOSS_LASER_HALF_WIDTH,
  BOSS_LASER_LENGTH,
  BOSS_VICTORY_BONUS,
  CHAIN_JUMP_RANGE,
  CHAIN_RANGE,
  COMBO_DURATION,
  FROST_CHILL_DURATION,
  FROST_SLOW_MULTIPLIER,
  MAX_PICKUPS,
  PLAYER_BASE_HP,
  PLAYER_BASE_PICKUP_RADIUS,
  PLAYER_BASE_RADIUS,
  PLAYER_BASE_SPEED,
  PLAYER_DASH_COOLDOWN,
  PLAYER_DASH_DURATION,
  PLAYER_DASH_INVULN,
  PLAYER_DASH_SPEED,
  PLAYER_HIT_INVULN,
  PRIMARY_AUTO_AIM_RANGE,
  PRIMARY_BASE_COOLDOWN,
  PRIMARY_BASE_DAMAGE,
  PRIMARY_BULLET_RADIUS,
  PRIMARY_BULLET_SPEED,
  PRIMARY_BULLET_TTL,
} from './constants';
import {
  circlesOverlap,
  clamp,
  distSq,
  normalize,
  pointToSegmentDistSq,
} from './math';
import { nextRandom, randomRange } from './rng';
import { createEnemy, spawnInitialWave, updateSpawner } from './spawner';
import type {
  EnemyState,
  GameEvent,
  GameState,
  InputFrame,
  PlayerState,
  Vec2,
} from './types';
import {
  applyUpgrade,
  createEmptyUpgrades,
  getXpToNextLevel,
  rollUpgradeChoices,
} from './upgrades';

function allocateId(state: GameState): number {
  const id = state.nextId;
  state.nextId += 1;
  return id;
}

function createInitialPlayer(): PlayerState {
  return {
    x: ARENA_WIDTH / 2,
    y: ARENA_HEIGHT / 2,
    vx: 0,
    vy: 0,
    radius: PLAYER_BASE_RADIUS,
    hp: PLAYER_BASE_HP,
    maxHp: PLAYER_BASE_HP,
    hpRegen: 0,
    speed: PLAYER_BASE_SPEED,
    aimAngle: -Math.PI / 2,
    invulnTimer: 0,
    dashTimer: 0,
    dashDirX: 0,
    dashDirY: -1,
    dashCooldownTimer: 0,
    dashCooldown: PLAYER_DASH_COOLDOWN,
    primaryCooldownTimer: 0,
    chainCooldownTimer: 0,
    frostCooldownTimer: 0,
    laserCooldownTimer: 0,
    bladeAngle: 0,
    pickupRadius: PLAYER_BASE_PICKUP_RADIUS,
    xpMultiplier: 1,
    level: 1,
    xp: 0,
    xpToNext: BASE_XP_TO_NEXT,
    upgrades: createEmptyUpgrades(),
  };
}

export function createInitialGameState(seed = 1337): GameState {
  const normalizedSeed = seed | 0;
  return {
    seed: normalizedSeed,
    rngState: normalizedSeed,
    phase: 'title',
    nextId: 1,
    elapsedTime: 0,
    score: 0,
    combo: 0,
    comboTimer: 0,
    kills: 0,
    waveTier: 1,
    minibossSpawned: false,
    bossSpawned: false,
    spawnAccumulator: 0,
    player: createInitialPlayer(),
    enemies: [],
    projectiles: [],
    hazards: [],
    pickups: [],
    pendingChoices: [],
    events: [],
  };
}

export function startRun(state: GameState): void {
  const seed = state.seed | 0;
  state.rngState = seed;
  state.phase = 'playing';
  state.nextId = 1;
  state.elapsedTime = 0;
  state.score = 0;
  state.combo = 0;
  state.comboTimer = 0;
  state.kills = 0;
  state.waveTier = 1;
  state.minibossSpawned = false;
  state.bossSpawned = false;
  state.spawnAccumulator = 0;
  state.player = createInitialPlayer();
  state.enemies = [];
  state.projectiles = [];
  state.hazards = [];
  state.pickups = [];
  state.pendingChoices = [];
  state.events = [];
  spawnInitialWave(state);
}

export function restartRun(seed: number): GameState {
  const state = createInitialGameState(seed);
  startRun(state);
  return state;
}

export function returnToTitle(seed: number): GameState {
  return createInitialGameState(seed);
}

export function togglePause(state: GameState): void {
  if (state.phase === 'playing') {
    state.phase = 'paused';
  } else if (state.phase === 'paused') {
    state.phase = 'playing';
  }
}

export function drainEvents(state: GameState): GameEvent[] {
  if (state.events.length === 0) return [];
  const drained = state.events;
  state.events = [];
  return drained;
}

export function clearEvents(state: GameState): void {
  state.events.length = 0;
}

export function chooseUpgrade(state: GameState, choiceIndex: number): boolean {
  if (state.phase !== 'level_up') return false;
  const choice = state.pendingChoices[choiceIndex];
  if (!choice) return false;
  const applied = applyUpgrade(state, choice.id);
  if (!applied) return false;
  state.pendingChoices = [];
  state.phase = 'playing';
  checkPendingLevelUp(state);
  return true;
}

function checkPendingLevelUp(state: GameState): void {
  if (state.phase !== 'playing') return;
  if (state.player.xp >= state.player.xpToNext) {
    state.player.xp -= state.player.xpToNext;
    state.player.level += 1;
    state.player.xpToNext = getXpToNextLevel(state.player.level);
    const choices = rollUpgradeChoices(state);
    state.events.push({ type: 'level_up', level: state.player.level });
    if (choices.length > 0) {
      state.pendingChoices = choices;
      state.phase = 'level_up';
    } else {
      // All upgrades maxed: award instant repair + bonus score.
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + 25);
      state.score += 500;
      state.events.push({ type: 'player_heal', x: state.player.x, y: state.player.y, amount: 25 });
    }
  }
}

function dropDashMine(state: GameState, x: number, y: number, lvl: number): void {
  state.hazards.push({
    id: allocateId(state),
    owner: 'player',
    kind: 'dash_mine',
    x,
    y,
    radius: 108 + lvl * 18,
    fuseTimer: 0.72,
    maxFuse: 0.72,
    damage: 55 + lvl * 25,
  });
}

function findNearestEnemy(
  state: GameState,
  x: number,
  y: number,
  maxRange: number,
  excludedIds?: Set<number> | number[],
): EnemyState | null {
  const maxD2 = maxRange * maxRange;
  let best: EnemyState | null = null;
  let bestD2 = maxD2;
  for (let i = 0; i < state.enemies.length; i++) {
    const enemy = state.enemies[i];
    if (enemy.hp <= 0) continue;
    if (excludedIds) {
      if (excludedIds instanceof Set) {
        if (excludedIds.has(enemy.id)) continue;
      } else if (excludedIds.includes(enemy.id)) {
        continue;
      }
    }
    const d2 = distSq(x, y, enemy.x, enemy.y);
    if (d2 <= bestD2) {
      bestD2 = d2;
      best = enemy;
    }
  }
  return best;
}

function spawnPickup(state: GameState, kind: 'xp' | 'heal', x: number, y: number, value: number): void {
  if (state.pickups.length >= MAX_PICKUPS) {
    if (kind === 'xp') {
      // Consolidate into nearest existing XP shard so total XP is preserved.
      const existing = state.pickups.find((it) => it.kind === 'xp');
      if (existing) {
        existing.value += value;
        return;
      }
    }
    return;
  }
  const angle = nextRandom(state) * Math.PI * 2;
  const speed = randomRange(state, 35, 90);
  state.pickups.push({
    id: allocateId(state),
    kind,
    x: clamp(x, ARENA_PADDING + 12, ARENA_WIDTH - ARENA_PADDING - 12),
    y: clamp(y, ARENA_PADDING + 12, ARENA_HEIGHT - ARENA_PADDING - 12),
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    value,
    magnetized: false,
  });
}

function damageEnemy(
  state: GameState,
  enemy: EnemyState,
  amount: number,
  color: string,
  crit = false,
  knockX = 0,
  knockY = 0,
  knockStrength = 0,
): void {
  if (enemy.hp <= 0) return;
  enemy.hp -= amount;
  enemy.hitFlashTimer = 0.09;

  if (knockStrength > 0) {
    const resistance =
      enemy.kind === 'overlord_boss' ? 0.08 : enemy.kind === 'warden_miniboss' ? 0.25 : 1.0;
    const norm = normalize(knockX, knockY);
    enemy.vx += norm.x * knockStrength * resistance;
    enemy.vy += norm.y * knockStrength * resistance;
  }

  state.events.push({
    type: 'enemy_hit',
    x: enemy.x,
    y: enemy.y,
    amount: Math.round(amount),
    crit,
    color,
  });

  if (enemy.kind === 'overlord_boss' && enemy.hp > 0) {
    const ratio = enemy.hp / enemy.maxHp;
    const nextPhase: 1 | 2 | 3 = ratio <= 0.3 ? 3 : ratio <= 0.6 ? 2 : 1;
    if (nextPhase > enemy.bossPhase) {
      enemy.bossPhase = nextPhase;
      enemy.aiState = 'pursue';
      enemy.aiTimer = 0;
      enemy.laserTelegraphTimer = 0;
      enemy.laserActiveTimer = 0;
      enemy.attackCooldown = 0.9;
      state.events.push({ type: 'boss_phase', phase: nextPhase });
      state.events.push({
        type: 'explosion',
        x: enemy.x,
        y: enemy.y,
        radius: 170,
        color: nextPhase === 3 ? '#ff2a6d' : '#ffb800',
        heavy: true,
      });
    }
  }
}

function damagePlayer(state: GameState, amount: number): void {
  const p = state.player;
  if (p.invulnTimer > 0 || state.phase !== 'playing') return;
  p.hp = Math.max(0, p.hp - amount);
  p.invulnTimer = PLAYER_HIT_INVULN;
  state.combo = 0;
  state.comboTimer = 0;
  state.events.push({ type: 'player_hit', x: p.x, y: p.y, amount: Math.round(amount) });

  if (p.hp <= 0) {
    state.phase = 'gameover';
    state.events.push({ type: 'game_over', victory: false, score: state.score });
  }
}

function updatePlayer(state: GameState, input: InputFrame, dt: number): void {
  const p = state.player;

  if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
  if (p.dashCooldownTimer > 0) p.dashCooldownTimer = Math.max(0, p.dashCooldownTimer - dt);
  if (p.hpRegen > 0 && p.hp < p.maxHp) {
    p.hp = Math.min(p.maxHp, p.hp + p.hpRegen * dt);
  }

  const move = normalize(input.moveX, input.moveY);

  if (input.dashPressed && p.dashCooldownTimer <= 0 && p.dashTimer <= 0) {
    const dirX = move.len > 0 ? move.x : Math.cos(p.aimAngle);
    const dirY = move.len > 0 ? move.y : Math.sin(p.aimAngle);
    p.dashDirX = dirX;
    p.dashDirY = dirY;
    p.dashTimer = PLAYER_DASH_DURATION;
    p.dashCooldownTimer = p.dashCooldown;
    p.invulnTimer = Math.max(p.invulnTimer, PLAYER_DASH_INVULN);
    state.events.push({
      type: 'player_dash',
      x: p.x,
      y: p.y,
      angle: Math.atan2(dirY, dirX),
    });

    if (p.upgrades.dash_bomb > 0) {
      dropDashMine(state, p.x, p.y, p.upgrades.dash_bomb);
    }
  }

  if (p.dashTimer > 0) {
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    p.vx = p.dashDirX * PLAYER_DASH_SPEED;
    p.vy = p.dashDirY * PLAYER_DASH_SPEED;
    if (p.dashTimer === 0 && p.upgrades.dash_bomb >= 3) {
      dropDashMine(state, p.x, p.y, p.upgrades.dash_bomb);
    }
  } else {
    p.vx = move.x * p.speed;
    p.vy = move.y * p.speed;
  }

  p.x = clamp(p.x + p.vx * dt, ARENA_PADDING + p.radius, ARENA_WIDTH - ARENA_PADDING - p.radius);
  p.y = clamp(p.y + p.vy * dt, ARENA_PADDING + p.radius, ARENA_HEIGHT - ARENA_PADDING - p.radius);

  // Aim direction: manual pointer aim takes priority when active, otherwise auto-aim nearest enemy.
  if (input.manualAim && input.aimWorldX !== null && input.aimWorldY !== null) {
    p.aimAngle = Math.atan2(input.aimWorldY - p.y, input.aimWorldX - p.x);
  } else {
    const target = findNearestEnemy(state, p.x, p.y, PRIMARY_AUTO_AIM_RANGE);
    if (target) {
      p.aimAngle = Math.atan2(target.y - p.y, target.x - p.x);
    } else if (move.len > 0) {
      p.aimAngle = Math.atan2(move.y, move.x);
    }
  }
}

function firePrimaryWeapon(state: GameState, dt: number, manualAim: boolean): void {
  const p = state.player;
  p.primaryCooldownTimer -= dt;
  if (p.primaryCooldownTimer > 0) return;

  const target = manualAim ? null : findNearestEnemy(state, p.x, p.y, PRIMARY_AUTO_AIM_RANGE);
  if (!manualAim && !target) return;

  const lvl = p.upgrades.pulse_overclock;
  const cooldown = Math.max(0.08, PRIMARY_BASE_COOLDOWN / (1 + lvl * 0.2));
  const damage = PRIMARY_BASE_DAMAGE * (1 + lvl * 0.18);
  const boltCount = lvl >= 4 ? 3 : lvl >= 2 ? 2 : 1;
  const spread = boltCount === 3 ? 0.14 : boltCount === 2 ? 0.1 : 0;

  for (let i = 0; i < boltCount; i++) {
    const offset = boltCount === 1 ? 0 : (i - (boltCount - 1) / 2) * spread;
    const angle = p.aimAngle + offset;
    state.projectiles.push({
      id: allocateId(state),
      owner: 'player',
      kind: 'pulse',
      x: p.x + Math.cos(angle) * (p.radius + 8),
      y: p.y + Math.sin(angle) * (p.radius + 8),
      vx: Math.cos(angle) * PRIMARY_BULLET_SPEED,
      vy: Math.sin(angle) * PRIMARY_BULLET_SPEED,
      radius: PRIMARY_BULLET_RADIUS,
      damage,
      ttl: PRIMARY_BULLET_TTL,
      bouncesLeft: 0,
      hitEnemyIds: [],
      color: '#00f0ff',
    });
  }

  p.primaryCooldownTimer = cooldown;
  state.events.push({ type: 'player_shoot', x: p.x, y: p.y, angle: p.aimAngle });
}

function updateChainLightning(state: GameState, dt: number): void {
  const p = state.player;
  const lvl = p.upgrades.chain_lightning;
  if (lvl <= 0) return;

  p.chainCooldownTimer -= dt;
  if (p.chainCooldownTimer > 0) return;

  const first = findNearestEnemy(state, p.x, p.y, CHAIN_RANGE);
  if (!first) return;

  const maxTargets = 2 + lvl;
  const baseDamage = 22 + lvl * 12;
  const visited = new Set<number>();
  const points: Vec2[] = [{ x: p.x, y: p.y }];
  let current: EnemyState | null = first;

  for (let step = 0; step < maxTargets && current; step++) {
    visited.add(current.id);
    points.push({ x: current.x, y: current.y });
    const chillBonus = current.chillTimer > 0 ? 1.25 : 1.0;
    damageEnemy(
      state,
      current,
      baseDamage * chillBonus,
      chillBonus > 1 ? '#a5f3fc' : '#38f9ff',
      chillBonus > 1,
    );
    current = findNearestEnemy(state, current.x, current.y, CHAIN_JUMP_RANGE, visited);
  }

  p.chainCooldownTimer = Math.max(0.95, 2.2 - lvl * 0.24);
  state.events.push({ type: 'chain_lightning', points });
}

function updateOrbitingBlades(state: GameState, dt: number): void {
  const p = state.player;
  const lvl = p.upgrades.orbiting_blades;
  if (lvl <= 0) return;

  const bladeCount = 1 + lvl;
  const angularSpeed = 2.6 + lvl * 0.3;
  p.bladeAngle = (p.bladeAngle + angularSpeed * dt) % (Math.PI * 2);
  const damage = 18 + lvl * 9;

  for (let b = 0; b < bladeCount; b++) {
    const angle = p.bladeAngle + (b / bladeCount) * Math.PI * 2;
    const bx = p.x + Math.cos(angle) * BLADE_ORBIT_RADIUS;
    const by = p.y + Math.sin(angle) * BLADE_ORBIT_RADIUS;

    for (let i = 0; i < state.enemies.length; i++) {
      const enemy = state.enemies[i];
      if (enemy.hp <= 0 || enemy.bladeHitCooldown > 0) continue;
      if (circlesOverlap(bx, by, BLADE_HIT_RADIUS, enemy.x, enemy.y, enemy.radius)) {
        enemy.bladeHitCooldown = BLADE_HIT_COOLDOWN;
        damageEnemy(
          state,
          enemy,
          damage,
          '#00ff9d',
          false,
          enemy.x - p.x,
          enemy.y - p.y,
          170,
        );
      }
    }
  }
}

function updateFrostNova(state: GameState, dt: number): void {
  const p = state.player;
  const lvl = p.upgrades.frost_nova;
  if (lvl <= 0) return;

  p.frostCooldownTimer -= dt;
  if (p.frostCooldownTimer > 0) return;

  const radius = 135 + lvl * 28;
  const damage = 16 + lvl * 10;
  p.frostCooldownTimer = Math.max(2.6, 5.2 - lvl * 0.45);

  state.events.push({ type: 'frost_nova', x: p.x, y: p.y, radius });

  for (let i = 0; i < state.enemies.length; i++) {
    const enemy = state.enemies[i];
    if (enemy.hp <= 0) continue;
    if (circlesOverlap(p.x, p.y, radius, enemy.x, enemy.y, enemy.radius)) {
      enemy.chillTimer = Math.max(enemy.chillTimer, FROST_CHILL_DURATION);
      damageEnemy(
        state,
        enemy,
        damage,
        '#7dd3fc',
        false,
        enemy.x - p.x,
        enemy.y - p.y,
        210,
      );
    }
  }
}

function updateRicochetLaser(state: GameState, dt: number): void {
  const p = state.player;
  const lvl = p.upgrades.ricochet_laser;
  if (lvl <= 0) return;

  p.laserCooldownTimer -= dt;
  if (p.laserCooldownTimer > 0) return;

  const target = findNearestEnemy(state, p.x, p.y, 760);
  if (!target) return;

  const angle = Math.atan2(target.y - p.y, target.x - p.x);
  const speed = 940;
  state.projectiles.push({
    id: allocateId(state),
    owner: 'player',
    kind: 'ricochet',
    x: p.x + Math.cos(angle) * (p.radius + 8),
    y: p.y + Math.sin(angle) * (p.radius + 8),
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius: 6,
    damage: 28 + lvl * 14,
    ttl: 2.2,
    bouncesLeft: 1 + lvl,
    hitEnemyIds: [],
    color: '#ff4df0',
  });

  p.laserCooldownTimer = Math.max(1.05, 2.35 - lvl * 0.25);
}

function updateHazards(state: GameState, dt: number): void {
  const p = state.player;
  for (let i = state.hazards.length - 1; i >= 0; i--) {
    const h = state.hazards[i];
    h.fuseTimer -= dt;
    if (h.fuseTimer > 0) continue;

    state.hazards.splice(i, 1);

    if (h.owner === 'player') {
      state.events.push({
        type: 'explosion',
        x: h.x,
        y: h.y,
        radius: h.radius,
        color: '#ffb800',
        heavy: true,
      });
      for (let j = 0; j < state.enemies.length; j++) {
        const enemy = state.enemies[j];
        if (enemy.hp <= 0) continue;
        if (circlesOverlap(h.x, h.y, h.radius, enemy.x, enemy.y, enemy.radius)) {
          damageEnemy(
            state,
            enemy,
            h.damage,
            '#ffb800',
            true,
            enemy.x - h.x,
            enemy.y - h.y,
            240,
          );
        }
      }
    } else {
      state.events.push({
        type: 'explosion',
        x: h.x,
        y: h.y,
        radius: h.radius,
        color: '#ff2a6d',
        heavy: true,
      });
      if (circlesOverlap(h.x, h.y, h.radius, p.x, p.y, p.radius)) {
        damagePlayer(state, h.damage);
      }
    }
  }
}

function updateProjectiles(state: GameState, dt: number): void {
  const p = state.player;
  const minX = ARENA_PADDING;
  const maxX = ARENA_WIDTH - ARENA_PADDING;
  const minY = ARENA_PADDING;
  const maxY = ARENA_HEIGHT - ARENA_PADDING;

  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const proj = state.projectiles[i];
    const prevX = proj.x;
    const prevY = proj.y;
    proj.x += proj.vx * dt;
    proj.y += proj.vy * dt;
    proj.ttl -= dt;

    if (proj.ttl <= 0) {
      state.projectiles.splice(i, 1);
      continue;
    }

    // Arena boundary handling.
    if (proj.x < minX || proj.x > maxX || proj.y < minY || proj.y > maxY) {
      if (proj.kind === 'ricochet' && proj.bouncesLeft > 0) {
        proj.bouncesLeft -= 1;
        if (proj.x < minX || proj.x > maxX) {
          proj.vx = -proj.vx;
          proj.x = clamp(proj.x, minX, maxX);
        }
        if (proj.y < minY || proj.y > maxY) {
          proj.vy = -proj.vy;
          proj.y = clamp(proj.y, minY, maxY);
        }
        proj.hitEnemyIds = [];
        proj.damage *= 1.15;
        state.events.push({
          type: 'laser_bounce',
          x1: prevX,
          y1: prevY,
          x2: proj.x,
          y2: proj.y,
          color: proj.color,
        });
      } else {
        state.projectiles.splice(i, 1);
        continue;
      }
    }

    if (proj.owner === 'enemy') {
      if (circlesOverlap(proj.x, proj.y, proj.radius, p.x, p.y, p.radius)) {
        damagePlayer(state, proj.damage);
        state.projectiles.splice(i, 1);
      }
      continue;
    }

    // Player projectile vs enemies.
    let consumed = false;
    for (let j = 0; j < state.enemies.length; j++) {
      const enemy = state.enemies[j];
      if (enemy.hp <= 0) continue;
      if (proj.kind === 'ricochet' && proj.hitEnemyIds.includes(enemy.id)) continue;

      if (circlesOverlap(proj.x, proj.y, proj.radius, enemy.x, enemy.y, enemy.radius)) {
        damageEnemy(
          state,
          enemy,
          proj.damage,
          proj.color,
          proj.kind === 'ricochet',
          proj.vx,
          proj.vy,
          proj.kind === 'pulse' ? 45 : 70,
        );

        if (proj.kind === 'ricochet') {
          proj.hitEnemyIds.push(enemy.id);
          if (proj.bouncesLeft > 0) {
            proj.bouncesLeft -= 1;
            proj.damage *= 1.15;
            const nextTarget = findNearestEnemy(state, enemy.x, enemy.y, 420, proj.hitEnemyIds);
            if (nextTarget) {
              const speed = Math.hypot(proj.vx, proj.vy);
              const dir = normalize(nextTarget.x - enemy.x, nextTarget.y - enemy.y);
              proj.vx = dir.x * speed;
              proj.vy = dir.y * speed;
              state.events.push({
                type: 'laser_bounce',
                x1: enemy.x,
                y1: enemy.y,
                x2: nextTarget.x,
                y2: nextTarget.y,
                color: proj.color,
              });
            } else {
              // No nearby enemy to jump to; keep going in current direction.
              state.events.push({
                type: 'laser_bounce',
                x1: prevX,
                y1: prevY,
                x2: enemy.x,
                y2: enemy.y,
                color: proj.color,
              });
            }
          } else {
            consumed = true;
          }
        } else {
          consumed = true;
        }
        break;
      }
    }

    if (consumed) {
      state.projectiles.splice(i, 1);
    }
  }
}

function fireEnemyOrb(
  state: GameState,
  x: number,
  y: number,
  angle: number,
  speed: number,
  damage: number,
  color: string,
  radius = 7,
): void {
  state.projectiles.push({
    id: allocateId(state),
    owner: 'enemy',
    kind: 'enemy_orb',
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius,
    damage,
    ttl: 4.5,
    bouncesLeft: 0,
    hitEnemyIds: [],
    color,
  });
}

function updateBoss(state: GameState, boss: EnemyState, dt: number, slowFactor: number): void {
  const p = state.player;
  const dx = p.x - boss.x;
  const dy = p.y - boss.y;
  const dir = normalize(dx, dy);

  // Active 4-way rotating laser cross (Phase 2+).
  if (boss.laserTelegraphTimer > 0) {
    boss.laserTelegraphTimer -= dt;
    if (boss.laserTelegraphTimer <= 0) {
      boss.laserActiveTimer = 1.4;
      state.events.push({
        type: 'explosion',
        x: boss.x,
        y: boss.y,
        radius: 90,
        color: '#ff2a6d',
        heavy: false,
      });
    }
  } else if (boss.laserActiveTimer > 0) {
    boss.laserActiveTimer -= dt;
    boss.laserAngle += (boss.bossPhase === 3 ? 0.68 : 0.52) * slowFactor * dt;
    for (let arm = 0; arm < 4; arm++) {
      const a = boss.laserAngle + (arm * Math.PI) / 2;
      const ex = boss.x + Math.cos(a) * BOSS_LASER_LENGTH;
      const ey = boss.y + Math.sin(a) * BOSS_LASER_LENGTH;
      const d2 = pointToSegmentDistSq(p.x, p.y, boss.x, boss.y, ex, ey);
      const hitDist = p.radius + BOSS_LASER_HALF_WIDTH;
      if (d2 <= hitDist * hitDist) {
        damagePlayer(state, 20);
        break;
      }
    }
  }

  // Movement state machine (includes Phase 2/3 telegraphed lunge).
  if (boss.aiState === 'telegraph') {
    boss.aiTimer -= dt;
    boss.vx *= 0.85;
    boss.vy *= 0.85;
    if (boss.aiTimer <= 0) {
      boss.aiState = 'charge';
      boss.aiTimer = 0.52;
    }
  } else if (boss.aiState === 'charge') {
    boss.aiTimer -= dt;
    boss.vx = Math.cos(boss.telegraphAngle) * 430 * slowFactor;
    boss.vy = Math.sin(boss.telegraphAngle) * 430 * slowFactor;
    if (boss.aiTimer <= 0) {
      boss.aiState = 'recover';
      boss.aiTimer = 0.55;
    }
  } else if (boss.aiState === 'recover') {
    boss.aiTimer -= dt;
    boss.vx *= 0.88;
    boss.vy *= 0.88;
    if (boss.aiTimer <= 0) {
      boss.aiState = 'pursue';
    }
  } else {
    const targetVx = dir.x * boss.speed * slowFactor;
    const targetVy = dir.y * boss.speed * slowFactor;
    boss.vx += (targetVx - boss.vx) * Math.min(1, dt * 4);
    boss.vy += (targetVy - boss.vy) * Math.min(1, dt * 4);
  }

  // Attack cadence per phase.
  boss.attackCooldown -= dt;
  if (boss.attackCooldown <= 0 && boss.aiState === 'pursue') {
    if (boss.bossPhase === 1) {
      const count = 8;
      for (let i = 0; i < count; i++) {
        fireEnemyOrb(
          state,
          boss.x,
          boss.y,
          boss.laserAngle + (i / count) * Math.PI * 2,
          245,
          14,
          '#ff2a6d',
          8,
        );
      }
      boss.laserAngle += 0.35;
      // Telegraphed ground slam near player.
      state.hazards.push({
        id: allocateId(state),
        owner: 'enemy',
        kind: 'boss_slam',
        x: clamp(p.x + p.vx * 0.35, ARENA_PADDING + 90, ARENA_WIDTH - ARENA_PADDING - 90),
        y: clamp(p.y + p.vy * 0.35, ARENA_PADDING + 90, ARENA_HEIGHT - ARENA_PADDING - 90),
        radius: 92,
        fuseTimer: 1.1,
        maxFuse: 1.1,
        damage: 24,
      });
      boss.attackCooldown = 1.85;
    } else if (boss.bossPhase === 2) {
      boss.telegraphAngle = Math.atan2(dy, dx);
      boss.aiState = 'telegraph';
      boss.aiTimer = 0.65;
      state.events.push({
        type: 'enemy_telegraph',
        x: boss.x,
        y: boss.y,
        kind: boss.kind,
        angle: boss.telegraphAngle,
      });
      boss.attackCooldown = 2.6;
    } else {
      const count = 12;
      for (let i = 0; i < count; i++) {
        fireEnemyOrb(
          state,
          boss.x,
          boss.y,
          boss.laserAngle + (i / count) * Math.PI * 2,
          280,
          16,
          '#ff4df0',
          8,
        );
      }
      boss.laserAngle += 0.27;
      for (let s = 0; s < 2; s++) {
        const ox = randomRange(state, -110, 110);
        const oy = randomRange(state, -110, 110);
        state.hazards.push({
          id: allocateId(state),
          owner: 'enemy',
          kind: 'boss_slam',
          x: clamp(p.x + ox, ARENA_PADDING + 90, ARENA_WIDTH - ARENA_PADDING - 90),
          y: clamp(p.y + oy, ARENA_PADDING + 90, ARENA_HEIGHT - ARENA_PADDING - 90),
          radius: 86,
          fuseTimer: 0.95,
          maxFuse: 0.95,
          damage: 24,
        });
      }
      boss.attackCooldown = 1.45;
    }
  }

  // Laser cross cooldown (Phase 2 & 3).
  if (boss.bossPhase >= 2 && boss.laserTelegraphTimer <= 0 && boss.laserActiveTimer <= 0) {
    boss.laserCooldownTimer -= dt;
    if (boss.laserCooldownTimer <= 0) {
      boss.laserTelegraphTimer = 0.85;
      boss.laserCooldownTimer = boss.bossPhase === 3 ? 4.4 : 5.4;
      boss.laserAngle = Math.atan2(dy, dx) + Math.PI / 4;
      state.events.push({
        type: 'enemy_telegraph',
        x: boss.x,
        y: boss.y,
        kind: boss.kind,
        angle: boss.laserAngle,
      });
    }
  }

  // Drone summons (Phase 3).
  if (boss.bossPhase === 3) {
    boss.summonCooldown -= dt;
    if (boss.summonCooldown <= 0) {
      boss.summonCooldown = 6.2;
      for (let i = 0; i < 2; i++) {
        const a = nextRandom(state) * Math.PI * 2;
        const x = clamp(boss.x + Math.cos(a) * 85, ARENA_PADDING + 30, ARENA_WIDTH - ARENA_PADDING - 30);
        const y = clamp(boss.y + Math.sin(a) * 85, ARENA_PADDING + 30, ARENA_HEIGHT - ARENA_PADDING - 30);
        state.enemies.push(createEnemy(state, 'mini_drifter', x, y));
      }
    }
  }
}

function updateEnemies(state: GameState, dt: number): void {
  const p = state.player;
  const minX = ARENA_PADDING;
  const maxX = ARENA_WIDTH - ARENA_PADDING;
  const minY = ARENA_PADDING;
  const maxY = ARENA_HEIGHT - ARENA_PADDING;

  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (e.hp <= 0) continue;

    if (e.chillTimer > 0) e.chillTimer = Math.max(0, e.chillTimer - dt);
    if (e.hitFlashTimer > 0) e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);
    if (e.bladeHitCooldown > 0) e.bladeHitCooldown = Math.max(0, e.bladeHitCooldown - dt);

    const slowFactor = e.chillTimer > 0 ? FROST_SLOW_MULTIPLIER : 1;
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const distToPlayer = Math.hypot(dx, dy);
    const dir = normalize(dx, dy);

    if (e.kind === 'overlord_boss') {
      updateBoss(state, e, dt, slowFactor);
    } else if (e.kind === 'charger') {
      if (e.aiState === 'pursue') {
        e.vx += (dir.x * e.speed * slowFactor - e.vx) * Math.min(1, dt * 6);
        e.vy += (dir.y * e.speed * slowFactor - e.vy) * Math.min(1, dt * 6);
        e.attackCooldown -= dt;
        if (e.attackCooldown <= 0 && distToPlayer < 460) {
          e.aiState = 'telegraph';
          e.aiTimer = 0.65;
          e.telegraphAngle = Math.atan2(dy, dx);
          state.events.push({
            type: 'enemy_telegraph',
            x: e.x,
            y: e.y,
            kind: e.kind,
            angle: e.telegraphAngle,
          });
        }
      } else if (e.aiState === 'telegraph') {
        e.vx *= 0.82;
        e.vy *= 0.82;
        e.aiTimer -= dt;
        if (e.aiTimer <= 0) {
          e.aiState = 'charge';
          e.aiTimer = 0.42;
        }
      } else if (e.aiState === 'charge') {
        e.vx = Math.cos(e.telegraphAngle) * 520 * slowFactor;
        e.vy = Math.sin(e.telegraphAngle) * 520 * slowFactor;
        e.aiTimer -= dt;
        if (e.aiTimer <= 0) {
          e.aiState = 'recover';
          e.aiTimer = 0.5;
          e.attackCooldown = 2.1;
        }
      } else {
        e.vx *= 0.86;
        e.vy *= 0.86;
        e.aiTimer -= dt;
        if (e.aiTimer <= 0) {
          e.aiState = 'pursue';
        }
      }
    } else if (e.kind === 'orbiter_shooter') {
      const tangentX = -dir.y * e.orbitDir;
      const tangentY = dir.x * e.orbitDir;
      let radial = 0;
      if (distToPlayer > 360) radial = 0.9;
      else if (distToPlayer < 260) radial = -0.8;
      const moveVec = normalize(dir.x * radial + tangentX * 0.85, dir.y * radial + tangentY * 0.85);
      e.vx += (moveVec.x * e.speed * slowFactor - e.vx) * Math.min(1, dt * 5);
      e.vy += (moveVec.y * e.speed * slowFactor - e.vy) * Math.min(1, dt * 5);

      if (e.aiState === 'telegraph') {
        e.aiTimer -= dt;
        e.telegraphAngle = Math.atan2(dy, dx);
        if (e.aiTimer <= 0) {
          fireEnemyOrb(state, e.x, e.y, e.telegraphAngle, 250, 12, '#ff8a00', 6);
          e.aiState = 'pursue';
          e.attackCooldown = 2.4;
        }
      } else {
        e.attackCooldown -= dt;
        if (e.attackCooldown <= 0 && distToPlayer < 560) {
          e.aiState = 'telegraph';
          e.aiTimer = 0.45;
          e.telegraphAngle = Math.atan2(dy, dx);
          state.events.push({
            type: 'enemy_telegraph',
            x: e.x,
            y: e.y,
            kind: e.kind,
            angle: e.telegraphAngle,
          });
        }
      }
    } else if (e.kind === 'warden_miniboss') {
      e.vx += (dir.x * e.speed * slowFactor - e.vx) * Math.min(1, dt * 5);
      e.vy += (dir.y * e.speed * slowFactor - e.vy) * Math.min(1, dt * 5);
      e.attackCooldown -= dt;
      if (e.attackCooldown <= 0) {
        const base = Math.atan2(dy, dx);
        for (let k = 0; k < 6; k++) {
          fireEnemyOrb(state, e.x, e.y, base + (k / 6) * Math.PI * 2, 235, 14, '#ffb800', 7);
        }
        e.attackCooldown = 2.3;
      }
    } else {
      e.vx += (dir.x * e.speed * slowFactor - e.vx) * Math.min(1, dt * 6);
      e.vy += (dir.y * e.speed * slowFactor - e.vy) * Math.min(1, dt * 6);
    }

    e.x = clamp(e.x + e.vx * dt, minX + e.radius, maxX - e.radius);
    e.y = clamp(e.y + e.vy * dt, minY + e.radius, maxY - e.radius);
  }

  // Soft pairwise enemy separation so swarms fan out nicely.
  const count = state.enemies.length;
  for (let i = 0; i < count; i++) {
    const a = state.enemies[i];
    if (a.hp <= 0) continue;
    for (let j = i + 1; j < count; j++) {
      const b = state.enemies[j];
      if (b.hp <= 0) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minDist = a.radius + b.radius + 2;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0.001 && d2 < minDist * minDist) {
        const d = Math.sqrt(d2);
        const push = (minDist - d) * 0.35;
        const nx = dx / d;
        const ny = dy / d;
        const aMove = a.kind === 'overlord_boss' ? 0.1 : 0.5;
        const bMove = b.kind === 'overlord_boss' ? 0.1 : 0.5;
        a.x = clamp(a.x - nx * push * aMove, minX + a.radius, maxX - a.radius);
        a.y = clamp(a.y - ny * push * aMove, minY + a.radius, maxY - a.radius);
        b.x = clamp(b.x + nx * push * bMove, minX + b.radius, maxX - b.radius);
        b.y = clamp(b.y + ny * push * bMove, minY + b.radius, maxY - b.radius);
      }
    }
  }

  // Process enemy deaths (including Splitter split and Boss Victory).
  const newlySpawned: EnemyState[] = [];
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const e = state.enemies[i];
    if (e.hp > 0) continue;
    state.enemies.splice(i, 1);

    state.kills += 1;
    state.combo += 1;
    state.comboTimer = COMBO_DURATION;
    const comboMult = 1 + Math.min(2.0, (state.combo - 1) * 0.05);
    const gainedScore = Math.round(e.scoreValue * comboMult);
    state.score += gainedScore;

    state.events.push({
      type: 'enemy_killed',
      x: e.x,
      y: e.y,
      kind: e.kind,
      score: gainedScore,
      radius: e.radius,
    });

    if (e.kind === 'splitter') {
      for (let s = 0; s < 2; s++) {
        const offsetAngle = s * Math.PI + randomRange(state, -0.4, 0.4);
        newlySpawned.push(
          createEnemy(
            state,
            'mini_drifter',
            clamp(e.x + Math.cos(offsetAngle) * 18, minX + 20, maxX - 20),
            clamp(e.y + Math.sin(offsetAngle) * 18, minY + 20, maxY - 20),
          ),
        );
      }
    }

    if (e.kind === 'warden_miniboss') {
      for (let k = 0; k < 6; k++) {
        spawnPickup(state, 'xp', e.x, e.y, Math.round(e.xpValue / 6));
      }
      spawnPickup(state, 'heal', e.x + 16, e.y, 28);
      spawnPickup(state, 'heal', e.x - 16, e.y, 28);
      state.events.push({
        type: 'explosion',
        x: e.x,
        y: e.y,
        radius: 145,
        color: '#ffb800',
        heavy: true,
      });
    } else if (e.kind === 'overlord_boss') {
      state.score += BOSS_VICTORY_BONUS;
      state.events.push({
        type: 'explosion',
        x: e.x,
        y: e.y,
        radius: 260,
        color: '#ff2a6d',
        heavy: true,
      });
      state.phase = 'victory';
      state.events.push({ type: 'game_over', victory: true, score: state.score });
    } else {
      spawnPickup(state, 'xp', e.x, e.y, e.xpValue);
      if (nextRandom(state) < 0.06) {
        spawnPickup(state, 'heal', e.x, e.y, 18);
      }
    }
  }

  for (let i = 0; i < newlySpawned.length; i++) {
    state.enemies.push(newlySpawned[i]);
  }

  // Contact damage against player.
  if (state.phase === 'playing') {
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (circlesOverlap(p.x, p.y, p.radius, e.x, e.y, e.radius)) {
        damagePlayer(state, e.contactDamage);
        if (state.phase !== 'playing') break;
      }
    }
  }
}

function updatePickups(state: GameState, dt: number): void {
  const p = state.player;
  const magnetSq = p.pickupRadius * p.pickupRadius;
  const collectRadius = p.radius + 14;

  for (let i = state.pickups.length - 1; i >= 0; i--) {
    const item = state.pickups[i];
    item.vx *= Math.pow(0.08, dt);
    item.vy *= Math.pow(0.08, dt);

    const d2 = distSq(item.x, item.y, p.x, p.y);
    if (d2 <= magnetSq) {
      item.magnetized = true;
    }

    if (item.magnetized) {
      const dir = normalize(p.x - item.x, p.y - item.y);
      const pullSpeed = Math.min(720, 460 + (p.pickupRadius * 0.7));
      item.x += dir.x * pullSpeed * dt;
      item.y += dir.y * pullSpeed * dt;
    } else {
      item.x = clamp(item.x + item.vx * dt, ARENA_PADDING + 12, ARENA_WIDTH - ARENA_PADDING - 12);
      item.y = clamp(item.y + item.vy * dt, ARENA_PADDING + 12, ARENA_HEIGHT - ARENA_PADDING - 12);
    }

    if (circlesOverlap(item.x, item.y, 10, p.x, p.y, collectRadius)) {
      state.pickups.splice(i, 1);
      if (item.kind === 'xp') {
        const gained = Math.round(item.value * p.xpMultiplier);
        p.xp += gained;
        state.score += gained * 2;
        state.events.push({ type: 'pickup_collected', x: item.x, y: item.y, kind: 'xp', value: gained });
      } else {
        const healed = Math.min(p.maxHp - p.hp, item.value);
        p.hp = Math.min(p.maxHp, p.hp + item.value);
        state.events.push({ type: 'pickup_collected', x: item.x, y: item.y, kind: 'heal', value: item.value });
        if (healed > 0) {
          state.events.push({ type: 'player_heal', x: p.x, y: p.y, amount: Math.round(healed) });
        }
      }
    }
  }
}

export function stepSimulation(state: GameState, input: InputFrame, dt: number): void {
  if (input.pausePressed && (state.phase === 'playing' || state.phase === 'paused')) {
    togglePause(state);
    return;
  }

  if (state.phase === 'level_up') {
    if (input.upgradeChoice !== null) {
      chooseUpgrade(state, input.upgradeChoice);
    }
    return;
  }

  if (state.phase !== 'playing') {
    return;
  }

  state.elapsedTime += dt;

  if (state.comboTimer > 0) {
    state.comboTimer = Math.max(0, state.comboTimer - dt);
    if (state.comboTimer === 0) {
      state.combo = 0;
    }
  }

  updatePlayer(state, input, dt);
  firePrimaryWeapon(state, dt, input.manualAim);
  updateChainLightning(state, dt);
  updateOrbitingBlades(state, dt);
  updateFrostNova(state, dt);
  updateRicochetLaser(state, dt);
  updateSpawner(state, dt);
  updateProjectiles(state, dt);
  updateHazards(state, dt);
  updateEnemies(state, dt);
  if (state.phase === 'playing') {
    updatePickups(state, dt);
    checkPendingLevelUp(state);
  }
}
