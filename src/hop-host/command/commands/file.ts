import * as upstreamCommandsModule from '@/upstream/commands';
import type { CommandDef, CommandServices } from '@/upstream/commands';
import type { DesktopBridgeApi } from '@/core/tauri-bridge';
import { openPrintDialog } from '@/ui/print-dialog';
import { openRecentDocumentsDialog } from '@/ui/recent-documents-dialog';
import { replaceUpstreamCommands } from '../replace-upstream-commands';
import { isTauriEnv, runtimeInvoke } from '../../../core/runtimeInvoke';

const upstreamFileCommands = upstreamCommandsModule.fileCommands;

type DesktopFileBridge = Pick<
  DesktopBridgeApi,
  | 'openDocumentFromDialog'
  | 'createNewWindow'
  | 'saveDocumentFromCommand'
  | 'saveDocumentAsFromCommand'
  | 'exportPdfFromCommand'
  | 'printCurrentWebview'
>;

type DesktopRecentBridge = Pick<
  DesktopBridgeApi,
  | 'openDocumentByPath'
  | 'listRecentDocuments'
  | 'clearRecentDocuments'
>;

const upstreamById = new Map(upstreamFileCommands.map((command) => [command.id, command]));
// HOP owns save format choices and PDF export through native paths. Browser-only
// commands must be reviewed explicitly instead of arriving through group merge.
const browserOnlyFileCommands = new Set([
  'file:save-as-hwp',
  'file:save-as-hwpx',
  'file:print-to-pdf',
  'file:export-html',
  'file:export-doc',
]);
const adoptedUpstreamCommands = upstreamFileCommands.filter(
  (command) => !browserOnlyFileCommands.has(command.id),
);

function desktopBridge(wasm: unknown): DesktopFileBridge | null {
  if (!wasm || typeof wasm !== 'object') return null;
  const candidate = wasm as Partial<DesktopFileBridge>;
  return typeof candidate.openDocumentFromDialog === 'function'
    && typeof candidate.createNewWindow === 'function'
    && typeof candidate.saveDocumentFromCommand === 'function'
    && typeof candidate.saveDocumentAsFromCommand === 'function'
    && typeof candidate.exportPdfFromCommand === 'function'
    && typeof candidate.printCurrentWebview === 'function'
    ? candidate as DesktopFileBridge
    : null;
}

function recentBridge(wasm: unknown): DesktopRecentBridge | null {
  if (!wasm || typeof wasm !== 'object') return null;
  const candidate = wasm as Partial<DesktopRecentBridge>;
  return typeof candidate.openDocumentByPath === 'function'
    && typeof candidate.listRecentDocuments === 'function'
    && typeof candidate.clearRecentDocuments === 'function'
    ? candidate as DesktopRecentBridge
    : null;
}

function upstream(id: string): CommandDef {
  const command = upstreamById.get(id);
  if (!command) throw new Error(`Upstream file command is missing: ${id}`);
  return command;
}

function withDesktopOverride(id: string, execute: CommandDef['execute']): CommandDef {
  return {
    ...upstream(id),
    execute,
  };
}

function emitStatus(services: CommandServices, message: string): void {
  services.eventBus.emit('desktop-status', message);
}

async function notifyInline(
  services: CommandServices,
  type: 'info' | 'success' | 'error',
  message: string,
): Promise<void> {
  emitStatus(services, message);
  try {
    const { useDocStore } = await import('../../../store/useDocStore');
    useDocStore.getState().setStatusNotice?.({ type, message });
  } catch {
    // Store unavailable in standalone unit harness
  }
}

function reportCommandError(services: CommandServices, action: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('E_SAVE_CANCELLED') || message.includes('저장이 취소')) {
    emitStatus(services, '저장이 취소되었습니다');
    return;
  }
  emitStatus(services, `${action} 실패: ${message}`);
  if (isTauriEnv()) {
    void notifyInline(services, 'error', `${action} 실패: ${message}`);
    return;
  }
  if (typeof alert === 'function') {
    alert(`${action}에 실패했습니다:\n${message}`);
  }
}

async function runDesktopAction(
  services: CommandServices,
  action: string,
  operation: () => Promise<unknown>,
): Promise<void> {
  try {
    await operation();
  } catch (error) {
    reportCommandError(services, action, error);
  }
}

