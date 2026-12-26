import { PLAYER_BASE_PICKUP_RADIUS, PLAYER_BASE_SPEED, PLAYER_DASH_COOLDOWN } from './constants';
import { shuffleDeterministic } from './rng';
import type { GameState, UpgradeChoice, UpgradeDefinition, UpgradeId } from './types';

export const UPGRADE_IDS: readonly UpgradeId[] = [
  'chain_lightning',
  'orbiting_blades',
  'frost_nova',
  'dash_bomb',
  'ricochet_laser',
  'pulse_overclock',
  'magnet_reactor',
  'nano_aegis',
];

export const UPGRADE_DEFINITIONS: Record<UpgradeId, UpgradeDefinition> = {
  chain_lightning: {
    id: 'chain_lightning',
    name: 'Arc Conduit',
    tagline: 'CHAIN LIGHTNING',
    color: '#38f9ff',
    maxLevel: 5,
    isSignatureWeapon: true,
    describeNext: (lvl) =>
      `Zaps ${2 + lvl} targets every ${(Math.max(0.95, 2.2 - lvl * 0.24)).toFixed(2)}s for ${22 + lvl * 12} dmg (+25% vs chilled).`,
  },
  orbiting_blades: {
    id: 'orbiting_blades',
    name: 'Aegis Glaives',
    tagline: 'ORBITING BLADES',
    color: '#00ff9d',
    maxLevel: 5,
    isSignatureWeapon: true,
    describeNext: (lvl) =>
      `${1 + lvl} plasma blades orbit you, slicing for ${18 + lvl * 9} dmg with knockback.`,
  },
  frost_nova: {
    id: 'frost_nova',
    name: 'Cryo Pulse',
    tagline: 'FROST NOVA',
    color: '#7dd3fc',
    maxLevel: 5,
    isSignatureWeapon: true,
    describeNext: (lvl) =>
      `Freezing ring (${135 + lvl * 28}px) every ${Math.max(2.6, 5.2 - lvl * 0.45).toFixed(1)}s: ${16 + lvl * 10} dmg & 48% slow.`,
  },
  dash_bomb: {
    id: 'dash_bomb',
    name: 'Singularity Wake',
    tagline: 'DASH BOMB',
    color: '#ffb800',
    maxLevel: 5,
    isSignatureWeapon: true,
    describeNext: (lvl) =>
      lvl >= 3
        ? `Dash drops origin & arrival mines (${55 + lvl * 25} dmg) and cuts cooldown by ${lvl * 12}%.`
        : `Dash drops an explosive plasma mine (${55 + lvl * 25} dmg) and cuts cooldown by ${lvl * 12}%.`,
  },
  ricochet_laser: {
    id: 'ricochet_laser',
    name: 'Prism Beam',
    tagline: 'RICOCHET LASER',
    color: '#ff4df0',
    maxLevel: 5,
    isSignatureWeapon: true,
    describeNext: (lvl) =>
      `Fires high-speed beam bouncing ${1 + lvl}x (${28 + lvl * 14} dmg, +15% per bounce).`,
  },
  pulse_overclock: {
    id: 'pulse_overclock',
    name: 'Pulse Overclock',
    tagline: 'PRIMARY MOD',
    color: '#00f0ff',
    maxLevel: 5,
    isSignatureWeapon: false,
    describeNext: (lvl) => {
      const bolts = lvl >= 4 ? 3 : lvl >= 2 ? 2 : 1;
      return `+${lvl * 20}% fire rate, +${lvl * 18}% bolt damage, ${bolts}x burst stream.`;
    },
  },
  magnet_reactor: {
    id: 'magnet_reactor',
    name: 'Flux Magnet',
    tagline: 'MOBILITY & XP',
    color: '#a3ff12',
    maxLevel: 5,
    isSignatureWeapon: false,
    describeNext: (lvl) =>
      `+${lvl * 45}% shard magnet, +${lvl * 15}% XP gain, +${lvl * 8}% move speed.`,
  },
  nano_aegis: {
    id: 'nano_aegis',
    name: 'Nano-Aegis Hull',
    tagline: 'SURVIVABILITY',
    color: '#ff6b81',
    maxLevel: 5,
    isSignatureWeapon: false,
    describeNext: (lvl) =>
      `+25 max HP, instant +30 heal, and ${(lvl * 1.2).toFixed(1)} HP/s passive regen.`,
  },
};

