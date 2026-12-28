import type { EventBus } from '../core/event-bus';
import type { WasmBridge } from '../core/wasm-bridge';
import type { VirtualScroll } from './virtual-scroll';
import type { ViewportManager } from './viewport-manager';

export class Ruler {
  private readonly hCanvas: HTMLCanvasElement | null;
  private readonly vCanvas: HTMLCanvasElement | null;

  constructor(
    hCanvas: HTMLCanvasElement | null,
    vCanvas: HTMLCanvasElement | null,
    _container: HTMLElement,
    _eventBus: EventBus,
    _wasm: WasmBridge,
    _virtualScroll: VirtualScroll,
    _viewportManager: ViewportManager,
  ) {
    this.hCanvas = hCanvas;
    this.vCanvas = vCanvas;
    this.render();
  }

  public render(): void {
    if (this.hCanvas) {
      const ctx = this.hCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, this.hCanvas.width, this.hCanvas.height);
      }
    }
    if (this.vCanvas) {
      const ctx = this.vCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, this.vCanvas.width, this.vCanvas.height);
      }
    }
  }
}
