import type { VirtualScroll } from './virtual-scroll';
import type { ViewportManager } from './viewport-manager';

export type PageScrollDirection = -1 | 1;

export interface PageScrollStepResult {
  moved: boolean;
  deltaX: number;
  deltaY: number;
}

export function scrollByPageStep(
  virtualScroll: VirtualScroll,
  viewportManager: ViewportManager,
  direction: PageScrollDirection,
): PageScrollStepResult {
  const viewportHeight = viewportManager.getViewportSize().height;
  const step = Math.max(100, Math.round(viewportHeight * 0.9));
  const beforeTop = viewportManager.getScrollTop();
  const maxTop = Math.max(0, virtualScroll.getTotalHeight() - viewportHeight);
  const nextTop = Math.max(0, Math.min(maxTop, beforeTop + direction * step));
  const deltaY = nextTop - beforeTop;
  if (Math.abs(deltaY) < 1) {
    return { moved: false, deltaX: 0, deltaY: 0 };
  }
  viewportManager.setScrollTop(nextTop);
  return { moved: true, deltaX: 0, deltaY };
}
