import type { PageArrangement } from './page-arrangement';
import type { PageMovementSettings } from './page-movement';
import { resolveZoomFitZoom, type ZoomFitMode } from './zoom-fit';

export interface ZoomDialogValue {
  mode: 'custom' | 'fitWidth' | 'fitPage';
  customZoom?: number;
  arrangement: PageArrangement;
  pageMovement: PageMovementSettings;
}

export interface ZoomDialogResolveInput extends ZoomDialogValue {
  viewportWidth: number;
  viewportHeight: number;
  pageWidth: number;
  pageHeight: number;
  pageGap?: number;
}

export function resolveZoomDialogFitMode(value: ZoomDialogValue): ZoomFitMode {
  if (value.mode === 'fitWidth' || value.mode === 'fitPage') {
    return value.mode;
  }
  return 'none';
}

export function resolveZoomDialogZoom(input: ZoomDialogResolveInput): number {
  if (input.mode === 'fitWidth' || input.mode === 'fitPage') {
    return (
      resolveZoomFitZoom(input.mode, {
        containerWidth: input.viewportWidth,
        containerHeight: input.viewportHeight,
        pageWidth: input.pageWidth,
        pageHeight: input.pageHeight,
        arrangement: input.arrangement,
        pageGap: input.pageGap,
      }) ?? 1.0
    );
  }
  return Math.max(0.1, Math.min(5.0, input.customZoom ?? 1.0));
}
