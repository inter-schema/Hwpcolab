import type { PageArrangement } from './page-arrangement';
import type { PageMovementSettings } from './page-movement';
import type { ZoomFitMode } from './zoom-fit';
import type { ZoomAnchor } from './zoom-anchor';

export interface PageViewSettingsChange {
  arrangement: PageArrangement;
  pageMovement: PageMovementSettings;
  zoom: {
    value: number;
    fitMode: ZoomFitMode;
    anchor: ZoomAnchor;
  };
}
