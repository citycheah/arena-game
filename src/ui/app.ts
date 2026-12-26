import { SoundEngine } from '../audio/synth';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  FixedTimestepper,
  MINIBOSS_NAME,
  UPGRADE_DEFINITIONS,
  UPGRADE_IDS,
  chooseUpgrade,
  createInitialGameState,
  drainEvents,
  restartRun,
  returnToTitle,
  startRun,
  togglePause,
} from '../game';
import type { GamePhase, GameState, UpgradeChoice } from '../game';
import { Camera } from '../render/camera';
import { EffectsSystem } from '../render/effects';
import { GameRenderer } from '../render/renderer';
import { InputController } from './input';
import { loadSaveData, persistSaveData, type SaveData } from './storage';

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getEl<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing required UI element #${id}`);
  }
  return node as T;
}

export class GameApp {
  private canvas: HTMLCanvasElement;
  private renderer: GameRenderer;
  private camera: Camera;
  private effects: EffectsSystem;
  private sound: SoundEngine;
  private input: InputController;
  private stepper = new FixedTimestepper();
  private state: GameState;
  private save: SaveData;
  private uiAbort = new AbortController();
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private lastPhase: GamePhase | null = null;
  private lastRenderedUpgradesKey = '';
  private seedCounter = 1337;
  private titleOrbitAngle = 0;
  private isNewBest = false;

  // Cached DOM references.
  private hud = getEl<HTMLElement>('hud');
  private titleScreen = getEl<HTMLElement>('title-screen');
  private levelupScreen = getEl<HTMLElement>('levelup-screen');
  private pauseScreen = getEl<HTMLElement>('pause-screen');
  private gameoverScreen = getEl<HTMLElement>('gameover-screen');

  private hudHpFill = getEl<HTMLElement>('hud-hp-fill');
  private hudHpText = getEl<HTMLElement>('hud-hp-text');
  private hudXpFill = getEl<HTMLElement>('hud-xp-fill');
  private hudLvlBadge = getEl<HTMLElement>('hud-lvl-badge');
  private hudDashPill = getEl<HTMLElement>('hud-dash-pill');
  private hudTimer = getEl<HTMLElement>('hud-timer');
  private hudWave = getEl<HTMLElement>('hud-wave');
  private hudBossBar = getEl<HTMLElement>('hud-boss-bar');
  private hudBossName = getEl<HTMLElement>('hud-boss-name');
  private hudBossPhase = getEl<HTMLElement>('hud-boss-phase');
  private hudBossFill = getEl<HTMLElement>('hud-boss-fill');
  private hudScore = getEl<HTMLElement>('hud-score');
  private hudCombo = getEl<HTMLElement>('hud-combo');
  private hudKills = getEl<HTMLElement>('hud-kills');
  private hudUpgrades = getEl<HTMLElement>('hud-upgrades');
  private btnHudMute = getEl<HTMLButtonElement>('btn-hud-mute');

  private titleHighScore = getEl<HTMLElement>('title-highscore');
  private titleBestTime = getEl<HTMLElement>('title-besttime');
  private titleVictories = getEl<HTMLElement>('title-victories');
  private btnTitleMute = getEl<HTMLButtonElement>('btn-title-mute');

  private levelupSub = getEl<HTMLElement>('levelup-sub');
  private upgradeButtons: HTMLButtonElement[] = [
    getEl<HTMLButtonElement>('upgrade-card-0'),
    getEl<HTMLButtonElement>('upgrade-card-1'),
    getEl<HTMLButtonElement>('upgrade-card-2'),
  ];

  private pauseTime = getEl<HTMLElement>('pause-time');
  private pauseScore = getEl<HTMLElement>('pause-score');
  private pauseLevel = getEl<HTMLElement>('pause-level');
  private btnPauseMute = getEl<HTMLButtonElement>('btn-pause-mute');