export function createEmptyUpgrades(): Record<UpgradeId, number> {
  return {
    chain_lightning: 0,
    orbiting_blades: 0,
    frost_nova: 0,
    dash_bomb: 0,
    ricochet_laser: 0,
    pulse_overclock: 0,
    magnet_reactor: 0,
    nano_aegis: 0,
  };
}

export function getXpToNextLevel(level: number): number {
  return Math.round(40 + (level - 1) * 28 + Math.pow(level - 1, 1.4) * 10);
}

export function toChoice(id: UpgradeId, currentLevel: number): UpgradeChoice {
  const def = UPGRADE_DEFINITIONS[id];
  const nextLevel = Math.min(def.maxLevel, currentLevel + 1);
  return {
    id,
    name: def.name,
    currentLevel,
    nextLevel,
    maxLevel: def.maxLevel,
    tagline: def.tagline,
    description: def.describeNext(nextLevel),
    color: def.color,
  };
}

export function rollUpgradeChoices(state: GameState): UpgradeChoice[] {
  const available = UPGRADE_IDS.filter(
    (id) => state.player.upgrades[id] < UPGRADE_DEFINITIONS[id].maxLevel,
  );
  if (available.length === 0) {
    return [];
  }

  // On the first upgrade (Level 1 -> 2), guarantee at least 2 signature active weapons.
  const isFirstUpgrade = state.player.level === 2;
  let chosenIds: UpgradeId[];

  if (isFirstUpgrade && available.length >= 3) {
    const sigs = shuffleDeterministic(
      state,
      available.filter((id) => UPGRADE_DEFINITIONS[id].isSignatureWeapon),
    );
    const others = shuffleDeterministic(
      state,
      available.filter((id) => !UPGRADE_DEFINITIONS[id].isSignatureWeapon),
    );
    const pickA = sigs.slice(0, 2);
    const remainingPool = shuffleDeterministic(state, [...sigs.slice(2), ...others]);
    chosenIds = shuffleDeterministic(state, [...pickA, ...remainingPool.slice(0, 3 - pickA.length)]);
  } else {
    chosenIds = shuffleDeterministic(state, available).slice(0, 3);
  }

  return chosenIds.map((id) => toChoice(id, state.player.upgrades[id]));
}

export function applyUpgrade(state: GameState, id: UpgradeId): boolean {
  const def = UPGRADE_DEFINITIONS[id];
  const p = state.player;
  const current = p.upgrades[id];
  if (current >= def.maxLevel) {
    return false;
  }

  const next = current + 1;
  p.upgrades[id] = next;

  switch (id) {
    case 'chain_lightning':
      p.chainCooldownTimer = Math.min(p.chainCooldownTimer, 0.2);
      break;
    case 'frost_nova':
      p.frostCooldownTimer = Math.min(p.frostCooldownTimer, 0.25);
      break;
    case 'ricochet_laser':
      p.laserCooldownTimer = Math.min(p.laserCooldownTimer, 0.15);
      break;
    case 'dash_bomb':
      p.dashCooldown = Math.max(1.2, PLAYER_DASH_COOLDOWN * (1 - next * 0.12));
      p.dashCooldownTimer = Math.min(p.dashCooldownTimer, p.dashCooldown);
      break;
    case 'magnet_reactor':
      p.pickupRadius = PLAYER_BASE_PICKUP_RADIUS * (1 + next * 0.45);
      p.xpMultiplier = 1 + next * 0.15;
      p.speed = PLAYER_BASE_SPEED * (1 + next * 0.08);
      break;
    case 'nano_aegis':
      p.maxHp += 25;
      p.hp = Math.min(p.maxHp, p.hp + 30);
      p.hpRegen = next * 1.2;
      state.events.push({ type: 'player_heal', x: p.x, y: p.y, amount: 30 });
      break;
    case 'orbiting_blades':
    case 'pulse_overclock':
      break;
  }

  return true;
}
