import { ModalDialog } from './dialog';
import type { WasmBridge } from '@/core/wasm-bridge';
import type { EventBus } from '@/core/event-bus';
import type { CommandServices } from '@/command/types';

export interface TableRefContext {
  sec: number;
  ppi: number;
  ci: number;
}

export class TableCellPropsDialog extends ModalDialog {
  constructor(
    _wasm: WasmBridge,
    _eventBus: EventBus,
    _tableCtx: TableRefContext,
    _cellIndex: number,
    _initialTab: 'table' | 'cell' = 'cell',
    _services?: CommandServices,
  ) {
    super('표/셀 속성', 460);
  }

  protected createBody(): HTMLElement {
    const body = document.createElement('div');
    body.style.padding = '14px 16px';
    body.textContent = '표/셀 속성 설정';
    return body;
  }

  protected onConfirm(): void {
    // ModalDialog automatically calls hide()
  }
}
