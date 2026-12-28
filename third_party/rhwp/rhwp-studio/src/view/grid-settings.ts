export type GridPattern = 'dots' | 'horizontal' | 'vertical' | 'both';
export type GridLayer = 'behindText' | 'inFrontOfText';
export type GridSnapMode = 'free' | 'magnetic' | 'gridOnly';
export type GridOrigin = 'page' | 'paper';

export interface GridOffsetMm {
  x: number;
  y: number;
}

export interface GridViewSettings {
  visible: boolean;
  pattern: GridPattern;
  layer: GridLayer;
  snapMode: GridSnapMode;
  horizontalMm: number;
  verticalMm: number;
  origin: GridOrigin;
  offsetXmm: number;
  offsetYmm: number;
}

let currentGridSettings: GridViewSettings = {
  visible: false,
  pattern: 'dots',
  layer: 'behindText',
  snapMode: 'free',
  horizontalMm: 5,
  verticalMm: 5,
  origin: 'page',
  offsetXmm: 0,
  offsetYmm: 0,
};

export function normalizeGridSettings(partial: Partial<GridViewSettings>): GridViewSettings {
  return {
    visible: Boolean(partial.visible ?? currentGridSettings.visible),
    pattern: partial.pattern ?? currentGridSettings.pattern,
    layer: partial.layer ?? currentGridSettings.layer,
    snapMode: partial.snapMode ?? currentGridSettings.snapMode,
    horizontalMm: Number.isFinite(partial.horizontalMm) ? Number(partial.horizontalMm) : 5,
    verticalMm: Number.isFinite(partial.verticalMm) ? Number(partial.verticalMm) : 5,
    origin: partial.origin === 'paper' ? 'paper' : 'page',
    offsetXmm: Number.isFinite(partial.offsetXmm) ? Number(partial.offsetXmm) : 0,
    offsetYmm: Number.isFinite(partial.offsetYmm) ? Number(partial.offsetYmm) : 0,
  };
}

export function getGridViewSettings(): GridViewSettings {
  return { ...currentGridSettings };
}

export function setGridViewSettings(next: Partial<GridViewSettings>): GridViewSettings {
  currentGridSettings = normalizeGridSettings(next);
  return getGridViewSettings();
}

export function toggleGridVisibility(): GridViewSettings {
  currentGridSettings = {
    ...currentGridSettings,
    visible: !currentGridSettings.visible,
  };
  return getGridViewSettings();
}

export function convertGridOffsetForOrigin(
  offset: GridOffsetMm,
  fromOrigin: GridOrigin,
  toOrigin: GridOrigin,
  bases: Record<GridOrigin, GridOffsetMm>,
): GridOffsetMm {
  if (fromOrigin === toOrigin) return offset;
  const fromBase = bases[fromOrigin] ?? { x: 0, y: 0 };
  const toBase = bases[toOrigin] ?? { x: 0, y: 0 };
  return {
    x: Math.round((offset.x + fromBase.x - toBase.x) * 100) / 100,
    y: Math.round((offset.y + fromBase.y - toBase.y) * 100) / 100,
  };
}
