import type { PageArrangement } from './page-arrangement';

export type PageMovementDirection = 'vertical' | 'horizontal';

export interface PageMovementSettings {
  direction: PageMovementDirection;
  wheelHorizontalInHorizontalMode: boolean;
}

export const DEFAULT_PAGE_MOVEMENT: PageMovementSettings = {
  direction: 'vertical',
  wheelHorizontalInHorizontalMode: true,
};

export function resolvePageViewSettings(
  arrangement?: PageArrangement,
  movement?: Partial<PageMovementSettings>,
): { arrangement: PageArrangement; movement: PageMovementSettings } {
  const resolvedArrangement: PageArrangement =
    arrangement && typeof arrangement === 'object' && 'kind' in arrangement
      ? arrangement
      : { kind: 'single' };
  const resolvedMovement: PageMovementSettings = {
    direction: movement?.direction === 'horizontal' ? 'horizontal' : 'vertical',
    wheelHorizontalInHorizontalMode:
      typeof movement?.wheelHorizontalInHorizontalMode === 'boolean'
        ? movement.wheelHorizontalInHorizontalMode
        : true,
  };
  return {
    arrangement: resolvedArrangement,
    movement: resolvedMovement,
  };
}
