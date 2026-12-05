import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { spawn } from "node:child_process";
import { OpTranslator } from "./src/core/opTranslator";
import { createHopOverrides } from "./hop-overrides";

interface DevSession {
  id: string;
  sessionDir: string;
  stagingPath: string;
  originalPath: string | null;
  fileName: string;
  isHwpx: boolean;
  revision: number;
  maxRevision: number;
}

const devSessions = new Map<string, DevSession>();
const inMemorySecrets = new Map<string, string>();
let currentEngineBackend: "rust" | "node" | "shadow" = "rust";

function getStagingBaseDir(): string {
  const dir = path.join(os.tmpdir(), "hop-claw-staging");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getMemoryBaseDir(): string {
  const dir = path.join(os.homedir(), ".hop-claw", "memories");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function runClawScript(
  scriptName: string,
  args: string[] = [],
  stdinJson?: string
): Promise<{ code: number; stdout: string; stderr: string }> {
  const scriptPath = path.resolve(process.cwd(), "resources", "claw-hwp", "scripts", scriptName);
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn("node", [scriptPath, ...args], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];

    child.stdout.on("data", (d) => stdoutChunks.push(Buffer.from(d)));
    child.stderr.on("data", (d) => stderrChunks.push(Buffer.from(d)));
    child.on("error", (err) => rejectPromise(err));
    child.on("close", (code) => {
      resolvePromise({
        code: code ?? 0,
        stdout: Buffer.concat(stdoutChunks).toString("utf8").trim(),
        stderr: Buffer.concat(stderrChunks).toString("utf8").trim(),
      });
    });

    if (stdinJson !== undefined) {
      child.stdin.write(stdinJson);
    }
    child.stdin.end();
  });
}

function commitSessionSnapshot(sessionId: string | null | undefined, stagingPath: string): number {
  let session = sessionId ? devSessions.get(sessionId) : undefined;
  if (!session) {
    for (const s of devSessions.values()) {
      if (s.stagingPath === stagingPath) {
        session = s;
        break;
      }
    }
  }
  if (!session) return 0;

  for (let r = session.revision + 1; r <= session.maxRevision; r++) {
    const staleSnap = path.join(session.sessionDir, `rev_${r}.bin`);
    if (fs.existsSync(staleSnap)) {
      fs.rmSync(staleSnap, { force: true });
    }
  }
  session.revision += 1;
  session.maxRevision = session.revision;
  const snapPath = path.join(session.sessionDir, `rev_${session.revision}.bin`);
  if (fs.existsSync(session.stagingPath)) {
    fs.copyFileSync(session.stagingPath, snapPath);
  }
  return session.revision;
}

function hopClawDevBridgePlugin(): Plugin {
  return {
    name: "hop-claw-dev-bridge",
    configureServer(server) {
      // Serve bundled fonts at /fonts/*
      server.middlewares.use("/fonts", (req, res, next) => {
        const rel = decodeURIComponent((req.url || "").split("?")[0]).replace(/^\/+/, "");
        const fontPath = path.resolve(process.cwd(), "assets", "fonts", rel);
        if (fs.existsSync(fontPath) && fs.statSync(fontPath).isFile()) {
          res.setHeader("Content-Type", "font/woff2");
          res.setHeader("Access-Control-Allow-Origin", "*");
          fs.createReadStream(fontPath).pipe(res);
          return;
        }
        next();
      });

      // Local IPC bridge at /__hop_claw_api/:cmd
      server.middlewares.use("/__hop_claw_api", (req, res) => {
        const cmd = decodeURIComponent((req.url || "").replace(/^\/+/, "").split("?")[0]);
        const bodyChunks: Buffer[] = [];
        req.on("data", (chunk) => bodyChunks.push(Buffer.from(chunk)));
        req.on("end", async () => {
          res.setHeader("Content-Type", "application/json");
          try {
            const rawBody = Buffer.concat(bodyChunks).toString("utf8");
            const args = rawBody ? JSON.parse(rawBody) : {};
            const result = await handleBridgeCommand(cmd, args);
            res.statusCode = 200;
            res.end(JSON.stringify({ result }));
          } catch (err: any) {
            res.statusCode = 200;
            res.end(JSON.stringify({ __hop_error: err?.message || String(err) }));
          }
        });
      });
    },
    writeBundle(outputOptions) {
      const fontsSrc = path.resolve(process.cwd(), "assets", "fonts");
      const outDir = outputOptions.dir || path.resolve(process.cwd(), "dist");
      const fontsDest = path.join(outDir, "fonts");
      if (fs.existsSync(fontsSrc)) {
        fs.mkdirSync(fontsDest, { recursive: true });
        for (const entry of fs.readdirSync(fontsSrc)) {
          if (/\.(woff2?|ttf|otf)$/i.test(entry)) {
            fs.copyFileSync(path.join(fontsSrc, entry), path.join(fontsDest, entry));
          }
        }
      }
    },
  };
}

