import type { WasmBridge } from '../core/wasm-bridge';

export interface PageRenderContext {
  pageIndex: number;
  zoom: number;
  dpr: number;
  canvas: HTMLCanvasElement;
}

export interface PageRenderResult {
  pageIndex: number;
  widthPx: number;
  heightPx: number;
  elapsedMs: number;
}

export class PageRenderer {
  private readonly wasm: WasmBridge;

  constructor(wasm: WasmBridge) {
    this.wasm = wasm;
  }

  public renderPage(ctx: PageRenderContext): PageRenderResult {
    const start = performance.now();
    const { pageIndex, zoom, dpr, canvas } = ctx;
    const pageInfo = this.wasm.getPageInfo(pageIndex);
    const widthPx = Math.max(1, Math.round(pageInfo.width * zoom));
    const heightPx = Math.max(1, Math.round(pageInfo.height * zoom));

    canvas.width = Math.max(1, Math.round(widthPx * dpr));
    canvas.height = Math.max(1, Math.round(heightPx * dpr));
    canvas.style.width = `${widthPx}px`;
    canvas.style.height = `${heightPx}px`;

    const c2d = canvas.getContext('2d');
    if (c2d) {
      c2d.save();
      c2d.fillStyle = '#ffffff';
      c2d.fillRect(0, 0, canvas.width, canvas.height);
      c2d.restore();
    }

    try {
      const anyWasm = this.wasm as any;
      if (typeof anyWasm.renderPageToCanvas === 'function') {
        anyWasm.renderPageToCanvas(pageIndex, canvas, zoom * dpr);
        canvas.style.width = `${widthPx}px`;
        canvas.style.height = `${heightPx}px`;
      } else if (typeof anyWasm.renderPage === 'function' && c2d) {
        anyWasm.renderPage(pageIndex, c2d, zoom * dpr);
      }
    } catch (e) {
      console.warn('[PageRenderer] renderPage warning:', e);
    }

    return {
      pageIndex,
      widthPx,
      heightPx,
      elapsedMs: performance.now() - start,
    };
  }
}
