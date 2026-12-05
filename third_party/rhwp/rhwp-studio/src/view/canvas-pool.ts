export class CanvasPool {
  private pool: HTMLCanvasElement[] = [];

  public acquire(width: number, height: number): HTMLCanvasElement {
    const canvas = this.pool.pop() ?? document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  public release(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    this.pool.push(canvas);
  }

  public clear(): void {
    this.pool = [];
  }
}
