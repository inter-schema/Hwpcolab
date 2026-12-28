import { ModalDialog } from './dialog';

export interface TableCreateOptions {
  treatAsChar?: boolean;
  widthMode?: string;
  [key: string]: unknown;
}

export class TableCreateDialog extends ModalDialog {
  public onApply?: (rows: number, cols: number, options?: TableCreateOptions) => void | Promise<void>;
  private rowsInput!: HTMLInputElement;
  private colsInput!: HTMLInputElement;

  constructor() {
    super('표 만들기', 320);
  }

  public override show(_anchorEl?: HTMLElement): void {
    super.show();
  }

  protected createBody(): HTMLElement {
    const body = document.createElement('div');
    body.style.padding = '12px 16px';
    body.style.display = 'flex';
    body.style.flexDirection = 'column';
    body.style.gap = '8px';

    const rowWrap = document.createElement('label');
    rowWrap.textContent = '줄 수: ';
    this.rowsInput = document.createElement('input');
    this.rowsInput.type = 'number';
    this.rowsInput.min = '1';
    this.rowsInput.max = '64';
    this.rowsInput.value = '3';
    rowWrap.appendChild(this.rowsInput);

    const colWrap = document.createElement('label');
    colWrap.textContent = '칸 수: ';
    this.colsInput = document.createElement('input');
    this.colsInput.type = 'number';
    this.colsInput.min = '1';
    this.colsInput.max = '32';
    this.colsInput.value = '3';
    colWrap.appendChild(this.colsInput);

    body.append(rowWrap, colWrap);
    return body;
  }

  protected onConfirm(): void {
    const rows = Math.max(1, parseInt(this.rowsInput?.value || '3', 10) || 3);
    const cols = Math.max(1, parseInt(this.colsInput?.value || '3', 10) || 3);
    void this.onApply?.(rows, cols);
  }
}
