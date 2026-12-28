import type { PageArrangement } from './page-arrangement';

export type ZoomFitMode = 'none' | 'fitWidth' | 'fitPage';

export interface ZoomFitMetrics {
  containerWidth: number;
  containerHeight: number;
  pageWidth: number;
  pageHeight: number;
  arrangement?: PageArrangement;
  pageGap?: number;
}

export function normalizeZoomFitMode(value: unknown): ZoomFitMode {
  return value === 'fitWidth' || value === 'fitPage' ? value : 'none';
}

export function resolveZoomFitZoom(
  mode: ZoomFitMode,
  metrics: ZoomFitMetrics,
): number | null {
  if (mode === 'none') return null;
  const pageW = Math.max(1, metrics.pageWidth);
  const pageH = Math.max(1, metrics.pageHeight);
  const availW = Math.max(100, metrics.containerWidth - 40);
  const availH = Math.max(100, metrics.containerHeight - 40);
  if (mode === 'fitWidth') {
    return Math.max(0.1, Math.min(4.0, availW / pageW));
  }
  const zW = availW / pageW;
  const zH = availH / pageH;
  return Math.max(0.1, Math.min(4.0, zW, zH));
}
