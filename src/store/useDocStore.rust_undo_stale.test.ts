import { describe, it, expect, vi, beforeEach } from "vitest";
import { useDocStore } from "./useDocStore.ts";
import * as runtimeInvokeModule from "../core/runtimeInvoke.ts";
import { hopBridge } from "../core/hopBridge.ts";

describe("Rust Engine Backend, Disk Undo/Redo & E_STALE_REVISION Verification", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(hopBridge, "loadDocumentIntoHop").mockResolvedValue(undefined);
    useDocStore.setState({
      engineBackend: "rust",
      sessionId: "session_test_1",
      revision: 0,
      canUndo: false,
      canRedo: false,
      stagingPath: "mock/doc.hwpx",
      isHwpx: true,
      fileBytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
      tablesMeta: [],
      pendingDiffs: [],
      undoHistoryBytes: [],
      redoHistoryBytes: [],
    });
  });

  it("defaults engineBackend to 'rust' and routes edits through apply_unified_ops first", async () => {
    expect(useDocStore.getState().engineBackend).toBe("rust");

    const invokedCmds: string[] = [];
    vi.spyOn(runtimeInvokeModule, "runtimeInvoke").mockImplementation(async (cmd: string) => {
      invokedCmds.push(cmd);
      if (cmd === "apply_unified_ops") {
        return {
          ok: true,
          engine: "rust",
          revision: 1,
          stdout_json: { operationsApplied: 1 },
          stderr: "",
        };
      }
      if (cmd === "read_file_bytes") {
        return [0x50, 0x4b, 0x03, 0x04, 0x01];
      }
      if (cmd === "extract_markdown") {
        return "# Updated Markdown";
      }
      if (cmd === "inspect_document") {
        return { fileType: "hwpx", tables: [] };
      }
      return null;
    });

    await useDocStore.getState().applyHumanParagraphEdit(0, 0, "기존 문단", "새로운 문단");

    expect(invokedCmds).toContain("apply_unified_ops");
    expect(invokedCmds).not.toContain("execute_claw_ops");
    expect(useDocStore.getState().revision).toBe(1);
    expect(useDocStore.getState().canUndo).toBe(true);
  });

  it("falls back to execute_claw_ops automatically if apply_unified_ops fails", async () => {
    const invokedCmds: string[] = [];
    vi.spyOn(runtimeInvokeModule, "runtimeInvoke").mockImplementation(async (cmd: string) => {
      invokedCmds.push(cmd);
      if (cmd === "apply_unified_ops") {
        throw new Error("Rust engine simulated fallback trigger");
      }
      if (cmd === "execute_claw_ops") {
        return {
          ok: true,
          stdout_json: { operationsApplied: 1 },
          stderr: "",
        };
      }
      if (cmd === "read_file_bytes") {
        return [0x50, 0x4b, 0x03, 0x04, 0x02];
      }
      if (cmd === "extract_markdown") {
        return "# Fallback Markdown";
      }
      if (cmd === "inspect_document") {
        return { fileType: "hwpx", tables: [] };
      }
      return null;
    });

    await useDocStore.getState().applyHumanParagraphEdit(0, 0, "기존 문단", "폴백 문단");

    expect(invokedCmds).toContain("apply_unified_ops");
    expect(invokedCmds).toContain("execute_claw_ops");
    expect(useDocStore.getState().revision).toBe(1);
  });

  it("executes disk-backed undo_document_session and redo_document_session", async () => {
    useDocStore.setState({
      sessionId: "session_undo_1",
      revision: 2,
      canUndo: true,
      canRedo: false,
    });

    vi.spyOn(runtimeInvokeModule, "runtimeInvoke").mockImplementation(async (cmd: string) => {
      if (cmd === "undo_document_session") {
        return {
          session_id: "session_undo_1",
          revision: 1,
          can_undo: true,
          can_redo: true,
          bytes: [0x50, 0x4b, 0x01],
        };
      }
      if (cmd === "redo_document_session") {
        return {
          session_id: "session_undo_1",
          revision: 2,
          can_undo: true,
          can_redo: false,
          bytes: [0x50, 0x4b, 0x02],
        };
      }
      if (cmd === "extract_markdown") return "# Rev Markdown";
      if (cmd === "inspect_document") return { fileType: "hwpx", tables: [] };
      return null;
    });

    await useDocStore.getState().undoLastChange();
    expect(useDocStore.getState().revision).toBe(1);
    expect(useDocStore.getState().canUndo).toBe(true);
    expect(useDocStore.getState().canRedo).toBe(true);
    expect(Array.from(useDocStore.getState().fileBytes || [])).toEqual([0x50, 0x4b, 0x01]);

    await useDocStore.getState().redoLastChange();
    expect(useDocStore.getState().revision).toBe(2);
    expect(useDocStore.getState().canUndo).toBe(true);
    expect(useDocStore.getState().canRedo).toBe(false);
    expect(Array.from(useDocStore.getState().fileBytes || [])).toEqual([0x50, 0x4b, 0x02]);
  });

  it("blocks stale DiffItem acceptance with E_STALE_REVISION when revision has advanced", async () => {
    // Propose diff at revision 0
    await useDocStore.getState().addProposedDiffs([
      {
        id: "diff_stale_1",
        status: "pending",
        scope: "paragraph",
        title: "문단 1 수정",
        beforeText: "A",
        afterText: "B",
        unifiedOps: [{ type: "replace_body_text", find: "A", replace: "B" }],
      },
    ]);

    expect(useDocStore.getState().pendingDiffs[0].baseRevision).toBe(0);

    // Simulate document advancing to revision 1 due to another edit
    useDocStore.setState({ revision: 1 });

    await expect(useDocStore.getState().acceptDiffItem("diff_stale_1")).rejects.toThrow(
      /E_STALE_REVISION/
    );
  });
});