async function handleBridgeCommand(cmd: string, args: Record<string, any>): Promise<any> {
  switch (cmd) {
    case "get_startup_file":
      return process.env.HOP_CLAW_STARTUP_FILE || null;

    case "get_engine_backend":
      return currentEngineBackend;

    case "set_engine_backend": {
      const mode = String(args.backend || "rust").toLowerCase();
      if (mode === "rust" || mode === "node" || mode === "shadow") {
        currentEngineBackend = mode;
      }
      return currentEngineBackend;
    }

    case "create_blank_session": {
      const isHwpx =
        typeof args.isHwpx === "boolean"
          ? args.isHwpx
          : String(args.extension || "hwpx").toLowerCase() === "hwpx";
      const ext = isHwpx ? "hwpx" : "hwp";
      const id = `session_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const sessionDir = path.join(getStagingBaseDir(), id);
      fs.mkdirSync(sessionDir, { recursive: true });
      const fileName = `새_문서.${ext}`;
      const stagingPath = path.join(sessionDir, fileName);

      const templatePath = path.resolve(process.cwd(), "assets", "templates", `blank.${ext}`);
      let bytes: Buffer = Buffer.alloc(0);
      if (fs.existsSync(templatePath)) {
        fs.copyFileSync(templatePath, stagingPath);
        bytes = fs.readFileSync(stagingPath);
        fs.copyFileSync(stagingPath, path.join(sessionDir, "rev_0.bin"));
      }

      devSessions.set(id, {
        id,
        sessionDir,
        stagingPath,
        originalPath: null,
        fileName,
        isHwpx,
        revision: 0,
        maxRevision: 0,
      });

      return {
        session_id: id,
        revision: 0,
        staging_path: stagingPath,
        original_path: null,
        file_name: fileName,
        is_hwpx: isHwpx,
        bytes: Array.from(bytes),
      };
    }

    case "open_document_session": {
      const sourcePath = String(args.filePath || args.file_path || args.sourcePath || "");
      if (!sourcePath || !fs.existsSync(sourcePath)) {
        throw new Error(`파일을 찾을 수 없습니다: ${sourcePath}`);
      }
      const bytes = fs.readFileSync(sourcePath);
      const isHwpx =
        sourcePath.toLowerCase().endsWith(".hwpx") ||
        (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b);
      const id = `session_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const sessionDir = path.join(getStagingBaseDir(), id);
      fs.mkdirSync(sessionDir, { recursive: true });
      const fileName = path.basename(sourcePath);
      const stagingPath = path.join(sessionDir, fileName);
      fs.writeFileSync(stagingPath, bytes);
      fs.writeFileSync(path.join(sessionDir, "rev_0.bin"), bytes);

      devSessions.set(id, {
        id,
        sessionDir,
        stagingPath,
        originalPath: sourcePath,
        fileName,
        isHwpx,
        revision: 0,
        maxRevision: 0,
      });

      return {
        session_id: id,
        revision: 0,
        staging_path: stagingPath,
        original_path: sourcePath,
        file_name: fileName,
        is_hwpx: isHwpx,
        bytes: Array.from(bytes),
      };
    }

    case "undo_document_session": {
      const sessionId = String(args.sessionId || "");
      const session = devSessions.get(sessionId);
      if (!session) throw new Error(`세션을 찾을 수 없습니다: ${sessionId}`);
      if (session.revision === 0) throw new Error("더 이상 실행 취소할 내역이 없습니다.");
      const prevRev = session.revision - 1;
      const snapPath = path.join(session.sessionDir, `rev_${prevRev}.bin`);
      if (!fs.existsSync(snapPath)) throw new Error(`리비전 스냅샷이 없습니다: rev_${prevRev}`);
      fs.copyFileSync(snapPath, session.stagingPath);
      session.revision = prevRev;
      const bytes = fs.readFileSync(session.stagingPath);
      return {
        session_id: session.id,
        revision: session.revision,
        can_undo: session.revision > 0,
        can_redo: session.revision < session.maxRevision,
        bytes: Array.from(bytes),
      };
    }

    case "redo_document_session": {
      const sessionId = String(args.sessionId || "");
      const session = devSessions.get(sessionId);
      if (!session) throw new Error(`세션을 찾을 수 없습니다: ${sessionId}`);
      if (session.revision >= session.maxRevision) {
        throw new Error("더 이상 다시 실행할 내역이 없습니다.");
      }
      const nextRev = session.revision + 1;
      const snapPath = path.join(session.sessionDir, `rev_${nextRev}.bin`);
      if (!fs.existsSync(snapPath)) throw new Error(`리비전 스냅샷이 없습니다: rev_${nextRev}`);
      fs.copyFileSync(snapPath, session.stagingPath);
      session.revision = nextRev;
      const bytes = fs.readFileSync(session.stagingPath);
      return {
        session_id: session.id,
        revision: session.revision,
        can_undo: session.revision > 0,
        can_redo: session.revision < session.maxRevision,
        bytes: Array.from(bytes),
      };
    }

    case "read_file_bytes": {
      const filePath = String(args.filePath || "");
      if (!fs.existsSync(filePath)) return [];
      return Array.from(fs.readFileSync(filePath));
    }

    case "write_file_bytes": {
      const filePath = String(args.filePath || "");
      const bytes = Buffer.from(args.bytes || []);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, bytes);
      return null;
    }

    case "save_document_session": {
      const stagingPath = String(args.stagingPath || "");
      const targetPath = String(args.targetPath || "");
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.copyFileSync(stagingPath, targetPath);
      return targetPath;
    }

    case "inspect_document": {
      const filePath = String(args.filePath || "");
      const out = await runClawScript("extract_text.js", [filePath, "--inspect"]);
      if (out.code !== 0) throw new Error(out.stderr || "inspect_document failed");
      return JSON.parse(out.stdout || "{}");
    }

    case "extract_markdown": {
      const filePath = String(args.filePath || "");
      const out = await runClawScript("extract_text.js", ["--format", "markdown", filePath]);
      if (out.code !== 0) throw new Error(out.stderr || "extract_markdown failed");
      return out.stdout;
    }

    case "execute_claw_ops": {
      const isHwpx = Boolean(args.isHwpx);
      const payloadJson = String(args.payloadJson || "{}");
      const script = isHwpx ? "hwpx-edit.js" : "create.js";
      const out = await runClawScript(script, [], payloadJson);
      let stdoutJson: any = {};
      try {
        stdoutJson = JSON.parse(out.stdout || "{}");
      } catch {
        stdoutJson = { raw: out.stdout };
      }
      return {
        ok: out.code === 0 && stdoutJson.error === undefined,
        stdout_json: stdoutJson,
        stderr: out.stderr || stdoutJson.error || "",
      };
    }

    case "apply_unified_ops": {
      const req = args.req || args;
      const sessionId: string | null = req.sessionId ?? req.session_id ?? null;
      const baseRevision: number | undefined = req.baseRevision ?? req.base_revision;
      const stagingPath = String(req.stagingPath ?? req.staging_path ?? "");
      const isHwpx = Boolean(req.isHwpx ?? req.is_hwpx);

      if (sessionId && typeof baseRevision === "number") {
        const session = devSessions.get(sessionId);
        if (session && session.revision !== baseRevision) {
          throw new Error(
            `E_STALE_REVISION: 세션 리비전이 변경되었습니다 (예상: ${baseRevision}, 현재: ${session.revision}).`
          );
        }
      }

      let payloadJson = req.fallbackPayloadJson ?? req.fallback_payload_json;
      if (!payloadJson) {
        const translated = OpTranslator.toEnginePayload(
          stagingPath,
          isHwpx,
          req.ops || [],
          req.tablesMeta || req.tables_meta || [],
          Boolean(req.isNewDocument ?? req.is_new_document)
        );
        payloadJson = translated.stdinJson;
      }

      const script = isHwpx ? "hwpx-edit.js" : "create.js";
      const out = await runClawScript(script, [], payloadJson);
      let stdoutJson: any = {};
      try {
        stdoutJson = JSON.parse(out.stdout || "{}");
      } catch {
        stdoutJson = { raw: out.stdout };
      }
      const ok = out.code === 0 && stdoutJson.error === undefined;
      if (!ok) {
        return {
          ok: false,
          engine: "claw-hwp-fallback",
          revision: 0,
          stdout_json: stdoutJson,
          stderr: out.stderr || stdoutJson.error || "apply_unified_ops execution failed",
        };
      }
      const newRevision = commitSessionSnapshot(sessionId, stagingPath);
      return {
        ok: true,
        engine: currentEngineBackend,
        revision: newRevision,
        stdout_json: stdoutJson,
        stderr: "",
      };
    }

    case "call_llm_http": {
      const req = args.req || args;
      const resp = await fetch(req.url, {
        method: req.method || "POST",
        headers: req.headers || {},
        body: req.body,
      });
      const text = await resp.text();
      return {
        status: resp.status,
        ok: resp.ok,
        body: text,
      };
    }

    case "cancel_llm_request":
      return true;

    case "save_api_key": {
      inMemorySecrets.set(String(args.provider || ""), String(args.apiKey || ""));
      return {
        backend: "dev-memory",
        encryptedAtRest: false,
        label: "개발 세션 메모리 저장소 (평문 웹 스토리지 미사용)",
      };
    }

    case "load_api_key": {
      return inMemorySecrets.get(String(args.provider || "")) ?? null;
    }

    case "delete_api_key": {
      inMemorySecrets.delete(String(args.provider || ""));
      return null;
    }

    case "get_secret_backend_status": {
      return {
        backend: "dev-memory",
        encryptedAtRest: false,
        label: "개발 세션 메모리 저장소 (평문 웹 스토리지 미사용)",
      };
    }

    case "list_writing_memories": {
      const dir = getMemoryBaseDir();
      const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md"));
      return files.map((f) => {
        const fullPath = path.join(dir, f);
        const stat = fs.statSync(fullPath);
        return {
          id: f.replace(/\.md$/, ""),
          file_name: f,
          content: fs.readFileSync(fullPath, "utf8"),
          updated_at_ms: Math.floor(stat.mtimeMs),
        };
      });
    }

    case "read_writing_memory": {
      const id = String(args.id || "").replace(/[^a-zA-Z0-9_-]/g, "");
      const fullPath = path.join(getMemoryBaseDir(), `${id}.md`);
      if (!fs.existsSync(fullPath)) return null;
      const stat = fs.statSync(fullPath);
      return {
        id,
        file_name: `${id}.md`,
        content: fs.readFileSync(fullPath, "utf8"),
        updated_at_ms: Math.floor(stat.mtimeMs),
      };
    }

    case "write_writing_memory": {
      const id = String(args.id || "").replace(/[^a-zA-Z0-9_-]/g, "");
      const content = String(args.content || "");
      const fullPath = path.join(getMemoryBaseDir(), `${id}.md`);
      fs.writeFileSync(fullPath, content, "utf8");
      const stat = fs.statSync(fullPath);
      return {
        id,
        file_name: `${id}.md`,
        content,
        updated_at_ms: Math.floor(stat.mtimeMs),
      };
    }

    case "delete_writing_memory": {
      const id = String(args.id || "").replace(/[^a-zA-Z0-9_-]/g, "");
      const fullPath = path.join(getMemoryBaseDir(), `${id}.md`);
      if (fs.existsSync(fullPath)) {
        fs.rmSync(fullPath, { force: true });
        return true;
      }
      return false;
    }

    default:
      return null;
  }
}

export default defineConfig({
  plugins: [react(), hopClawDevBridgePlugin()],
  define: {
    __APP_VERSION__: JSON.stringify("0.8.7"),
    __HOP_VERSION__: JSON.stringify("0.1.0"),
  },
  resolve: {
    alias: [
      ...createHopOverrides(path.resolve(process.cwd(), "src/hop-host")),
      {
        find: "@/upstream",
        replacement: path.resolve(process.cwd(), "src/hop-host/upstream"),
      },
      {
        find: "@upstream",
        replacement: path.resolve(process.cwd(), "third_party/rhwp/rhwp-studio/src"),
      },
      {
        find: "@wasm",
        replacement: path.resolve(process.cwd(), "public/vendor/rhwp"),
      },
      {
        find: "@",
        replacement: path.resolve(process.cwd(), "third_party/rhwp/rhwp-studio/src"),
      },
    ],
  },
  server: {
    port: 3000,
    host: "0.0.0.0",
    strictPort: true,
  },
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    exclude: ["third_party/**", "node_modules/**", "dist/**"],
  },
} as any);