  private gameoverEyebrow = getEl<HTMLElement>('gameover-eyebrow');
  private gameoverHeading = getEl<HTMLElement>('gameover-heading');
  private gameoverNewbest = getEl<HTMLElement>('gameover-newbest');
  private endScore = getEl<HTMLElement>('end-score');
  private endHigh = getEl<HTMLElement>('end-high');
  private endTime = getEl<HTMLElement>('end-time');
  private endKills = getEl<HTMLElement>('end-kills');
  private endLevel = getEl<HTMLElement>('end-level');
  private endWave = getEl<HTMLElement>('end-wave');

  constructor() {
    this.canvas = getEl<HTMLCanvasElement>('game-canvas');
    this.save = loadSaveData();
    this.state = createInitialGameState(this.nextSeed());
    this.renderer = new GameRenderer(this.canvas);
    this.camera = new Camera(ARENA_WIDTH * 0.5, ARENA_HEIGHT * 0.5);
    this.effects = new EffectsSystem();
    this.sound = new SoundEngine(this.save.muted);

    this.input = new InputController(this.canvas, {
      onFirstInteraction: () => this.sound.unlock(),
      onToggleMute: () => this.handleToggleMute(),
      onTogglePause: () => this.handleTogglePause(),
      onQuickRestart: () => {
        if (this.state.phase === 'gameover' || this.state.phase === 'victory' || this.state.phase === 'paused') {
          this.handleRestart();
        }
      },
      onStartFromTitle: () => {
        if (this.state.phase === 'title') {
          this.handleStart();
        }
      },
      onChooseUpgrade: (index) => this.handleUpgradeSelect(index),
    });

    this.bindUiEvents();
    this.input.attach();
    this.syncMuteLabels();
    this.syncTitleRecords();
    this.syncOverlays();
    this.startLoop();
  }

  private nextSeed(): number {
    this.seedCounter = (this.seedCounter * 1664525 + 1013904223) >>> 0;
    return (Date.now() ^ this.seedCounter) | 0;
  }

