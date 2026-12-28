import React, { useState } from "react";
import { useDocStore } from "../../store/useDocStore";
import { runtimeInvoke as invoke, isTauriEnv } from "../../core/runtimeInvoke";
import {
  FolderOpen,
  Save,
  Undo2,
  Redo2,
  Settings,
  Sidebar,
  ChevronLeft,
  Clock,
  MoreHorizontal,
  Scale,
  ArrowLeftRight,
  FilePlus2,
  BookMarked,
  Loader2,
} from "lucide-react";

export const HeaderToolbar: React.FC = () => {
  const {
    fileName,
    isDirty,
    isLoadingDocument,
    loadingMessage,
    canUndo,
    canRedo,
    undoHistoryBytes,
    redoHistoryBytes,
    sidebarOpen,
    sidebarDock,
    openDocument,
    openDocumentBytes,
    createBlankDocument,
    saveToOriginalFile,
    undoLastChange,
    redoLastChange,
    toggleSidebar,
    toggleSidebarDock,
    setSettingsModalOpen,
    setLicenseModalOpen,
    openMemoryModal,
    activeMemoryIds,
    setStatusNotice,
  } = useDocStore();

  const [sampleMenuOpen, setSampleMenuOpen] = useState(false);
  const undoAvailable = canUndo || undoHistoryBytes.length > 0;
  const redoAvailable = canRedo || redoHistoryBytes.length > 0;

  const handleOpen = async () => {
    try {
      if (isTauriEnv()) {
        const selected = await invoke<string | null>("pick_local_file", {
          extensions: ["hwp", "hwpx"],
        });
        if (selected) {
          await openDocument(selected);
        }
      } else {
        // Browser fallback: trigger hidden file input
        const fileInput = document.getElementById("header-hwp-file-input") as HTMLInputElement | null;
        fileInput?.click();
      }
    } catch (e: any) {
      setStatusNotice({ type: "error", message: `파일 열기 오류: ${e?.message || e}` });
    }
  };

  const handleSave = async () => {
    try {
      await saveToOriginalFile();
    } catch (e: any) {
      const msg = String(e?.message || e || "");
      if (msg.includes("E_SAVE_CANCELLED") || msg.includes("저장이 취소되었습니다")) {
        return;
      }
      setStatusNotice({ type: "error", message: `저장 실패: ${msg}` });
    }
  };

  return (
    <header
      id="top-studio-header"
      className="min-h-11 py-1 bg-white border-b border-slate-200 px-2.5 flex items-center justify-between gap-2 z-30 select-none shrink-0 flex-wrap"
    >
      {/* Hidden browser file input for non-Tauri open */}
      <input
        id="header-hwp-file-input"
        type="file"
        accept=".hwp,.hwpx"
        className="hidden"
        onChange={async (e) => {
          const input = e.target;
          const f = input.files?.[0];
          if (!f) return;
          try {
            const bytes = new Uint8Array(await f.arrayBuffer());
            await openDocumentBytes(bytes, f.name);
          } catch (err: any) {
            console.error("[HeaderToolbar] 파일 열기 실패:", err);
            setStatusNotice({ type: "error", message: `파일 열기에 실패했습니다: ${err?.message || err}` });
          } finally {
            input.value = "";
          }
        }}
      />

      {/* Left: < HWP 편집 [문서명] ... 🕒 히스토리 + 파일 조작 */}
      <div className="flex items-center gap-1.5 min-w-0">
        <button
          onClick={toggleSidebar}
          className="p-1 text-slate-600 hover:bg-slate-100 rounded transition-colors shrink-0"
          title="AI 협업 패널 열기/접기"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <span className="font-extrabold text-slate-900 text-sm tracking-tight whitespace-nowrap shrink-0">
          HWP 편집
        </span>

        <span
          id="header-doc-filename"
          data-testid="header-doc-name"
          className="text-xs text-slate-600 font-medium max-w-[120px] xl:max-w-[240px] truncate"
          title={fileName}
        >
          {fileName.replace(/\.(hwp|hwpx)$/i, "")}
        </span>

        {/* Sample / Quick Switcher Menu */}
        <div className="relative">
          <button
            id="header-more-doc-btn"
            onClick={() => setSampleMenuOpen((v) => !v)}
            className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded"
            title="샘플 문서 전환 및 새 문서 메뉴"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {sampleMenuOpen && (
            <div
              onMouseLeave={() => setSampleMenuOpen(false)}
              className="absolute left-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-xl py-1.5 min-w-[240px] z-50 text-xs"
            >
              <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase">
                샘플 문서 불러오기
              </div>
              <button
                id="load-sample-lesson-hwp"
                onClick={async () => {
                  setSampleMenuOpen(false);
                  await openDocument("samples/(날짜)(교시)(과목명)교수.학습과정안(이름).hwp");
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-slate-50 text-slate-700 flex items-center justify-between"
              >
                <span>📄 교수·학습 과정안 양식 (.hwp)</span>
              </button>
              <button
                id="load-sample-official-hwp"
                onClick={async () => {
                  setSampleMenuOpen(false);
                  await openDocument("samples/demo_official_report.hwp");
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-slate-50 text-slate-700 flex items-center justify-between"
              >
                <span>🏛️ 행정기관 공문서 샘플 (.hwp)</span>
              </button>
              <button
                id="load-sample-official-hwpx"
                onClick={async () => {
                  setSampleMenuOpen(false);
                  await openDocument("samples/demo_official_report.hwpx");
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-slate-50 text-slate-700 flex items-center justify-between"
              >
                <span>🏛️ 행정기관 공문서 샘플 (.hwpx)</span>
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                id="header-new-hwp-btn"
                onClick={async () => {
                  setSampleMenuOpen(false);
                  await createBlankDocument(false);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-slate-50 text-slate-700 flex items-center gap-1.5"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-indigo-600" />
                <span>새 빈 문서 (.hwp)</span>
              </button>
              <button
                id="header-new-hwpx-btn"
                onClick={async () => {
                  setSampleMenuOpen(false);
                  await createBlankDocument(true);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-slate-50 text-slate-700 flex items-center gap-1.5"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-teal-600" />
                <span>새 빈 문서 (.hwpx)</span>
              </button>
            </div>
          )}
        </div>

        <div
          data-testid="header-loading-status"
          className="flex items-center gap-1 text-xs text-slate-500 ml-1 whitespace-nowrap"
        >
          {isLoadingDocument ? (
            <>
              <Loader2
                data-testid="header-loading-spinner"
                className="w-3.5 h-3.5 animate-spin text-teal-600"
              />
              <span className="text-teal-700 font-medium">
                {loadingMessage || "파일 로드 중..."}
              </span>
            </>
          ) : (
            <>
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>{isDirty ? "수정됨 ●" : "저장됨"}</span>
            </>
          )}
        </div>

        <div className="h-4 w-px bg-slate-200 mx-1.5" />

        {/* File Open / Save / Undo / Redo quick buttons */}
        <button
          id="header-open-btn"
          onClick={handleOpen}
          className="flex items-center gap-1 text-xs px-2 py-1 rounded text-slate-700 hover:bg-slate-100 font-medium"
          title="로컬 HWP/HWPX 열기 (Ctrl+O)"
        >
          <FolderOpen className="w-3.5 h-3.5 text-slate-600" />
          <span>열기</span>
        </button>

        <button
          id="header-save-btn"
          onClick={handleSave}
          className={`flex items-center gap-1 text-xs px-2 py-1 rounded font-medium transition-colors ${
            isDirty
              ? "bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100"
              : "text-slate-500 hover:bg-slate-100"
          }`}
          title="스테이징 변경사항을 원본 파일에 저장 (Ctrl+S)"
        >
          <Save className="w-3.5 h-3.5" />
          <span>저장{isDirty ? "*" : ""}</span>
        </button>

        <button
          id="header-undo-btn"
          onClick={undoLastChange}
          disabled={!undoAvailable}
          className={`p-1 rounded transition-colors ${
            undoAvailable
              ? "text-slate-700 hover:bg-slate-100"
              : "text-slate-300 cursor-not-allowed"
          }`}
          title="AI/패치 변경 되돌리기 (Ctrl+Z)"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>

        <button
          id="header-redo-btn"
          onClick={redoLastChange}
          disabled={!redoAvailable}
          className={`p-1 rounded transition-colors ${
            redoAvailable
              ? "text-slate-700 hover:bg-slate-100"
              : "text-slate-300 cursor-not-allowed"
          }`}
          title="되돌린 변경 다시 실행 (Ctrl+Shift+Z)"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Right: Dock Switch + Icons + Profile */}
      <div className="flex items-center gap-1.5 shrink-0">

        <button
          id="header-dock-toggle-btn"
          onClick={toggleSidebarDock}
          className="flex items-center gap-1 text-[11px] px-2 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 whitespace-nowrap"
          title="AI 채팅 패널 위치 전환 (좌측 / 우측)"
        >
          <ArrowLeftRight className="w-3 h-3" />
          <span>AI 패널: {sidebarDock === "left" ? "좌측" : "우측"}</span>
        </button>

        <button
          id="header-sidebar-toggle-btn"
          onClick={toggleSidebar}
          className={`p-1.5 rounded transition-colors ${
            sidebarOpen ? "bg-teal-50 text-teal-800" : "text-slate-500 hover:bg-slate-100"
          }`}
          title="AI 사이드바 표시/숨기기 (Ctrl+B)"
        >
          <Sidebar className="w-4 h-4" />
        </button>

        <button
          id="header-writing-memory-btn"
          data-testid="header-writing-memory-btn"
          onClick={() => openMemoryModal("list")}
          className="flex items-center gap-1 text-[11px] px-2 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
          title="작성 선호사항 메모리 관리 및 다중 문서 학습"
        >
          <BookMarked className="w-3.5 h-3.5 text-teal-600" />
          <span>작성 선호사항</span>
          {activeMemoryIds.length > 0 && (
            <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-teal-100 text-teal-800">
              {activeMemoryIds.length}
            </span>
          )}
        </button>

        <button
          id="header-ai-settings-btn"
          onClick={() => setSettingsModalOpen(true)}
          className="p-1.5 text-slate-500 hover:bg-slate-100 rounded"
          title="AI 프로바이더(BAZE / Claude / OpenAI / Gemini / Ollama / 사용자 지정) 및 프라이버시 설정"
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          id="header-license-btn"
          data-testid="header-license-btn"
          onClick={() => setLicenseModalOpen(true)}
          className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 px-2 py-1 rounded transition-colors"
          title="GNU General Public License v3.0 라이선스 정보"
        >
          <Scale className="w-3.5 h-3.5 text-slate-500" />
          <span>GPL v3.0</span>
        </button>
      </div>
    </header>
  );
};
