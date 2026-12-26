import {
  ARENA_HEIGHT,
  ARENA_PADDING,
  ARENA_WIDTH,
  BLADE_ORBIT_RADIUS,
  BOSS_LASER_HALF_WIDTH,
  BOSS_LASER_LENGTH,
} from '../game/constants';
import { clamp } from '../game/math';
import type { EnemyState, GameState, HazardZone, PickupItem, Projectile } from '../game/types';
import type { Camera } from './camera';
import type { EffectsSystem } from './effects';

interface AmbientNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  color: string;
}

export class GameRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  public viewWidth = 1280;
  public viewHeight = 800;
  private dpr = 1;
  private ambientNodes: AmbientNode[] = [];
  private animTime = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      throw new Error('Could not acquire 2D rendering context');
    }
    this.ctx = context;
    this.initAmbientNodes();
    this.resize();
  }

  private initAmbientNodes(): void {
    const colors = ['rgba(0, 240, 255, 0.44)', 'rgba(0, 255, 157, 0.34)', 'rgba(255, 42, 109, 0.38)'];
    let seed = 0x51a7c9;
    const rand = (): number => {
      let t = (seed + 0x6d2b79f5) | 0;
      seed = t;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    this.ambientNodes = [];
    for (let i = 0; i < 28; i++) {
      this.ambientNodes.push({
        x: rand() * ARENA_WIDTH,
        y: rand() * ARENA_HEIGHT,
        vx: (rand() - 0.5) * 44,
        vy: (rand() - 0.5) * 44,
        size: 10 + rand() * 18,
        rot: rand() * Math.PI * 2,
        vrot: (rand() - 0.5) * 1.4,
        color: colors[i % colors.length],
      });
    }
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect.width || window.innerWidth));
    const height = Math.max(240, Math.floor(rect.height || window.innerHeight));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.viewWidth = width;
    this.viewHeight = height;
    const targetW = Math.floor(width * this.dpr);
    const targetH = Math.floor(height * this.dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  public render(
    state: GameState,
    camera: Camera,
    effects: EffectsSystem,
    beatPulse: number,
    dt: number,
  ): void {
    this.animTime += dt;
    const ctx = this.ctx;
    const w = this.viewWidth;
    const h = this.viewHeight;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Base deep-space background.
    ctx.fillStyle = '#050811';
    ctx.fillRect(0, 0, w, h);

    // Compute subtle background radial glow centered on camera.
    const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bgGrad.addColorStop(0, `rgba(10, 29, 54, ${0.42 + beatPulse * 0.08})`);
    bgGrad.addColorStop(0.55, 'rgba(6, 12, 26, 0.25)');
    bgGrad.addColorStop(1, 'rgba(2, 4, 10, 0.92)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    const originX = w * 0.5 - camera.x + camera.shakeX;
    const originY = h * 0.5 - camera.y + camera.shakeY;

    ctx.save();
    ctx.translate(originX, originY);

    this.drawGrid(ctx, camera, w, h, beatPulse);
    this.drawArenaWalls(ctx, state.player.x, state.player.y, beatPulse);

    if (state.phase === 'title') {
      this.drawAmbientTitleShapes(ctx, dt);
    }

    // Hazards (ground mines & boss slam circles) below entities.
    for (let i = 0; i < state.hazards.length; i++) {
      this.drawHazard(ctx, state.hazards[i]);
    }

    // Boss laser telegraph rails (drawn behind enemies/player for clarity).
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (e.kind === 'overlord_boss' && e.laserTelegraphTimer > 0) {
        this.drawBossLaserTelegraph(ctx, e);
      }
    }

    // Pickups.
    for (let i = 0; i < state.pickups.length; i++) {
      this.drawPickup(ctx, state.pickups[i]);
    }

    // Shockwave rings.
    this.drawRings(ctx, effects);

    // Enemies.
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (this.isVisible(e.x, e.y, e.radius + 90, camera, w, h)) {
        this.drawEnemy(ctx, e);
      }
    }

    // Active Boss 4-way rotating laser cross.
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (e.kind === 'overlord_boss' && e.laserActiveTimer > 0) {
        this.drawBossLaserActive(ctx, e);
      }
    }

    // Player & orbiting blades (visible during gameplay/pause/level_up/gameover).
    if (state.phase !== 'title') {
      this.drawPlayer(ctx, state);
    }

    // Projectiles.
    for (let i = 0; i < state.projectiles.length; i++) {
      const p = state.projectiles[i];
      if (this.isVisible(p.x, p.y, p.radius + 20, camera, w, h)) {
        this.drawProjectile(ctx, p);
      }
    }

    // Lightning bolts & ricochet prism trails.
    this.drawBeams(ctx, effects);
    this.drawBolts(ctx, effects);

    // Particles.
    this.drawParticles(ctx, effects);

    // Floating damage & score numbers.
    this.drawFloatingTexts(ctx, effects);

    ctx.restore();

    // Screen-space vignette + crisp hit/level flash + boss arrival banner.
    this.drawScreenOverlays(ctx, w, h, state, effects);

    ctx.restore();
  }

  private isVisible(
    x: number,
    y: number,
    margin: number,
    camera: Camera,
    w: number,
    h: number,
  ): boolean {
    return (
      Math.abs(x - camera.x) <= w * 0.5 + margin &&
      Math.abs(y - camera.y) <= h * 0.5 + margin
    );
  }

  private drawGrid(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    w: number,
    h: number,
    beatPulse: number,
  ): void {
    const minor = 100;
    const major = 400;
    const left = Math.max(ARENA_PADDING, Math.floor((camera.x - w * 0.5) / minor) * minor);
    const right = Math.min(ARENA_WIDTH - ARENA_PADDING, Math.ceil((camera.x + w * 0.5) / minor) * minor);
    const top = Math.max(ARENA_PADDING, Math.floor((camera.y - h * 0.5) / minor) * minor);
    const bottom = Math.min(ARENA_HEIGHT - ARENA_PADDING, Math.ceil((camera.y + h * 0.5) / minor) * minor);

    // Minor grid lines.
    ctx.strokeStyle = `rgba(0, 210, 255, ${0.095 + beatPulse * 0.045})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = left; x <= right; x += minor) {
      if (x % major === 0) continue;
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    for (let y = top; y <= bottom; y += minor) {
      if (y % major === 0) continue;
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();

    // Major sector lines.
    const mLeft = Math.max(ARENA_PADDING, Math.floor((camera.x - w * 0.5) / major) * major);
    const mTop = Math.max(ARENA_PADDING, Math.floor((camera.y - h * 0.5) / major) * major);
    ctx.strokeStyle = `rgba(0, 240, 255, ${0.22 + beatPulse * 0.09})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = mLeft; x <= right; x += major) {
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    for (let y = mTop; y <= bottom; y += major) {
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();

    // Sector intersection nodes.
    ctx.fillStyle = `rgba(0, 240, 255, ${0.46 + beatPulse * 0.3})`;
    for (let x = mLeft; x <= right; x += major) {
      for (let y = mTop; y <= bottom; y += major) {
        ctx.fillRect(x - 3, y - 3, 6, 6);
      }
    }

    // Center nexus reticle inside arena floor.
    const cx = ARENA_WIDTH * 0.5;
    const cy = ARENA_HEIGHT * 0.5;
    ctx.strokeStyle = `rgba(0, 240, 255, ${0.14 + beatPulse * 0.1})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 120 + beatPulse * 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 48, 0, Math.PI * 2);
    ctx.stroke();
  }

  private drawArenaWalls(
    ctx: CanvasRenderingContext2D,
    playerX: number,
    playerY: number,
    beatPulse: number,
  ): void {
    const x0 = ARENA_PADDING;
    const y0 = ARENA_PADDING;
    const sizeW = ARENA_WIDTH - ARENA_PADDING * 2;
    const sizeH = ARENA_HEIGHT - ARENA_PADDING * 2;

    const minDistToWall = Math.min(
      playerX - x0,
      x0 + sizeW - playerX,
      playerY - y0,
      y0 + sizeH - playerY,
    );
    const proximity = clamp(1 - minDistToWall / 220, 0, 1);

    // Outer hazard wash.
    ctx.save();
    ctx.strokeStyle = proximity > 0.25 ? `rgba(255, 42, 109, ${0.38 + proximity * 0.45})` : `rgba(0, 240, 255, ${0.42 + beatPulse * 0.22})`;
    ctx.lineWidth = 4;
    ctx.strokeRect(x0, y0, sizeW, sizeH);

    // Subtle double rail.
    ctx.strokeStyle = `rgba(0, 240, 255, 0.16)`;
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 - 14, y0 - 14, sizeW + 28, sizeH + 28);

    // Corner beacons.
    const corners: Array<[number, number]> = [
      [x0, y0],
      [x0 + sizeW, y0],
      [x0 + sizeW, y0 + sizeH],
      [x0, y0 + sizeH],
    ];
    for (let i = 0; i < corners.length; i++) {
      const [bx, by] = corners[i];
      ctx.fillStyle = '#00f0ff';
      ctx.beginPath();
      ctx.arc(bx, by, 7 + beatPulse * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by, 18 + beatPulse * 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawAmbientTitleShapes(ctx: CanvasRenderingContext2D, dt: number): void {
    for (let i = 0; i < this.ambientNodes.length; i++) {
      const n = this.ambientNodes[i];
      n.x = (n.x + n.vx * dt + ARENA_WIDTH) % ARENA_WIDTH;
      n.y = (n.y + n.vy * dt + ARENA_HEIGHT) % ARENA_HEIGHT;
      n.rot += n.vrot * dt;

      ctx.save();
      ctx.translate(n.x, n.y);
      ctx.rotate(n.rot);
      ctx.strokeStyle = n.color;
      ctx.lineWidth = 1.6;
      const sides = i % 3 === 0 ? 3 : i % 3 === 1 ? 4 : 6;
      this.tracePolygon(ctx, n.size, sides);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawHazard(ctx: CanvasRenderingContext2D, h: HazardZone): void {
    const progress = clamp(1 - h.fuseTimer / h.maxFuse, 0, 1);
    const isPlayer = h.owner === 'player';
    const baseColor = isPlayer ? '255, 184, 0' : '255, 42, 109';

    ctx.save();
    ctx.translate(h.x, h.y);

    // Outer dashed ring.
    ctx.strokeStyle = `rgba(${baseColor}, ${0.45 + progress * 0.5})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Filling inner detonation indicator.
    ctx.fillStyle = `rgba(${baseColor}, ${0.08 + progress * 0.24})`;
    ctx.beginPath();
    ctx.arc(0, 0, h.radius * progress, 0, Math.PI * 2);
    ctx.fill();

    // Central core beacon.
    const pulse = 0.8 + Math.sin(this.animTime * 22) * 0.25;
    ctx.fillStyle = `rgba(${baseColor}, ${0.85})`;
    ctx.beginPath();
    ctx.arc(0, 0, (isPlayer ? 7 : 9) * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawPickup(ctx: CanvasRenderingContext2D, item: PickupItem): void {
    const bob = Math.sin(this.animTime * 6 + item.id) * 2;
    ctx.save();
    ctx.translate(item.x, item.y + bob);

    if (item.kind === 'xp') {
      ctx.rotate(this.animTime * 2.2 + item.id);
      const size = item.value >= 25 ? 7 : 5.5;
      ctx.fillStyle = 'rgba(0, 240, 255, 0.18)';
      ctx.beginPath();
      ctx.arc(0, 0, size * 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = item.value >= 25 ? '#7ef9ff' : '#00f0ff';
      ctx.beginPath();
      ctx.moveTo(0, -size * 1.25);
      ctx.lineTo(size * 0.9, 0);
      ctx.lineTo(0, size * 1.25);
      ctx.lineTo(-size * 0.9, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e0ffff';
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.35, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(0, 255, 157, 0.22)';
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#00ff9d';
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#051512';
      ctx.fillRect(-1.8, -5, 3.6, 10);
      ctx.fillRect(-5, -1.8, 10, 3.6);
    }

    ctx.restore();
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, state: GameState): void {
    const p = state.player;
    const isInvuln = p.invulnTimer > 0 && p.dashTimer <= 0;

    // Orbiting Aegis Glaives.
    const bladeLevel = p.upgrades.orbiting_blades;
    if (bladeLevel > 0) {
      const bladeCount = 1 + bladeLevel;
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 255, 157, 0.14)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, BLADE_ORBIT_RADIUS, 0, Math.PI * 2);
      ctx.stroke();

      for (let b = 0; b < bladeCount; b++) {
        const angle = p.bladeAngle + (b / bladeCount) * Math.PI * 2;
        const bx = p.x + Math.cos(angle) * BLADE_ORBIT_RADIUS;
        const by = p.y + Math.sin(angle) * BLADE_ORBIT_RADIUS;
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(angle + Math.PI * 0.5);
        ctx.fillStyle = 'rgba(0, 255, 157, 0.2)';
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#00ff9d';
        ctx.beginPath();
        ctx.moveTo(0, -16);
        ctx.lineTo(7, 0);
        ctx.lineTo(0, 16);
        ctx.lineTo(-7, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#eafff5';
        ctx.beginPath();
        ctx.moveTo(0, -9);
        ctx.lineTo(3, 0);
        ctx.lineTo(0, 9);
        ctx.lineTo(-3, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // Subtle soft cyan aura beneath player ship for focal clarity.
    ctx.save();
    ctx.fillStyle = 'rgba(0, 240, 255, 0.1)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius + 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Diegetic Dash cooldown ring directly beneath player.
    const dashReadyRatio = p.dashCooldown > 0 ? clamp(1 - p.dashCooldownTimer / p.dashCooldown, 0, 1) : 1;
    ctx.save();
    ctx.strokeStyle = dashReadyRatio >= 1 ? 'rgba(0, 240, 255, 0.5)' : 'rgba(148, 163, 184, 0.3)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius + 11, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * dashReadyRatio);
    ctx.stroke();
    ctx.restore();

    // Vanguard ship hull.
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.aimAngle);

    // Thruster flame when moving or dashing.
    const speed = Math.hypot(p.vx, p.vy);
    if (speed > 20 || p.dashTimer > 0) {
      const len = p.dashTimer > 0 ? 34 : 16 + Math.sin(this.animTime * 45) * 4;
      ctx.fillStyle = p.dashTimer > 0 ? '#a5f3fc' : '#00f0ff';
      ctx.beginPath();
      ctx.moveTo(-11, -6);
      ctx.lineTo(-11 - len, 0);
      ctx.lineTo(-11, 6);
      ctx.closePath();
      ctx.fill();
    }

    if (isInvuln && Math.floor(this.animTime * 22) % 2 === 0) {
      ctx.globalAlpha = 0.55;
    }

    // Outer neon silhouette.
    ctx.fillStyle = p.dashTimer > 0 ? '#ffffff' : '#081b2e';
    ctx.strokeStyle = p.dashTimer > 0 ? '#a5f3fc' : '#00f0ff';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(20, 0);
    ctx.lineTo(-12, -14);
    ctx.lineTo(-7, 0);
    ctx.lineTo(-12, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cockpit energy core.
    ctx.fillStyle = '#7ef9ff';
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-3, -5);
    ctx.lineTo(-1, 0);
    ctx.lineTo(-3, 5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    // Invulnerability hex shield shimmer.
    if (isInvuln) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(this.animTime * 3);
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.55)';
      ctx.lineWidth = 1.8;
      this.tracePolygon(ctx, p.radius + 7, 6);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawEnemy(ctx: CanvasRenderingContext2D, e: EnemyState): void {
    const isFlashing = e.hitFlashTimer > 0;
    const isChilled = e.chillTimer > 0;

    // Charger & Boss lunge telegraph sightline.
    if (e.aiState === 'telegraph' && (e.kind === 'charger' || e.kind === 'overlord_boss')) {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.telegraphAngle);
      ctx.strokeStyle = e.kind === 'overlord_boss' ? 'rgba(255, 42, 109, 0.85)' : 'rgba(255, 90, 54, 0.78)';
      ctx.lineWidth = e.kind === 'overlord_boss' ? 4 : 2;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(e.kind === 'overlord_boss' ? 380 : 280, 0);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(e.x, e.y);

    const primaryColor = isFlashing
      ? '#ffffff'
      : isChilled
        ? '#7dd3fc'
        : this.getEnemyColor(e.kind);

    if (e.kind === 'drifter') {
      ctx.rotate(this.animTime * 1.9 + e.id);
      ctx.fillStyle = '#0c1324';
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = 2.4;
      this.tracePolygon(ctx, e.radius, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = primaryColor;
      this.tracePolygon(ctx, e.radius * 0.4, 4);
      ctx.fill();
    } else if (e.kind === 'mini_drifter') {
      ctx.rotate(-this.animTime * 3.4 + e.id);
      ctx.fillStyle = '#140b24';
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = 2;
      this.tracePolygon(ctx, e.radius, 3);
      ctx.fill();
      ctx.stroke();
    } else if (e.kind === 'charger') {
      const aim = e.aiState === 'telegraph' || e.aiState === 'charge' ? e.telegraphAngle : Math.atan2(e.vy, e.vx);
      ctx.rotate(aim);
      ctx.fillStyle = '#1e0b0d';
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(e.radius + 5, 0);
      ctx.lineTo(-e.radius, -e.radius * 0.85);
      ctx.lineTo(-e.radius * 0.45, 0);
      ctx.lineTo(-e.radius, e.radius * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = e.aiState === 'telegraph' ? '#ffffff' : primaryColor;
      ctx.beginPath();
      ctx.arc(2, 0, 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (e.kind === 'orbiter_shooter') {
      ctx.rotate(this.animTime * 1.4 + e.id);
      ctx.fillStyle = '#1d1408';
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = 2.6;
      this.tracePolygon(ctx, e.radius, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = e.aiState === 'telegraph' ? '#ffffff' : '#ffcf5c';
      ctx.beginPath();
      ctx.arc(0, 0, e.aiState === 'telegraph' ? 8 : 5, 0, Math.PI * 2);
      ctx.fill();
    } else if (e.kind === 'splitter') {
      ctx.rotate(this.animTime * 0.9 + e.id);
      ctx.fillStyle = '#170c29';
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = 2.8;
      this.tracePolygon(ctx, e.radius, 8);
      ctx.fill();
      ctx.stroke();
      // Twin inner nuclei telegraphing its split behavior.
      ctx.fillStyle = primaryColor;
      ctx.beginPath();
      ctx.arc(-6, 0, 4.5, 0, Math.PI * 2);
      ctx.arc(6, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (e.kind === 'warden_miniboss') {
      ctx.rotate(this.animTime * 0.7);
      ctx.strokeStyle = 'rgba(255, 184, 0, 0.45)';
      ctx.lineWidth = 3;
      ctx.setLineDash([16, 10]);
      ctx.beginPath();
      ctx.arc(0, 0, e.radius + 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#1d1305';
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = 3.5;
      this.tracePolygon(ctx, e.radius, 6);
      ctx.fill();
      ctx.stroke();

      ctx.rotate(-this.animTime * 1.9);
      ctx.fillStyle = primaryColor;
      this.tracePolygon(ctx, e.radius * 0.45, 3);
      ctx.fill();
    } else {
      // NEXUS CORE // OMEGA final boss.
      const ringColor = e.bossPhase === 3 ? '#ff4df0' : e.bossPhase === 2 ? '#ffb800' : '#ff2a6d';
      ctx.save();
      ctx.rotate(this.animTime * (0.65 + e.bossPhase * 0.25));
      ctx.strokeStyle = isFlashing ? '#ffffff' : ringColor;
      ctx.lineWidth = 4;
      ctx.setLineDash([22, 12]);
      ctx.beginPath();
      ctx.arc(0, 0, e.radius + 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      ctx.save();
      ctx.rotate(-this.animTime * 1.1);
      ctx.fillStyle = '#1b0714';
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = 4.2;
      this.tracePolygon(ctx, e.radius, 8);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.rotate(this.animTime * 2.1);
      ctx.fillStyle = isFlashing ? '#ffffff' : ringColor;
      this.tracePolygon(ctx, e.radius * 0.5, 4);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#fff1f5';
      ctx.beginPath();
      ctx.arc(0, 0, 10 + Math.sin(this.animTime * 14) * 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Small HP bar above damaged regular enemies (bosses use top HUD bar).
    if (e.hp < e.maxHp && e.kind !== 'overlord_boss' && e.kind !== 'warden_miniboss') {
      const bw = Math.max(24, e.radius * 1.6);
      const ratio = clamp(e.hp / e.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(5, 8, 17, 0.78)';
      ctx.fillRect(-bw * 0.5, -e.radius - 11, bw, 4);
      ctx.fillStyle = isChilled ? '#7dd3fc' : primaryColor;
      ctx.fillRect(-bw * 0.5, -e.radius - 11, bw * ratio, 4);
    }

    ctx.restore();
  }

  private drawBossLaserTelegraph(ctx: CanvasRenderingContext2D, boss: EnemyState): void {
    ctx.save();
    ctx.translate(boss.x, boss.y);
    const flicker = 0.55 + Math.sin(this.animTime * 42) * 0.35;
    ctx.strokeStyle = `rgba(255, 77, 240, ${flicker})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 10]);
    for (let arm = 0; arm < 4; arm++) {
      const a = boss.laserAngle + (arm * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * BOSS_LASER_LENGTH, Math.sin(a) * BOSS_LASER_LENGTH);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawBossLaserActive(ctx: CanvasRenderingContext2D, boss: EnemyState): void {
    ctx.save();
    ctx.translate(boss.x, boss.y);
    ctx.lineCap = 'round';
    for (let arm = 0; arm < 4; arm++) {
      const a = boss.laserAngle + (arm * Math.PI) / 2;
      const ex = Math.cos(a) * BOSS_LASER_LENGTH;
      const ey = Math.sin(a) * BOSS_LASER_LENGTH;

      // Outer crimson glow beam.
      ctx.strokeStyle = 'rgba(255, 42, 109, 0.45)';
      ctx.lineWidth = BOSS_LASER_HALF_WIDTH * 2.4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      // Inner blinding white core beam.
      ctx.strokeStyle = '#fff0f6';
      ctx.lineWidth = BOSS_LASER_HALF_WIDTH * 0.85;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, proj: Projectile): void {
    const angle = Math.atan2(proj.vy, proj.vx);
    ctx.save();
    ctx.translate(proj.x, proj.y);

    if (proj.kind === 'pulse') {
      ctx.rotate(angle);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-10, -2.5, 18, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-4, -1.2, 10, 2.4);
    } else if (proj.kind === 'ricochet') {
      ctx.rotate(angle);
      ctx.fillStyle = proj.color;
      ctx.fillRect(-14, -3.5, 24, 7);
      ctx.fillStyle = '#fff0fe';
      ctx.fillRect(-8, -1.6, 16, 3.2);
    } else {
      ctx.fillStyle = proj.color;
      ctx.beginPath();
      ctx.arc(0, 0, proj.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff7ed';
      ctx.beginPath();
      ctx.arc(0, 0, proj.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawRings(ctx: CanvasRenderingContext2D, effects: EffectsSystem): void {
    for (let i = 0; i < effects.rings.length; i++) {
      const r = effects.rings[i];
      const progress = 1 - r.life / r.maxLife;
      const curRadius = r.radius + (r.maxRadius - r.radius) * progress;
      ctx.save();
      ctx.globalAlpha = Math.max(0, r.life / r.maxLife);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth * (0.4 + 0.6 * (1 - progress));
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(1, curRadius), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawBeams(ctx: CanvasRenderingContext2D, effects: EffectsSystem): void {
    for (let i = 0; i < effects.beams.length; i++) {
      const b = effects.beams[i];
      const alpha = Math.max(0, b.life / b.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 6 * alpha;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2 * alpha;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawBolts(ctx: CanvasRenderingContext2D, effects: EffectsSystem): void {
    for (let i = 0; i < effects.bolts.length; i++) {
      const bolt = effects.bolts[i];
      const alpha = Math.max(0, bolt.life / bolt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineJoin = 'round';

      const path = new Path2D();
      for (let p = 0; p < bolt.points.length - 1; p++) {
        const a = bolt.points[p];
        const b = bolt.points[p + 1];
        const segs = 4;
        path.moveTo(a.x, a.y);
        for (let s = 1; s < segs; s++) {
          const t = s / segs;
          const jitter = Math.sin(this.animTime * 90 + p * 7 + s * 13) * 14;
          const nx = -(b.y - a.y);
          const ny = b.x - a.x;
          const len = Math.hypot(nx, ny) || 1;
          path.lineTo(a.x + (b.x - a.x) * t + (nx / len) * jitter, a.y + (b.y - a.y) * t + (ny / len) * jitter);
        }
        path.lineTo(b.x, b.y);
      }

      ctx.strokeStyle = bolt.color;
      ctx.lineWidth = 5 * alpha;
      ctx.stroke(path);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * alpha;
      ctx.stroke(path);
      ctx.restore();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, effects: EffectsSystem): void {
    for (let i = 0; i < effects.particles.length; i++) {
      const pt = effects.particles[i];
      ctx.globalAlpha = pt.alpha;
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size * 0.5, pt.y - pt.size * 0.5, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, effects: EffectsSystem): void {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < effects.texts.length; i++) {
      const t = effects.texts[i];
      const alpha = Math.max(0, t.life / t.maxLife);
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(13 * t.scale)}px "JetBrains Mono", "SF Mono", ui-monospace, monospace`;
      ctx.fillStyle = 'rgba(5, 8, 17, 0.85)';
      ctx.fillText(t.text, t.x + 1, t.y + 1);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  private drawScreenOverlays(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    _state: GameState,
    effects: EffectsSystem,
  ): void {
    if (effects.screenFlash > 0) {
      ctx.save();
      ctx.globalAlpha = effects.screenFlash * 0.28;
      ctx.fillStyle = effects.screenFlashColor;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    if (effects.bossBanner) {
      const banner = effects.bossBanner;
      const alpha = clamp(Math.min(banner.life * 2.5, (banner.maxLife - banner.life) * 4), 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      const y = h * 0.24;
      ctx.fillStyle = 'rgba(5, 8, 17, 0.78)';
      ctx.fillRect(0, y - 34, w, 68);
      ctx.strokeStyle = banner.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y - 34);
      ctx.lineTo(w, y - 34);
      ctx.moveTo(0, y + 34);
      ctx.lineTo(w, y + 34);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = banner.color;
      ctx.font = '800 11px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
      ctx.fillText(banner.subtitle, w * 0.5, y - 14);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '900 22px "Inter", system-ui, sans-serif';
      ctx.fillText(banner.text, w * 0.5, y + 10);
      ctx.restore();
    }
  }

  private getEnemyColor(kind: EnemyState['kind']): string {
    switch (kind) {
      case 'drifter':
        return '#ff2a6d';
      case 'mini_drifter':
        return '#d946ef';
      case 'charger':
        return '#ff5a36';
      case 'orbiter_shooter':
        return '#ff9d00';
      case 'splitter':
        return '#b84dff';
      case 'warden_miniboss':
        return '#ffb800';
      case 'overlord_boss':
        return '#ff2a6d';
    }
  }

  private tracePolygon(ctx: CanvasRenderingContext2D, radius: number, sides: number): void {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
}
