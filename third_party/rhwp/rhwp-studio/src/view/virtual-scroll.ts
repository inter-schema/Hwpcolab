import type { PageArrangement } from './page-arrangement';

export interface PageDimensionEntry {
  width: number;
  height: number;
}

export class VirtualScroll {
  private pages: PageDimensionEntry[] = [];
  private offsets: number[] = [];
  private leftOffsets: number[] = [];
  private zoom = 1.0;
  private pageGap = 20;
  private topPadding = 20;
  private totalHeight = 0;
  private totalWidth = 0;

  public setPageDimensions(
    pages: PageDimensionEntry[],
    zoom = 1.0,
    _arrangement?: PageArrangement,
  ): void {
    this.pages = pages;
    this.zoom = zoom;
    this.recompute();
  }

  public setZoom(zoom: number): void {
    this.zoom = zoom;
    this.recompute();
  }

  private recompute(): void {
    this.offsets = [];
    this.leftOffsets = [];
    let y = this.topPadding;
    let maxW = 0;
    for (let i = 0; i < this.pages.length; i++) {
      this.offsets.push(y);
      this.leftOffsets.push(0);
      const h = Math.round(this.pages[i].height * this.zoom);
      const w = Math.round(this.pages[i].width * this.zoom);
      if (w > maxW) maxW = w;
      y += h + this.pageGap;
    }
    this.totalHeight = Math.max(y, 100);
    this.totalWidth = Math.max(maxW, 100);
  }

  public getPageCount(): number {
    return this.pages.length;
  }

  public getPageOffset(pageIndex: number): number {
    if (this.offsets.length === 0) return this.topPadding;
    const idx = Math.max(0, Math.min(pageIndex, this.offsets.length - 1));
    return this.offsets[idx] ?? this.topPadding;
  }

  public getPageTop(pageIndex: number): number {
    return this.getPageOffset(pageIndex);
  }

  public getPageWidth(pageIndex: number): number {
    const p = this.pages[pageIndex] ?? this.pages[0];
    return p ? Math.round(p.width * this.zoom) : Math.round(794 * this.zoom);
  }

  public getPageHeight(pageIndex: number): number {
    const p = this.pages[pageIndex] ?? this.pages[0];
    return p ? Math.round(p.height * this.zoom) : Math.round(1123 * this.zoom);
  }

  public getPageLeft(pageIndex: number): number {
    return this.leftOffsets[pageIndex] ?? 0;
  }

  public getPageLeftResolved(pageIndex: number, containerWidth: number): number {
    const pageW = this.getPageWidth(pageIndex);
    if (containerWidth > pageW) {
      return Math.round((containerWidth - pageW) / 2);
    }
    return 20;
  }

  public getTotalHeight(): number {
    return this.totalHeight;
  }

  public getTotalWidth(): number {
    return this.totalWidth;
  }

  public getPageAtOffset(scrollY: number): number {
    for (let i = this.offsets.length - 1; i >= 0; i--) {
      if (scrollY >= this.offsets[i] - this.pageGap / 2) {
        return i;
      }
    }
    return 0;
  }

  public getPageAtPoint(_x: number, y: number): number {
    return this.getPageAtOffset(y);
  }

  public getVisibleRange(scrollTop: number, viewportHeight: number): { start: number; end: number } {
    if (this.pages.length === 0) return { start: 0, end: -1 };
    const start = Math.max(0, this.getPageAtOffset(scrollTop) - 1);
    const end = Math.min(
      this.pages.length - 1,
      this.getPageAtOffset(scrollTop + viewportHeight) + 1,
    );
    return { start, end };
  }

  public getVisiblePages(
    scrollY: number,
    viewportHeight: number,
    _scrollX?: number,
    _viewportWidth?: number,
  ): number[] {
    const { start, end } = this.getVisibleRange(scrollY, viewportHeight);
    if (end < start) return [];
    const out: number[] = [];
    for (let i = start; i <= end; i++) {
      out.push(i);
    }
    return out;
  }
}
