export interface ZoomAnchor {
  kind: 'center' | 'point' | 'caret';
  x?: number;
  y?: number;
}

export const CENTER_ZOOM_ANCHOR: ZoomAnchor = { kind: 'center' };
