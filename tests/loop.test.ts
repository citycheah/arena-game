import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  FixedTimestepper,
  createEmptyInput,
  createInitialGameState,
  startRun,
} from '../src/game';

describe('FixedTimestepper & determinism', () => {
  it('accumulates normal frame deltas into exact fixed steps', () => {
    const state = createInitialGameState(42);
    startRun(state);
    const stepper = new FixedTimestepper();
    const input = createEmptyInput();

    const r1 = stepper.advance(state, input, FIXED_DT * 2.5);
    expect(r1.stepsExecuted).toBe(2);
    expect(r1.alpha).toBeCloseTo(0.5, 4);

    const r2 = stepper.advance(state, input, FIXED_DT * 0.5);
    expect(r2.stepsExecuted).toBe(1);
    expect(r2.alpha).toBeCloseTo(0, 4);
  });

  it('clamps tab-switch dt spikes (5.0s -> 6 steps max)', () => {
    const state = createInitialGameState(42);
    startRun(state);
    const stepper = new FixedTimestepper();
    const input = createEmptyInput();

    const result = stepper.advance(state, input, 5.0);
    expect(result.stepsExecuted).toBe(6);
    expect(state.elapsedTime).toBeCloseTo(6 * FIXED_DT, 5);
  });

  it('ignores negative delta times safely', () => {
    const state = createInitialGameState(7);
    startRun(state);
    const stepper = new FixedTimestepper();
    const result = stepper.advance(state, createEmptyInput(), -0.5);
    expect(result.stepsExecuted).toBe(0);
    expect(state.elapsedTime).toBe(0);
  });

  it('produces identical state after 600-frame deterministic replay', () => {
    function runReplay(): ReturnType<typeof createInitialGameState> {
      const state = createInitialGameState(987654);
      startRun(state);
      const stepper = new FixedTimestepper();
      for (let i = 0; i < 600; i++) {
        const input = createEmptyInput();
        input.moveX = Math.sin(i * 0.05) > 0 ? 1 : -1;
        input.moveY = Math.cos(i * 0.04) > 0 ? 1 : -1;
        if (i % 190 === 10) input.dashPressed = true;
        if (state.phase === 'level_up') input.upgradeChoice = 0;
        stepper.advance(state, input, FIXED_DT);
      }
      return state;
    }

    const a = runReplay();
    const b = runReplay();

    expect(a.elapsedTime).toBeCloseTo(b.elapsedTime, 6);
    expect(a.score).toBe(b.score);
    expect(a.kills).toBe(b.kills);
    expect(a.rngState).toBe(b.rngState);
    expect(a.player.x).toBeCloseTo(b.player.x, 6);
    expect(a.player.y).toBeCloseTo(b.player.y, 6);
    expect(a.player.hp).toBeCloseTo(b.player.hp, 6);
    expect(a.enemies.length).toBe(b.enemies.length);
  });
});