  private bindUiEvents(): void {
    const { signal } = this.uiAbort;

    window.addEventListener('resize', () => this.renderer.resize(), { signal });
    window.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden && this.state.phase === 'playing') {
          togglePause(this.state);
          this.syncOverlays();
        }
      },
      { signal },
    );
    window.addEventListener(
      'blur',
      () => {
        if (this.state.phase === 'playing') {
          togglePause(this.state);
          this.syncOverlays();
        }
      },
      { signal },
    );

    getEl<HTMLButtonElement>('btn-start').addEventListener(
      'click',
      () => {
        this.sound.unlock();
        this.handleStart();
      },
      { signal },
    );
    this.btnTitleMute.addEventListener('click', () => this.handleToggleMute(), { signal });
    this.btnHudMute.addEventListener('click', () => this.handleToggleMute(), { signal });
    getEl<HTMLButtonElement>('btn-hud-pause').addEventListener('click', () => this.handleTogglePause(), { signal });
    getEl<HTMLButtonElement>('btn-resume').addEventListener('click', () => this.handleTogglePause(), { signal });
    getEl<HTMLButtonElement>('btn-pause-restart').addEventListener('click', () => this.handleRestart(), { signal });
    this.btnPauseMute.addEventListener('click', () => this.handleToggleMute(), { signal });
    getEl<HTMLButtonElement>('btn-pause-title').addEventListener('click', () => this.handleReturnToTitle(), { signal });
    getEl<HTMLButtonElement>('btn-restart').addEventListener('click', () => this.handleRestart(), { signal });
    getEl<HTMLButtonElement>('btn-end-title').addEventListener('click', () => this.handleReturnToTitle(), { signal });

    this.upgradeButtons.forEach((btn, idx) => {
      btn.addEventListener('click', () => this.handleUpgradeSelect(idx), { signal });
    });
  }

  private handleStart(): void {
    this.isNewBest = false;
    this.state = createInitialGameState(this.nextSeed());
    startRun(this.state);
    this.resetRuntimeState();
    this.syncOverlays();
    this.syncHud();
  }

  private handleRestart(): void {
    this.isNewBest = false;
    this.state = restartRun(this.nextSeed());
    this.resetRuntimeState();
    this.syncOverlays();
    this.syncHud();
  }

  private handleReturnToTitle(): void {
    this.state = returnToTitle(this.nextSeed());
    this.resetRuntimeState();
    this.syncTitleRecords();
    this.syncOverlays();
  }

  private resetRuntimeState(): void {
    this.stepper.reset();
    this.effects.reset();
    this.input.clearState();
    this.camera.snapTo(this.state.player.x, this.state.player.y);
    this.lastRenderedUpgradesKey = '';
  }

  private handleTogglePause(): void {
    if (this.state.phase !== 'playing' && this.state.phase !== 'paused') return;
    togglePause(this.state);
    this.input.clearState();
    this.syncOverlays();
  }

  private handleToggleMute(): void {
    this.sound.unlock();
    const muted = this.sound.toggleMute();
    this.save.muted = muted;
    persistSaveData(this.save);
    this.syncMuteLabels();
  }

  private handleUpgradeSelect(index: number): void {
    if (this.state.phase !== 'level_up') return;
    if (chooseUpgrade(this.state, index)) {
      const events = drainEvents(this.state);
      this.effects.processEvents(events, this.camera);
      this.sound.processEvents(events);
      this.input.clearState();
      this.syncOverlays();
      this.syncHud();
    }
  }

  private syncMuteLabels(): void {
    const muted = this.sound.isMuted();
    this.btnHudMute.textContent = muted ? 'SFX OFF' : 'SFX ON';
    this.btnTitleMute.textContent = muted ? 'AUDIO: OFF' : 'AUDIO: ON';
    this.btnPauseMute.textContent = muted ? 'AUDIO: OFF' : 'AUDIO: ON';
  }

  private syncTitleRecords(): void {
    this.titleHighScore.textContent = this.save.highScore.toLocaleString();
    this.titleBestTime.textContent = formatClock(this.save.bestTimeSeconds);
    this.titleVictories.textContent = String(this.save.victories);
  }

  private recordRunResults(): void {
    const prevHigh = this.save.highScore;
    let changed = false;
    if (this.state.score > this.save.highScore) {
      this.save.highScore = this.state.score;
      changed = true;
    }
    this.isNewBest = this.state.score > prevHigh && this.state.score > 0;
    if (this.state.elapsedTime > this.save.bestTimeSeconds) {
      this.save.bestTimeSeconds = this.state.elapsedTime;
      changed = true;
    }
    if (this.state.phase === 'victory') {
      this.save.victories += 1;
      changed = true;
    }
    if (changed) {
      persistSaveData(this.save);
    }
  }

  private syncOverlays(): void {
    const phase = this.state.phase;
    if (phase === this.lastPhase && phase !== 'level_up') {
      return;
    }
    this.lastPhase = phase;

    this.hud.classList.toggle('hidden', phase === 'title');
    this.titleScreen.classList.toggle('hidden', phase !== 'title');
    this.levelupScreen.classList.toggle('hidden', phase !== 'level_up');
    this.pauseScreen.classList.toggle('hidden', phase !== 'paused');
    this.gameoverScreen.classList.toggle('hidden', phase !== 'gameover' && phase !== 'victory');

    if (phase === 'level_up') {
      this.populateUpgradeCards(this.state.pendingChoices);
    } else if (phase === 'paused') {
      this.pauseTime.textContent = formatClock(this.state.elapsedTime);
      this.pauseScore.textContent = this.state.score.toLocaleString();
      this.pauseLevel.textContent = String(this.state.player.level);
    } else if (phase === 'gameover' || phase === 'victory') {
      const victory = phase === 'victory';
      this.gameoverEyebrow.textContent = victory ? 'NEXUS CORE NEUTRALIZED' : 'HULL BREACHED';
      this.gameoverEyebrow.className = victory ? 'eyebrow emerald' : 'eyebrow crimson';
      this.gameoverHeading.textContent = victory ? 'VICTORY' : 'GAME OVER';
      this.gameoverNewbest.classList.toggle('hidden', !this.isNewBest);
      this.endScore.textContent = this.state.score.toLocaleString();
      this.endHigh.textContent = this.save.highScore.toLocaleString();
      this.endTime.textContent = formatClock(this.state.elapsedTime);
      this.endKills.textContent = String(this.state.kills);
      this.endLevel.textContent = String(this.state.player.level);
      this.endWave.textContent = String(this.state.waveTier);
    }
  }

  private populateUpgradeCards(choices: UpgradeChoice[]): void {
    this.levelupSub.textContent = `Level ${this.state.player.level} reached — choose 1 stackable module`;
    this.upgradeButtons.forEach((btn, i) => {
      const choice = choices[i];
      if (!choice) {
        btn.classList.add('hidden');
        return;
      }
      btn.classList.remove('hidden');
      btn.style.setProperty('--card-accent', choice.color);
      btn.replaceChildren();

      const header = document.createElement('div');
      header.className = 'card-header';
      const tag = document.createElement('span');
      tag.className = 'card-tag';
      tag.textContent = choice.tagline;
      const key = document.createElement('span');
      key.className = 'card-key';
      key.textContent = String(i + 1);
      header.append(tag, key);

      const title = document.createElement('h3');
      title.className = 'card-title';
      title.textContent = choice.name;

      const lvl = document.createElement('span');
      lvl.className = 'card-level';
      lvl.textContent =
        choice.currentLevel === 0
          ? `NEW MODULE • LV 1/${choice.maxLevel}`
          : `UPGRADE • LV ${choice.currentLevel} -> ${choice.nextLevel}/${choice.maxLevel}`;

      const desc = document.createElement('p');
      desc.className = 'card-desc';
      desc.textContent = choice.description;

      btn.append(header, title, lvl, desc);
    });
  }

  private syncHud(): void {
    const p = this.state.player;
    const hpRatio = Math.max(0, Math.min(1, p.hp / Math.max(1, p.maxHp)));
    this.hudHpFill.style.inlineSize = `${hpRatio * 100}%`;
    this.hudHpText.textContent = `${Math.ceil(p.hp)}/${p.maxHp}`;

    const xpRatio = Math.max(0, Math.min(1, p.xp / Math.max(1, p.xpToNext)));
    this.hudXpFill.style.inlineSize = `${xpRatio * 100}%`;
    this.hudLvlBadge.textContent = `LVL ${p.level}`;

    const dashReady = p.dashCooldownTimer <= 0;
    this.hudDashPill.classList.toggle('ready', dashReady);
    this.hudDashPill.textContent = dashReady ? 'DASH' : `${p.dashCooldownTimer.toFixed(1)}s`;

    this.hudTimer.textContent = formatClock(this.state.elapsedTime);
    this.hudWave.textContent = this.state.bossSpawned ? 'BOSS' : `WAVE ${this.state.waveTier}`;
    this.hudScore.textContent = this.state.score.toLocaleString();
    this.hudKills.textContent = `${this.state.kills} ${this.state.kills === 1 ? 'KILL' : 'KILLS'}`;

    if (this.state.combo >= 2) {
      this.hudCombo.classList.remove('hidden');
      const mult = 1 + Math.min(2.0, (this.state.combo - 1) * 0.05);
      this.hudCombo.textContent = `${this.state.combo} HIT · ${mult.toFixed(2)}×`;
    } else {
      this.hudCombo.classList.add('hidden');
    }

    const activeBoss =
      this.state.enemies.find((e) => e.kind === 'overlord_boss') ??
      this.state.enemies.find((e) => e.kind === 'warden_miniboss');
    if (activeBoss) {
      this.hudBossBar.classList.remove('hidden');
      this.hudBossName.textContent =
        activeBoss.kind === 'overlord_boss' ? 'NEXUS CORE // OMEGA' : MINIBOSS_NAME;
      this.hudBossPhase.textContent =
        activeBoss.kind === 'overlord_boss' ? `P${activeBoss.bossPhase}` : 'MINI-BOSS';
      this.hudBossFill.style.inlineSize = `${Math.max(0, (activeBoss.hp / activeBoss.maxHp) * 100)}%`;
    } else {
      this.hudBossBar.classList.add('hidden');
    }

    const upgradesKey = UPGRADE_IDS.map((id) => `${id}:${p.upgrades[id]}`).join('|');
    if (upgradesKey !== this.lastRenderedUpgradesKey) {
      this.lastRenderedUpgradesKey = upgradesKey;
      this.hudUpgrades.replaceChildren();
      for (const id of UPGRADE_IDS) {
        const level = p.upgrades[id];
        if (level <= 0) continue;
        const def = UPGRADE_DEFINITIONS[id];
        const chip = document.createElement('div');
        chip.className = 'upg-chip';
        chip.style.borderColor = `${def.color}66`;

        const dot = document.createElement('span');
        dot.className = 'upg-dot';
        dot.style.background = def.color;

        const name = document.createElement('span');
        name.textContent = def.name;

        const pips = document.createElement('span');
        pips.className = 'upg-pips';
        pips.textContent = `L${level}`;

        chip.append(dot, name, pips);
        this.hudUpgrades.append(chip);
      }
    }
  }

  private startLoop(): void {
    this.lastTimestamp = performance.now();
    const tick = (now: number): void => {
      const rawDt = Math.max(0, Math.min(0.1, (now - this.lastTimestamp) / 1000));
      this.lastTimestamp = now;

      this.sound.updateBeat(rawDt, this.state.phase === 'playing');

      if (this.state.phase === 'title') {
        this.titleOrbitAngle += rawDt * 0.14;
        const targetX = ARENA_WIDTH * 0.5 + Math.cos(this.titleOrbitAngle) * 140;
        const targetY = ARENA_HEIGHT * 0.5 + Math.sin(this.titleOrbitAngle * 0.8) * 110;
        this.camera.update(targetX, targetY, rawDt);
      } else if (this.state.phase === 'playing') {
        // Brief hitstop freezes physics advance while particles/shake settle cleanly.
        if (this.effects.hitstopTimer > 0) {
          this.effects.update(rawDt);
        } else {
          const frameInput = this.input.readFrame((sx, sy) =>
            this.camera.screenToWorld(sx, sy, this.renderer.viewWidth, this.renderer.viewHeight),
          );
          this.stepper.advance(this.state, frameInput, rawDt);

          const events = drainEvents(this.state);
          if (events.length > 0) {
            this.effects.processEvents(events, this.camera);
            this.sound.processEvents(events);
          }

          const nextPhase = this.getPhase();
          if (nextPhase === 'gameover' || nextPhase === 'victory') {
            this.recordRunResults();
            this.syncOverlays();
          } else if (nextPhase === 'level_up') {
            this.syncOverlays();
          }

          this.effects.update(rawDt);
          this.syncHud();
        }
        this.camera.update(this.state.player.x, this.state.player.y, rawDt);
      } else {
        this.effects.update(rawDt * 0.3);
        this.camera.update(this.state.player.x, this.state.player.y, rawDt);
      }

      this.renderer.render(
        this.state,
        this.camera,
        this.effects,
        this.sound.getBeatPulse(),
        rawDt,
      );

      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  private getPhase(): GamePhase {
    return this.state.phase;
  }

  public dispose(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.uiAbort.abort();
    this.input.detach();
    this.sound.dispose();
  }
}
