import type { InputFrame } from '../game/types';

export interface InputCallbacks {
  onFirstInteraction: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onQuickRestart: () => void;
  onStartFromTitle: () => void;
  onChooseUpgrade: (index: number) => void;
}

export class InputController {
  private heldKeys = new Set<string>();
  private pointerScreenX = 0;
  private pointerScreenY = 0;
  private pointerDown = false;
  private dashQueued = false;
  private abortController: AbortController | null = null;
  private callbacks: InputCallbacks;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, callbacks: InputCallbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;
  }

  public attach(): void {
    this.detach();
    const ac = new AbortController();
    this.abortController = ac;
    const { signal } = ac;

    window.addEventListener('keydown', this.handleKeyDown, { signal });
    window.addEventListener('keyup', this.handleKeyUp, { signal });
    window.addEventListener('blur', this.handleBlur, { signal });
    document.addEventListener('visibilitychange', this.handleVisibilityChange, { signal });

    this.canvas.addEventListener('pointermove', this.handlePointerMove, { signal });
    this.canvas.addEventListener('pointerdown', this.handlePointerDown, { signal });
    window.addEventListener('pointerup', this.handlePointerUp, { signal });
  }

  public detach(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.clearState();
  }

  public clearState(): void {
    this.heldKeys.clear();
    this.pointerDown = false;
    this.dashQueued = false;
  }

  public readFrame(aimWorldConverter: (sx: number, sy: number) => { x: number; y: number }): InputFrame {
    let moveX = 0;
    let moveY = 0;
    if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) moveX -= 1;
    if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) moveX += 1;
    if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) moveY -= 1;
    if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) moveY += 1;

    const dashPressed = this.dashQueued;
    this.dashQueued = false;

    const aimWorld = this.pointerDown
      ? aimWorldConverter(this.pointerScreenX, this.pointerScreenY)
      : null;

    return {
      moveX,
      moveY,
      aimWorldX: aimWorld ? aimWorld.x : null,
      aimWorldY: aimWorld ? aimWorld.y : null,
      manualAim: this.pointerDown,
      dashPressed,
      pausePressed: false,
      restartPressed: false,
      upgradeChoice: null,
    };
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.callbacks.onFirstInteraction();

    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (e.repeat) return;

    if (code === 'KeyM') {
      this.callbacks.onToggleMute();
      return;
    }
    if (code === 'KeyP' || code === 'Escape') {
      this.callbacks.onTogglePause();
      return;
    }
    if (code === 'KeyR') {
      this.callbacks.onQuickRestart();
      return;
    }
    if (code === 'Enter') {
      this.callbacks.onStartFromTitle();
      return;
    }
    if (code === 'Digit1') {
      this.callbacks.onChooseUpgrade(0);
      return;
    }
    if (code === 'Digit2') {
      this.callbacks.onChooseUpgrade(1);
      return;
    }
    if (code === 'Digit3') {
      this.callbacks.onChooseUpgrade(2);
      return;
    }
    if (code === 'Space') {
      this.dashQueued = true;
    }

    this.heldKeys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerScreenX = e.clientX - rect.left;
    this.pointerScreenY = e.clientY - rect.top;
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.callbacks.onFirstInteraction();
    const rect = this.canvas.getBoundingClientRect();
    this.pointerScreenX = e.clientX - rect.left;
    this.pointerScreenY = e.clientY - rect.top;
    if (e.button === 0) {
      this.pointerDown = true;
    }
  };

  private handlePointerUp = (): void => {
    this.pointerDown = false;
  };

  private handleBlur = (): void => {
    this.clearState();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearState();
    }
  };
}
