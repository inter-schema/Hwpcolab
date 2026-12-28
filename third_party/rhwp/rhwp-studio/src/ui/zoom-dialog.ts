import { ModalDialog } from './dialog';
import type { PageArrangement } from '../view/page-arrangement';
import type { PageMovementSettings } from '../view/page-movement';
import type { ZoomDialogValue } from '../view/zoom-dialog-state';

export interface ZoomDialogProps {
  currentZoom: number;
  fitZooms: { fitWidth: number; fitPage: number };
  arrangement: PageArrangement;
  pageMovement: PageMovementSettings;
  onConfirm: (value: ZoomDialogValue) => void;
}

export class ZoomDialog extends ModalDialog {
  private readonly props: ZoomDialogProps;

  constructor(props: ZoomDialogProps) {
    super('화면 확대', 360);
    this.props = props;
  }

  protected createBody(): HTMLElement {
    const body = document.createElement('div');
    body.style.padding = '14px 16px';
    return body;
  }

  protected onConfirm(): void {
    this.props.onConfirm({
      mode: 'custom',
      customZoom: this.props.currentZoom,
      arrangement: this.props.arrangement,
      pageMovement: this.props.pageMovement,
    });
  }
}
