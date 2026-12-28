import { ModalDialog } from './dialog';

export type TableInsertRowColumnMode = 'row-above' | 'row-below' | 'col-left' | 'col-right';
export type TableDeleteRowColumnMode = 'row' | 'column';

export class TableInsertRowColumnDialog extends ModalDialog {
  public onApply?: (payload: { mode: TableInsertRowColumnMode; count: number }) => void;

  constructor() {
    super('줄/칸 추가하기', 320);
  }

  protected createBody(): HTMLElement {
    const body = document.createElement('div');
    body.style.padding = '12px 16px';
    return body;
  }

  protected onConfirm(): void {
    this.onApply?.({ mode: 'row-below', count: 1 });
  }
}

export class TableDeleteRowColumnDialog extends ModalDialog {
  public onApply?: (payload: { mode: TableDeleteRowColumnMode }) => void;

  constructor() {
    super('줄/칸 지우기', 320);
  }

  protected createBody(): HTMLElement {
    const body = document.createElement('div');
    body.style.padding = '12px 16px';
    return body;
  }

  protected onConfirm(): void {
    this.onApply?.({ mode: 'row' });
  }
}
