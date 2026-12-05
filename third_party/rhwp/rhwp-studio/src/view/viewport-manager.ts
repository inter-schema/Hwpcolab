import type { EventBus } from '../core/event-bus';
import type { ZoomAnchor } from './zoom-anchor';
import type { ZoomFitMode } from './zoom-fit';

export class ViewportManager {
  private readonly container: HTMLElement;
  private readonly eventBus: EventBus;
  private zoom = 1.0;

  constructor(container: HTMLElement, eventBus: EventBus) {
    this.container = container;
    this.eventBus = eventBus;
  }

  public getZoom(): number {
    return this.zoom;
  }

  public setZoom(nextZoom: number, _anchor?: ZoomAnchor, _fitMode?: ZoomFitMode): void {
    const clamped = Math.max(0.1, Math.min(5.0, Number.isFinite(nextZoom) ? nextZoom : 1.0));
    if (Math.abs(clamped - this.zoom) < 1e-4) {
      this.eventBus.emit('zoom-level-display', this.zoom);
      return;
    }
    this.zoom = clamped;
    this.eventBus.emit('zoom-changed', this.zoom);
    this.eventBus.emit('zoom-level-display', this.zoom);
  }

  public smoothZoomBy(delta: number): void {
    this.setZoom(this.zoom + delta);
  }

  public getViewportSize(): { width: number; height: number } {
    return {
      width: this.container.clientWidth || 800,
      height: this.container.clientHeight || 600,
    };
  }

  public getScrollTop(): number {
    return this.container.scrollTop;
  }

  public setScrollTop(top: number): void {
    this.container.scrollTop = Math.max(0, top);
  }

  public getScrollLeft(): number {
    return this.container.scrollLeft;
  }

  public setScrollLeft(left: number): void {
    this.container.scrollLeft = Math.max(0, left);
  }

  public getScrollY(): number {
    return this.getScrollTop();
  }

  public getScrollX(): number {
    return this.getScrollLeft();
  }
}
