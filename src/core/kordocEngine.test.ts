import { describe, it, expect, afterAll } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { spawn } from "node:child_process";

const EXTRACT_SCRIPT = path.resolve("resources/kordoc/scripts/kordoc_extract.cjs");
const EDIT_SCRIPT = path.resolve("resources/kordoc/scripts/kordoc_edit.cjs");
const SAMPLE_HWPX = path.resolve("samples/(날짜)(교시)(과목명)교수.학습과정안(이름).hwpx");
const SAMPLE_HWP = path.resolve("samples/demo_official_report.hwp");

function runNode(
  script: string,
  args: string[],
  stdin?: string
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, [script, ...args], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (d) => out.push(Buffer.from(d)));
    child.stderr.on("data", (d) => err.push(Buffer.from(d)));
    child.on("error", (e) => rejectPromise(e));
    child.on("close", (code) => {
      resolvePromise({
        code: code ?? 0,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      });
    });
    if (stdin !== undefined) child.stdin.write(stdin);
    child.stdin.end();
  });
}

async function runEdit(payload: any): Promise<{ code: number; json: any; stderr: string }> {
  const res = await runNode(EDIT_SCRIPT, [], JSON.stringify(payload));
  let json: any = null;
  try {
    json = JSON.parse(res.stdout.trim());
  } catch {
    json = { raw_stdout: res.stdout };
  }
  return { code: res.code, json, stderr: res.stderr };
}

describe("Kordoc engine adapter (kordoc_extract / kordoc_edit)", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "kordoc-engine-test-"));

  afterAll(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });

  it("extracts markdown and inspect tables through Kordoc on a real HWPX sample", async () => {
    const mdRes = await runNode(EXTRACT_SCRIPT, ["--format", "markdown", SAMPLE_HWPX]);
    expect(mdRes.code).toBe(0);
    expect(mdRes.stdout).toContain("교수.학습 과정안");
    expect(mdRes.stdout).toContain("샘플교사");

    const inspectRes = await runNode(EXTRACT_SCRIPT, ["--inspect", "--with-cell-text", SAMPLE_HWPX]);
    expect(inspectRes.code).toBe(0);
    const inspect = JSON.parse(inspectRes.stdout);
    expect(inspect.engine).toBe("kordoc");
    expect(inspect.fileType).toBe("hwpx");
    expect(inspect.tableCount).toBe(1);
    expect(inspect.tables).toHaveLength(1);
    expect(inspect.tables[0].rowCount).toBe(10);
    expect(inspect.tables[0].colCount).toBe(4);
    expect(inspect.tables[0].cells.some((c: any) => c.text === "샘플교사")).toBe(true);
  });

  it("applies cell text and find/replace edits through Kordoc's native patch path", async () => {
    const testFile = path.join(tempDir, "native_edit.hwpx");
    fs.copyFileSync(SAMPLE_HWPX, testFile);

    const edit = await runEdit({
      path: testFile,
      output: testFile,
      operations: [
        { type: "set_cell_text", table: 0, row: 1, col: 3, text: "홍길동" },
        { type: "replace_text", find: "소수의 곱셈과 나눗셈", replace: "분수의 곱셈" },
      ],
    });

    expect(edit.code).toBe(0);
    expect(edit.json.ok).toBe(true);
    expect(edit.json.ops_applied).toBe(2);
    expect(edit.json.results.every((r: any) => r.engine === "kordoc")).toBe(true);

    const mdRes = await runNode(EXTRACT_SCRIPT, ["--format", "markdown", testFile]);
    expect(mdRes.stdout).toContain("홍길동");
    expect(mdRes.stdout).toContain("분수의 곱셈");
    expect(mdRes.stdout).not.toContain("샘플교사");
  });

  it("delegates granular ops Kordoc cannot express to the compatibility module", async () => {
    const testFile = path.join(tempDir, "nested.hwpx");
    fs.copyFileSync(SAMPLE_HWPX, testFile);

    const edit = await runEdit({
      path: testFile,
      output: testFile,
      operations: [
        {
          type: "insert_nested_table",
          table: 0,
          row: 8,
          col: 1,
          rows: 2,
          cols: 2,
          data: [
            ["세부과정A", "시간"],
            ["단계1", "10분"],
          ],
          headerRow: true,
          widthMode: "fit_cell",
        },
      ],
    });
    expect(edit.code).toBe(0);
    expect(edit.json.ok).toBe(true);
    expect(edit.json.results[0].engine).toBe("kordoc+xml-compat");

    const inspect = await runEdit({ path: testFile, inspect: "cells" });
    expect(inspect.code).toBe(0);
    expect(inspect.json.tables).toHaveLength(2);
    expect(inspect.json.tables[1].rows).toBe(2);
    expect(inspect.json.tables[1].cells.some((c: any) => c.text === "세부과정A")).toBe(true);
  });

  it("edits legacy HWP text via Kordoc patchHwp", async () => {
    const testFile = path.join(tempDir, "legacy.hwp");
    fs.copyFileSync(SAMPLE_HWP, testFile);

    const edit = await runEdit({
      path: testFile,
      output: testFile,
      operations: [{ type: "replace_text", query: "공공기관", replacement: "민간기관" }],
    });
    expect(edit.code).toBe(0);
    expect(edit.json.ok).toBe(true);
    expect(edit.json.results[0].engine).toBe("kordoc");

    const mdRes = await runNode(EXTRACT_SCRIPT, ["--format", "markdown", testFile]);
    expect(mdRes.code).toBe(0);
    expect(mdRes.stdout).toContain("민간기관");
  });

  it("creates blank .hwpx (Kordoc) and .hwp (template) documents", async () => {
    const hwpxPath = path.join(tempDir, "blank.hwpx");
    const hwpxRes = await runEdit({
      path: hwpxPath,
      operations: [{ type: "setup_document", page_size: "a4", orientation: "portrait", margin_mm: 20 }],
    });
    expect(hwpxRes.code).toBe(0);
    expect(hwpxRes.json.ok).toBe(true);
    const hwpxBytes = fs.readFileSync(hwpxPath);
    expect(hwpxBytes[0]).toBe(0x50);
    expect(hwpxBytes[1]).toBe(0x4b);

    const hwpPath = path.join(tempDir, "blank.hwp");
    const hwpRes = await runEdit({
      path: hwpPath,
      operations: [{ type: "setup_document", page_size: "a4", orientation: "portrait", margin_mm: 20 }],
    });
    expect(hwpRes.code).toBe(0);
    expect(hwpRes.json.ok).toBe(true);
    const hwpBytes = fs.readFileSync(hwpPath);
    expect(hwpBytes[0]).toBe(0xd0);
    expect(hwpBytes[1]).toBe(0xcf);
  });
});
