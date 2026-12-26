import type { GameEvent, Vec2 } from '../game/types';
import type { Camera } from './camera';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  drag: number;
}

export interface ShockRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
  lineWidth: number;
}

export interface LightningBolt {
  points: Vec2[];
  life: number;
  maxLife: number;
  color: string;
}

export interface BeamTrail {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface BossBanner {
  text: string;
  subtitle: string;
  color: string;
  life: number;
  maxLife: number;
}

const MAX_PARTICLES = 700;
const MAX_FLOATING_TEXTS = 90;

export class EffectsSystem {
  public particles: Particle[] = [];
  public rings: ShockRing[] = [];
  public bolts: LightningBolt[] = [];
  public beams: BeamTrail[] = [];
  public texts: FloatingText[] = [];
  public hitstopTimer = 0;
  public bossBanner: BossBanner | null = null;
  public screenFlash = 0;
  public screenFlashColor = '#00f0ff';

  private prng = 0x1234abcd;

  private rand(): number {
    let t = (this.prng + 0x6d2b79f5) | 0;
    this.prng = t;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public reset(): void {
    this.particles = [];
    this.rings = [];
    this.bolts = [];
    this.beams = [];
    this.texts = [];
    this.hitstopTimer = 0;
    this.bossBanner = null;
    this.screenFlash = 0;
  }

  private addParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    color: string,
    maxLife: number,
    drag = 0.08,
  ): void {
    if (this.particles.length >= MAX_PARTICLES) {
      this.particles.shift();
    }
    this.particles.push({ x, y, vx, vy, size, color, alpha: 1, life: maxLife, maxLife, drag });
  }

  private burst(
    x: number,
    y: number,
    count: number,
    minSpeed: number,
    maxSpeed: number,
    color: string,
    sizeMin: number,
    sizeMax: number,
    lifeMin: number,
    lifeMax: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const angle = this.rand() * Math.PI * 2;
      const speed = minSpeed + this.rand() * (maxSpeed - minSpeed);
      const size = sizeMin + this.rand() * (sizeMax - sizeMin);
      const life = lifeMin + this.rand() * (lifeMax - lifeMin);
      this.addParticle(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, size, color, life);
    }
  }

  private addText(x: number, y: number, text: string, color: string, scale = 1, maxLife = 0.72): void {
    if (this.texts.length >= MAX_FLOATING_TEXTS) {
      this.texts.shift();
    }
    const ox = (this.rand() - 0.5) * 18;
    const oy = (this.rand() - 0.5) * 10;
    this.texts.push({ x: x + ox, y: y + oy, vy: -52, text, color, life: maxLife, maxLife, scale });
  }

  private triggerHitstop(duration: number): void {
    if (duration > this.hitstopTimer) {
      this.hitstopTimer = duration;
    }
  }

