export type GamePhase =
  | 'title'
  | 'playing'
  | 'paused'
  | 'level_up'
  | 'gameover'
  | 'victory';

export type UpgradeId =
  | 'chain_lightning'
  | 'orbiting_blades'
  | 'frost_nova'
  | 'dash_bomb'
  | 'ricochet_laser'
  | 'pulse_overclock'
  | 'magnet_reactor'
  | 'nano_aegis';

export type EnemyKind =
  | 'drifter'
  | 'mini_drifter'
  | 'charger'
  | 'orbiter_shooter'
  | 'splitter'
  | 'warden_miniboss'
  | 'overlord_boss';

export type EnemyAiState = 'pursue' | 'telegraph' | 'charge' | 'recover';

export interface Vec2 {
  x: number;
  y: number;
}

export interface InputFrame {
  moveX: number;
  moveY: number;
  aimWorldX: number | null;
  aimWorldY: number | null;
  manualAim: boolean;
  dashPressed: boolean;
  pausePressed: boolean;
  restartPressed: boolean;
  upgradeChoice: number | null;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  hpRegen: number;
  speed: number;
  aimAngle: number;
  invulnTimer: number;
  dashTimer: number;
  dashDirX: number;
  dashDirY: number;
  dashCooldownTimer: number;
  dashCooldown: number;
  primaryCooldownTimer: number;
  chainCooldownTimer: number;
  frostCooldownTimer: number;
  laserCooldownTimer: number;
  bladeAngle: number;
  pickupRadius: number;
  xpMultiplier: number;
  level: number;
  xp: number;
  xpToNext: number;
  upgrades: Record<UpgradeId, number>;
}

export interface EnemyState {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  contactDamage: number;
  xpValue: number;
  scoreValue: number;
  aiState: EnemyAiState;
  aiTimer: number;
  attackCooldown: number;
  telegraphAngle: number;
  chillTimer: number;
  hitFlashTimer: number;
  bladeHitCooldown: number;
  bossPhase: 1 | 2 | 3;
  laserAngle: number;
  laserTelegraphTimer: number;
  laserActiveTimer: number;
  laserCooldownTimer: number;
  summonCooldown: number;
  orbitDir: 1 | -1;
}

export interface Projectile {
  id: number;
  owner: 'player' | 'enemy';
  kind: 'pulse' | 'ricochet' | 'enemy_orb';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  ttl: number;
  bouncesLeft: number;
  hitEnemyIds: number[];
  color: string;
}

export interface HazardZone {
  id: number;
  owner: 'player' | 'enemy';
  kind: 'dash_mine' | 'boss_slam';
  x: number;
  y: number;
  radius: number;
  fuseTimer: number;
  maxFuse: number;
  damage: number;
}

export interface PickupItem {
  id: number;
  kind: 'xp' | 'heal';
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  magnetized: boolean;
}

export interface UpgradeDefinition {
  id: UpgradeId;
  name: string;
  tagline: string;
  color: string;
  maxLevel: number;
  isSignatureWeapon: boolean;
  describeNext: (nextLevel: number) => string;
}

export interface UpgradeChoice {
  id: UpgradeId;
  name: string;
  currentLevel: number;
  nextLevel: number;
  maxLevel: number;
  tagline: string;
  description: string;
  color: string;
}

export type GameEvent =
  | { type: 'player_shoot'; x: number; y: number; angle: number }
  | { type: 'player_dash'; x: number; y: number; angle: number }
  | { type: 'player_hit'; x: number; y: number; amount: number }
  | { type: 'player_heal'; x: number; y: number; amount: number }
  | { type: 'enemy_hit'; x: number; y: number; amount: number; crit: boolean; color: string }
  | { type: 'enemy_killed'; x: number; y: number; kind: EnemyKind; score: number; radius: number }
  | { type: 'enemy_telegraph'; x: number; y: number; kind: EnemyKind; angle: number }
  | { type: 'chain_lightning'; points: Vec2[] }
  | { type: 'frost_nova'; x: number; y: number; radius: number }
  | { type: 'laser_bounce'; x1: number; y1: number; x2: number; y2: number; color: string }
  | { type: 'explosion'; x: number; y: number; radius: number; color: string; heavy: boolean }
  | { type: 'pickup_collected'; x: number; y: number; kind: 'xp' | 'heal'; value: number }
  | { type: 'level_up'; level: number }
  | { type: 'boss_spawn'; kind: 'warden_miniboss' | 'overlord_boss'; name: string }
  | { type: 'boss_phase'; phase: 1 | 2 | 3 }
  | { type: 'game_over'; victory: boolean; score: number };

export interface GameState {
  seed: number;
  rngState: number;
  phase: GamePhase;
  nextId: number;
  elapsedTime: number;
  score: number;
  combo: number;
  comboTimer: number;
  kills: number;
  waveTier: number;
  minibossSpawned: boolean;
  bossSpawned: boolean;
  spawnAccumulator: number;
  player: PlayerState;
  enemies: EnemyState[];
  projectiles: Projectile[];
  hazards: HazardZone[];
  pickups: PickupItem[];
  pendingChoices: UpgradeChoice[];
  events: GameEvent[];
}

export function createEmptyInput(): InputFrame {
  return {
    moveX: 0,
    moveY: 0,
    aimWorldX: null,
    aimWorldY: null,
    manualAim: false,
    dashPressed: false,
    pausePressed: false,
    restartPressed: false,
    upgradeChoice: null,
  };
}
