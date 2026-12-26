import { FIXED_DT, MAX_FRAME_DT } from './constants';
import { stepSimulation } from './simulation';
import type { GameState, InputFrame } from './types';

export interface StepResult {
  stepsExecuted: number;
  alpha: number;
}

export class FixedTimestepper {
  private accumulator = 0;

  public reset(): void {
    this.accumulator = 0;
  }

  public advance(state: GameState, input: InputFrame, rawDt: number): StepResult {
    const clampedDt = rawDt < 0 ? 0 : rawDt > MAX_FRAME_DT ? MAX_FRAME_DT : rawDt;
    this.accumulator += clampedDt;

    let stepsExecuted = 0;
    // Clone one-shot inputs so they only trigger on the first sub-step of this frame.
    let stepInput: InputFrame = input;

    while (this.accumulator + 1e-9 >= FIXED_DT) {
      stepSimulation(state, stepInput, FIXED_DT);
      this.accumulator = Math.max(0, this.accumulator - FIXED_DT);
      stepsExecuted += 1;

      if (
        stepInput.dashPressed ||
        stepInput.pausePressed ||
        stepInput.restartPressed ||
        stepInput.upgradeChoice !== null
      ) {
        stepInput = {
          ...stepInput,
          dashPressed: false,
          pausePressed: false,
          restartPressed: false,
          upgradeChoice: null,
        };
      }
    }

    return {
      stepsExecuted,
      alpha: this.accumulator / FIXED_DT,
    };
  }
}