  public processEvents(events: GameEvent[], camera: Camera): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'player_shoot':
          this.addParticle(
            ev.x + Math.cos(ev.angle) * 20,
            ev.y + Math.sin(ev.angle) * 20,
            Math.cos(ev.angle) * 110,
            Math.sin(ev.angle) * 110,
            3.5,
            '#7ef9ff',
            0.12,
            0.02,
          );
          break;
        case 'player_dash':
          this.burst(ev.x, ev.y, 14, 90, 260, '#00f0ff', 2, 4.5, 0.2, 0.42);
          this.rings.push({
            x: ev.x,
            y: ev.y,
            radius: 10,
            maxRadius: 56,
            color: '#00f0ff',
            life: 0.28,
            maxLife: 0.28,
            lineWidth: 2.5,
          });
          camera.addTrauma(0.16);
          break;
        case 'player_hit':
          this.burst(ev.x, ev.y, 20, 120, 340, '#ff2a6d', 2.5, 5, 0.24, 0.5);
          this.rings.push({
            x: ev.x,
            y: ev.y,
            radius: 14,
            maxRadius: 72,
            color: '#ff2a6d',
            life: 0.32,
            maxLife: 0.32,
            lineWidth: 3.5,
          });
          this.addText(ev.x, ev.y - 24, `-${ev.amount}`, '#ff5c8a', 1.25, 0.85);
          this.screenFlash = 0.28;
          this.screenFlashColor = '#ff2a6d';
          camera.addTrauma(0.45);
          this.triggerHitstop(0.035);
          break;
        case 'player_heal':
          this.burst(ev.x, ev.y, 10, 40, 150, '#00ff9d', 2, 4, 0.3, 0.55);
          this.addText(ev.x, ev.y - 22, `+${ev.amount} HP`, '#00ff9d', 1.05, 0.85);
          break;
        case 'enemy_hit':
          this.burst(ev.x, ev.y, ev.crit ? 5 : 3, 60, 180, ev.color, 1.5, 3.2, 0.14, 0.28);
          this.addText(
            ev.x,
            ev.y - 14,
            `${ev.amount}`,
            ev.crit ? '#fff3a0' : ev.color,
            ev.crit ? 1.15 : 0.9,
            0.55,
          );
          break;
        case 'enemy_killed': {
          const isBig = ev.kind === 'warden_miniboss' || ev.kind === 'overlord_boss';
          const color =
            ev.kind === 'overlord_boss'
              ? '#ff2a6d'
              : ev.kind === 'warden_miniboss'
                ? '#ffb800'
                : ev.kind === 'splitter'
                  ? '#b84dff'
                  : ev.kind === 'charger'
                    ? '#ff5a36'
                    : ev.kind === 'orbiter_shooter'
                      ? '#ff9d00'
                      : '#00f0ff';
          this.burst(
            ev.x,
            ev.y,
            isBig ? 56 : Math.round(12 + ev.radius * 0.4),
            isBig ? 140 : 80,
            isBig ? 480 : 290,
            color,
            isBig ? 3 : 2,
            isBig ? 7 : 4.5,
            0.28,
            isBig ? 0.95 : 0.55,
          );
          this.rings.push({
            x: ev.x,
            y: ev.y,
            radius: ev.radius * 0.6,
            maxRadius: ev.radius * (isBig ? 3.8 : 2.6),
            color,
            life: isBig ? 0.55 : 0.28,
            maxLife: isBig ? 0.55 : 0.28,
            lineWidth: isBig ? 5 : 2.5,
          });
          this.addText(ev.x, ev.y - ev.radius, `+${ev.score}`, '#e2e8f0', isBig ? 1.5 : 0.88, 0.72);
          camera.addTrauma(isBig ? 0.7 : 0.14);
          if (ev.kind === 'warden_miniboss') {
            this.triggerHitstop(0.055);
          } else if (ev.kind === 'overlord_boss') {
            this.triggerHitstop(0.085);
            this.screenFlash = 0.45;
            this.screenFlashColor = '#00f0ff';
          }
          break;
        }
        case 'enemy_telegraph':
          this.rings.push({
            x: ev.x,
            y: ev.y,
            radius: 36,
            maxRadius: 12,
            color: ev.kind === 'orbiter_shooter' ? '#ff9d00' : '#ff2a6d',
            life: 0.35,
            maxLife: 0.35,
            lineWidth: 2,
          });
          break;
        case 'chain_lightning':
          if (ev.points.length >= 2) {
            this.bolts.push({ points: ev.points, life: 0.2, maxLife: 0.2, color: '#38f9ff' });
            for (let k = 1; k < ev.points.length; k++) {
              this.burst(ev.points[k].x, ev.points[k].y, 6, 70, 200, '#7ef9ff', 1.8, 3.2, 0.12, 0.26);
            }
            camera.addTrauma(0.12);
          }
          break;
        case 'frost_nova':
          this.rings.push({
            x: ev.x,
            y: ev.y,
            radius: 22,
            maxRadius: ev.radius,
            color: '#7dd3fc',
            life: 0.42,
            maxLife: 0.42,
            lineWidth: 5,
          });
          this.burst(ev.x, ev.y, 26, 120, 320, '#bae6fd', 2, 4.5, 0.25, 0.52);
          camera.addTrauma(0.2);
          break;
        case 'laser_bounce':
          this.beams.push({
            x1: ev.x1,
            y1: ev.y1,
            x2: ev.x2,
            y2: ev.y2,
            life: 0.22,
            maxLife: 0.22,
            color: ev.color,
          });
          this.burst(ev.x2, ev.y2, 6, 60, 170, ev.color, 1.5, 3, 0.14, 0.25);
          break;
        case 'explosion':
          this.rings.push({
            x: ev.x,
            y: ev.y,
            radius: 16,
            maxRadius: ev.radius,
            color: ev.color,
            life: ev.heavy ? 0.4 : 0.24,
            maxLife: ev.heavy ? 0.4 : 0.24,
            lineWidth: ev.heavy ? 6 : 3,
          });
          this.burst(
            ev.x,
            ev.y,
            ev.heavy ? 36 : 16,
            90,
            ev.heavy ? 400 : 220,
            ev.color,
            2,
            ev.heavy ? 5.5 : 3.5,
            0.22,
            0.55,
          );
          if (ev.heavy) {
            camera.addTrauma(0.36);
            this.triggerHitstop(0.032);
          }
          break;
        case 'pickup_collected':
          this.burst(
            ev.x,
            ev.y,
            ev.kind === 'heal' ? 8 : 4,
            30,
            110,
            ev.kind === 'heal' ? '#00ff9d' : '#00f0ff',
            1.5,
            3,
            0.16,
            0.3,
          );
          break;
        case 'level_up':
          this.screenFlash = 0.22;
          this.screenFlashColor = '#00ff9d';
          camera.addTrauma(0.25);
          break;
        case 'boss_spawn':
          this.bossBanner = {
            text: ev.name,
            subtitle: ev.kind === 'overlord_boss' ? 'FINAL ENCOUNTER // OMEGA THREAT' : 'SECTOR MINI-BOSS DETECTED',
            color: ev.kind === 'overlord_boss' ? '#ff2a6d' : '#ffb800',
            life: 3.2,
            maxLife: 3.2,
          };
          this.screenFlash = 0.3;
          this.screenFlashColor = ev.kind === 'overlord_boss' ? '#ff2a6d' : '#ffb800';
          camera.addTrauma(0.5);
          break;
        case 'boss_phase':
          this.bossBanner = {
            text: `PHASE ${ev.phase}`,
            subtitle: ev.phase === 2 ? 'LASER CROSS ARMED' : 'OVERDRIVE ENGAGED',
            color: ev.phase === 3 ? '#ff2a6d' : '#ffb800',
            life: 2.2,
            maxLife: 2.2,
          };
          this.triggerHitstop(0.068);
          camera.addTrauma(0.55);
          break;
        case 'game_over':
          this.screenFlash = ev.victory ? 0.4 : 0.35;
          this.screenFlashColor = ev.victory ? '#00ff9d' : '#ff2a6d';
          break;
      }
    }
  }

  public update(dt: number): void {
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
    }
    if (this.screenFlash > 0) {
      this.screenFlash = Math.max(0, this.screenFlash - dt * 1.4);
    }
    if (this.bossBanner) {
      this.bossBanner.life -= dt;
      if (this.bossBanner.life <= 0) {
        this.bossBanner = null;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.vx *= Math.pow(pt.drag, dt);
      pt.vy *= Math.pow(pt.drag, dt);
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.alpha = Math.max(0, pt.life / pt.maxLife);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.rings.splice(i, 1);
      }
    }

    for (let i = this.bolts.length - 1; i >= 0; i--) {
      this.bolts[i].life -= dt;
      if (this.bolts[i].life <= 0) {
        this.bolts.splice(i, 1);
      }
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt;
      if (this.beams[i].life <= 0) {
        this.beams.splice(i, 1);
      }
    }

    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.texts.splice(i, 1);
        continue;
      }
      t.y += t.vy * dt;
      t.vy *= Math.pow(0.25, dt);
    }
  }
}
