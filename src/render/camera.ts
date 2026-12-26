import { clamp } from '../game/math';

export class Camera {
  public x: number;
  public y: number;
  public shakeX = 0;
  public shakeY = 0;
  private trauma = 0;
  private shakeTime = 0;

  constructor(startX: number, startY: number) {
    this.x = startX;
    this.y = startY;
  }

  public snapTo(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.trauma = 0;
    this.shakeX = 0;
    this.shakeY = 0;
  }

  public addTrauma(amount: number): void {
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  public update(targetX: number, targetY: number, dt: number): void {
    const smooth = 1 - Math.exp(-9 * dt);
    this.x += (targetX - this.x) * smooth;
    this.y += (targetY - this.y) * smooth;

    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - dt * 2.1);
      this.shakeTime += dt * 42;
      const intensity = this.trauma * this.trauma * 14;
      this.shakeX = Math.sin(this.shakeTime * 1.13) * intensity + Math.cos(this.shakeTime * 2.71) * (intensity * 0.45);
      this.shakeY = Math.cos(this.shakeTime * 1.47) * intensity + Math.sin(this.shakeTime * 2.19) * (intensity * 0.45);
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }
  }

  public worldToScreen(
    worldX: number,
    worldY: number,
    viewWidth: number,
    viewHeight: number,
  ): { x: number; y: number } {
    return {
      x: worldX - this.x + viewWidth * 0.5 + this.shakeX,
      y: worldY - this.y + viewHeight * 0.5 + this.shakeY,
    };
  }

  public screenToWorld(
    screenX: number,
    screenY: number,
    viewWidth: number,
    viewHeight: number,
  ): { x: number; y: number } {
    return {
      x: screenX - viewWidth * 0.5 + this.x,
      y: screenY - viewHeight * 0.5 + this.y,
    };
  }
}