const desktopCommands = new Map<string, CommandDef>([
  ['file:open', withDesktopOverride('file:open', async (services) => {
    const desktop = desktopBridge(services.wasm);
    if (desktop) {
      await runDesktopAction(services, '파일 열기', async () => {
        const payload = await desktop.openDocumentFromDialog();
        if (payload) services.eventBus.emit('desktop-document-loaded', payload);
      });
      return;
    }

    if (isTauriEnv()) {
      await runDesktopAction(services, '파일 열기', async () => {
        if (typeof upstreamCommandsModule.confirmSaveBeforeReplacingDocument === 'function') {
          if (!await upstreamCommandsModule.confirmSaveBeforeReplacingDocument(services)) return;
        }
        const selected = await runtimeInvoke<string | null>('pick_local_file', {
          extensions: ['hwp', 'hwpx'],
        });
        if (selected) {
          const { useDocStore } = await import('../../../store/useDocStore');
          await useDocStore.getState().openDocument(selected);
        }
      });
      return;
    }

    return upstream('file:open').execute(services);
  })],
  ['file:open-recent', withDesktopOverride('file:open-recent', async (services) => {
    const desktop = recentBridge(services.wasm);
    if (!desktop) return upstream('file:open-recent').execute(services);

    await runDesktopAction(services, '최근 문서 열기', async () => {
      const documents = await desktop.listRecentDocuments();
      if (documents.length === 0) {
        emitStatus(services, '최근 문서가 없습니다');
        if (isTauriEnv()) {
          await notifyInline(services, 'info', '최근 문서가 없습니다.');
        } else if (typeof alert === 'function') {
          alert('최근 문서가 없습니다.');
        }
        return;
      }

      const selected = await openRecentDocumentsDialog(documents, {
        clearRecentDocuments: () => desktop.clearRecentDocuments(),
      });
      if (!selected) {
        emitStatus(services, '최근 문서 목록을 닫았습니다');
        return;
      }

      emitStatus(services, '파일 로딩 중...');
      const payload = await desktop.openDocumentByPath(selected.path);
      if (payload) services.eventBus.emit('desktop-document-loaded', payload);
    });
  })],
  ['file:clear-recent', withDesktopOverride('file:clear-recent', async (services) => {
    const desktop = recentBridge(services.wasm);
    if (!desktop) return upstream('file:clear-recent').execute(services);

    await runDesktopAction(services, '최근 문서 지우기', async () => {
      await desktop.clearRecentDocuments();
      emitStatus(services, '최근 문서를 지웠습니다');
    });
  })],
  ['file:save', withDesktopOverride('file:save', async (services) => {
    const desktop = desktopBridge(services.wasm);
    if (desktop) {
      await runDesktopAction(services, '저장', async () => {
        emitStatus(services, '저장 중...');
        const result = await desktop.saveDocumentFromCommand();
        if (result) {
          services.eventBus.emit('desktop-document-saved', result);
          emitStatus(services, '저장 완료');
        }
      });
      return;
    }

    if (isTauriEnv()) {
      await runDesktopAction(services, '저장', async () => {
        emitStatus(services, '저장 중...');
        const { useDocStore } = await import('../../../store/useDocStore');
        await useDocStore.getState().saveToOriginalFile();
        emitStatus(services, '저장 완료');
      });
      return;
    }

    return upstream('file:save').execute(services);
  })],
  ['file:save-as', withDesktopOverride('file:save-as', async (services) => {
    const desktop = desktopBridge(services.wasm);
    if (desktop) {
      await runDesktopAction(services, '다른 이름으로 저장', async () => {
        emitStatus(services, '다른 이름으로 저장 중...');
        const result = await desktop.saveDocumentAsFromCommand();
        if (result) {
          services.eventBus.emit('desktop-document-saved', result);
          emitStatus(services, '저장 완료');
        }
      });
      return;
    }

    if (isTauriEnv()) {
      await runDesktopAction(services, '다른 이름으로 저장', async () => {
        emitStatus(services, '다른 이름으로 저장 중...');
        const { useDocStore } = await import('../../../store/useDocStore');
        await useDocStore.getState().saveAsNewFile();
        emitStatus(services, '저장 완료');
      });
      return;
    }

    return upstream('file:save-as').execute(services);
  })],
  ['file:print', withDesktopOverride('file:print', async (services) => {
    const statusEl = document.getElementById('sb-message');
    const previousStatus = statusEl?.textContent || '';
    const desktop = desktopBridge(services.wasm);

    try {
      await openPrintDialog(services.wasm, {
        onStatus: (message) => {
          if (statusEl) statusEl.textContent = message;
          emitStatus(services, message);
        },
        print: desktop ? () => desktop.printCurrentWebview() : undefined,
      });
      if (statusEl) statusEl.textContent = previousStatus;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (statusEl) statusEl.textContent = `인쇄 실패: ${message}`;
      if (isTauriEnv()) {
        await notifyInline(services, 'error', `인쇄 실패: ${message}`);
      } else if (typeof alert === 'function') {
        alert(`인쇄에 실패했습니다:\n${message}`);
      }
    }
  })],
]);

const hopOnlyCommands: CommandDef[] = [
  {
    id: 'file:new-window',
    label: '새 창',
    shortcutLabel: 'Ctrl+Shift+N',
    async execute(services) {
      const desktop = desktopBridge(services.wasm);
      if (!desktop) {
        window.open(window.location.href, '_blank');
        return;
      }
      await runDesktopAction(services, '새 창 열기', () => desktop.createNewWindow());
    },
  },
  {
    id: 'file:export-pdf',
    label: 'PDF 내보내기',
    canExecute: (ctx) => ctx.hasDocument,
    async execute(services) {
      const desktop = desktopBridge(services.wasm);
      if (!desktop) {
        if (isTauriEnv()) {
          await notifyInline(services, 'info', 'PDF 내보내기는 HOP 데스크톱 앱에서 지원합니다.');
        } else if (typeof alert === 'function') {
          alert('PDF 내보내기는 HOP 데스크톱 앱에서 지원합니다.');
        }
        return;
      }

      await runDesktopAction(services, 'PDF 내보내기', async () => {
        emitStatus(services, 'PDF 내보내기 중...');
        const jobId = await desktop.exportPdfFromCommand();
        if (jobId) emitStatus(services, 'PDF 내보내기 완료');
      });
    },
  },
];

export const fileCommands: CommandDef[] = [
  ...replaceUpstreamCommands(adoptedUpstreamCommands, [...desktopCommands.values()]),
  ...hopOnlyCommands,
];
