import type { EventBus } from '../core/event-bus';
import type { WasmBridge } from '../core/wasm-bridge';
import { VirtualScroll } from './virtual-scroll';
import { ViewportManager } from './viewport-manager';
import { PageRenderer } from './page-renderer';
import { RendererSession, type RendererSessionDiagnostics } from './renderer-session';

export class CanvasView {
  private readonly container: HTMLElement;
  private readonly scrollContent: HTMLElement;
  private readonly wasm: WasmBridge;
  private readonly eventBus: EventBus;
  private readonly rendererSession: RendererSession;
  private readonly virtualScroll: VirtualScroll;
  private readonly viewportManager: ViewportManager;
  private readonly pageRenderer: PageRenderer;
  private readonly pageCanvases = new Map<number, HTMLCanvasElement>();

  constructor(
    container: HTMLElement,
    wasm: WasmBridge,
    eventBus: EventBus,
    rendererSession: RendererSession = new RendererSession(),
  ) {
    this.container = container;
    this.wasm = wasm;
    this.eventBus = eventBus;
    this.rendererSession = rendererSession;
    this.virtualScroll = new VirtualScroll();
    this.viewportManager = new ViewportManager(container, eventBus);
    this.pageRenderer = new PageRenderer(wasm);

    let sc = container.querySelector<HTMLElement>('#scroll-content');
    if (!sc) {
      sc = document.createElement('div');
      sc.id = 'scroll-content';
      sc.style.position = 'relative';
      container.appendChild(sc);
    }
    this.scrollContent = sc;

    this.eventBus.on('zoom-changed', () => {
      this.virtualScroll.setZoom(this.viewportManager.getZoom());
      this.refreshPages();
    });

    this.eventBus.on('document-view-changed', () => {
      this.syncDimensionsAndRefresh();
    });

    this.eventBus.on('document-changed', () => {
      this.syncDimensionsAndRefresh();
    });

    this.eventBus.on('document-page-invalidated', (payload: unknown) => {
      const p = payload as { pageIndex?: number } | undefined;
      if (typeof p?.pageIndex === 'number' && p.pageIndex >= 0 && p.pageIndex < this.wasm.pageCount) {
        this.refreshSinglePage(p.pageIndex);
      } else {
        this.syncDimensionsAndRefresh();
      }
    });

    this.eventBus.on('viewport-resize', () => {
      this.refreshPages();
    });

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        if (this.wasm.pageCount > 0) {
          this.refreshPages();
        }
      });
      ro.observe(this.container);
    }
  }

  public getVirtualScroll(): VirtualScroll {
    return this.virtualScroll;
  }

  public getViewportManager(): ViewportManager {
    return this.viewportManager;
  }

  public getRenderBackend(): 'canvas2d' | 'canvaskit' {
    return this.rendererSession.getBackend();
  }

  public getRendererSessionDiagnostics(): RendererSessionDiagnostics {
    return this.rendererSession.getDiagnostics();
  }

  public getCanvasKitRenderDiagnostics(_pageIndex: number): unknown {
    return null;
  }

  public getCanvasKitFontDecisionEvidence(_pageIndex: number, _record: unknown): unknown {
    return null;
  }

  public prepareDocumentLoad(): void {
    for (const c of this.pageCanvases.values()) {
      c.remove();
    }
    this.pageCanvases.clear();
  }

  public showBlankPage(): void {
    this.prepareDocumentLoad();
  }

  private collectPageDimensions(): { width: number; height: number }[] {
    const count = this.wasm.pageCount;
    const dims: { width: number; height: number }[] = [];
    for (let i = 0; i < count; i++) {
      try {
        const info = this.wasm.getPageInfo(i);
        dims.push({ width: info.width || 794, height: info.height || 1123 });
      } catch {
        dims.push({ width: 794, height: 1123 });
      }
    }
    return dims;
  }

  private syncDimensionsAndRefresh(): void {
    const count = this.wasm.pageCount;
    if (count <= 0) return;
    this.virtualScroll.setPageDimensions(this.collectPageDimensions(), this.viewportManager.getZoom());
    this.refreshPages();
  }

  private refreshSinglePage(pageIndex: number): void {
    const canvas = this.pageCanvases.get(pageIndex);
    if (!canvas) {
      this.syncDimensionsAndRefresh();
      return;
    }
    const zoom = this.viewportManager.getZoom();
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const cw = this.scrollContent.clientWidth || this.container.clientWidth || 800;
    const top = this.virtualScroll.getPageOffset(pageIndex);
    const left = this.virtualScroll.getPageLeftResolved(pageIndex, cw);
    canvas.style.top = `${top}px`;
    canvas.style.left = `${left}px`;
    canvas.style.transform = 'none';
    this.pageRenderer.renderPage({ pageIndex, zoom, dpr, canvas });
  }

  public async loadDocument(): Promise<void> {
    const count = this.wasm.pageCount;
    this.virtualScroll.setPageDimensions(this.collectPageDimensions(), this.viewportManager.getZoom());
    this.refreshPages();
    if (count > 0) {
      this.eventBus.emit('current-page-changed', 0, count);
    }
  }

  public refreshPages(): void {
    const count = this.wasm.pageCount;
    const zoom = this.viewportManager.getZoom();
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

    for (const [idx, canvas] of this.pageCanvases.entries()) {
      if (idx >= count) {
        canvas.remove();
        this.pageCanvases.delete(idx);
      }
    }

    this.scrollContent.style.minHeight = `${this.virtualScroll.getTotalHeight()}px`;
    this.scrollContent.style.minWidth = `${this.virtualScroll.getTotalWidth()}px`;
    const cw = this.scrollContent.clientWidth || this.container.clientWidth || 800;

    for (let i = 0; i < count; i++) {
      let canvas = this.pageCanvases.get(i);
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.className = 'page-canvas document-page-canvas';
        canvas.dataset.pageIndex = String(i);
        canvas.style.position = 'absolute';
        canvas.style.transform = 'none';
        canvas.style.background = '#ffffff';
        canvas.style.boxShadow = '0 2px 8px rgba(0,0,0,0.12)';
        this.scrollContent.appendChild(canvas);
        this.pageCanvases.set(i, canvas);
      }
      const top = this.virtualScroll.getPageOffset(i);
      const left = this.virtualScroll.getPageLeftResolved(i, cw);
      canvas.style.top = `${top}px`;
      canvas.style.left = `${left}px`;
      canvas.style.transform = 'none';
      this.pageRenderer.renderPage({ pageIndex: i, zoom, dpr, canvas });
    }
  }

  public refreshDocumentAgentMutation(): void {
    void this.loadDocument();
  }

  public async refreshFontResources(): Promise<void> {
    this.refreshPages();
  }

  public gotoPage(globalPage: number): boolean {
    const idx = Math.max(0, Math.min(this.wasm.pageCount - 1, globalPage - 1));
    this.viewportManager.setScrollTop(this.virtualScroll.getPageOffset(idx));
    return true;
  }

  public scrollByPage(direction: -1 | 1): void {
    const vh = this.viewportManager.getViewportSize().height;
    this.viewportManager.setScrollTop(this.viewportManager.getScrollTop() + direction * Math.round(vh * 0.9));
  }
}
