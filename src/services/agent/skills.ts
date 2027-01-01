import type { NeutralToolSpec } from "./types.ts";

/**
 * Document skills bundled with HOP-Claw (adapted from anthropics/skills,
 * Apache-2.0). Each skill lives in its own folder under `resources/skills/` and
 * is loaded on demand by the `load_skill` agent tool — the full SKILL.md text
 * is never injected into the prompt unless the model asks for it.
 */
export type DocumentSkillName = "docx" | "pptx" | "xlsx";

export interface SkillScriptReference {
  path: string;
  description: string;
  requires?: string[];
}

export interface DocumentSkillSummary {
  name: DocumentSkillName;
  description: string;
  path: string;
}

export interface DocumentSkill extends DocumentSkillSummary {
  body: string;
  scripts: SkillScriptReference[];
  runtimeNotes: string[];
  license: string;
}

export interface DocumentSkillLoadResult {
  ok: boolean;
  skill?: DocumentSkill;
  availableSkills?: DocumentSkillName[];
  error?: string;
}

export const DOCUMENT_SKILL_NAMES: DocumentSkillName[] = ["docx", "pptx", "xlsx"];

export const SKILL_RESULT_MAX_LENGTH = 40_000;

export const LOAD_SKILL_TOOL_NAME = "load_skill";

export const LOAD_SKILL_TOOL: NeutralToolSpec = {
  name: LOAD_SKILL_TOOL_NAME,
  description:
    "문서 첨부와 관련된 저장 스킬(docx, pptx, xlsx)의 전체 SKILL.md 지침과 참고 스크립트 목록을 필요할 때만 불러옵니다. 첨부 파일 형식과 관계없이 호출할 수 있으며, Word/PowerPoint/Excel 문서를 읽거나 쓰거나 고칠 때 해당 스킬을 불러와 지침을 따르십시오.",
  parameters: {
    type: "object",
    required: ["name"],
    properties: {
      name: {
        type: "string",
        enum: [...DOCUMENT_SKILL_NAMES],
        description: "불러올 스킬 이름 (docx, pptx, xlsx)",
      },
    },
  },
};

const SKILL_MODULES = import.meta.glob("../../../resources/skills/*/SKILL.md", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const SKILL_SCRIPTS: Record<DocumentSkillName, SkillScriptReference[]> = {
  docx: [
    {
      path: "scripts/accept_changes.py",
      description: "변경 추적(tracked changes)이 있는 DOCX의 변경 사항을 수락 모드로 변환",
      requires: ["python3", "defusedxml", "LibreOffice (soffice)"],
    },
    {
      path: "scripts/comment.py",
      description: "DOCX에 코멘트 추가/편집",
      requires: ["python3", "defusedxml"],
    },
    {
      path: "scripts/merge_runs.py",
      description: "같은 서식의 연속 run을 병합해 DOCX XML을 정리",
      requires: ["python3", "defusedxml"],
    },
    {
      path: "scripts/office/validate.py",
      description: "OOXML 스키마·redlining·office 검증",
      requires: ["python3", "defusedxml", "lxml"],
    },
  ],
  pptx: [
    {
      path: "scripts/slide_text.py",
      description: "PPTX 슬라이드별 제목·본문·표·차트·발표자 노트를 Markdown으로 추출",
      requires: ["python3", "python-pptx"],
    },
    {
      path: "scripts/thumbnail.py",
      description: "슬라이드별 썸네일 그리드 이미지 생성",
      requires: ["python3", "defusedxml", "Pillow", "LibreOffice (soffice)", "pdftoppm"],
    },
    {
      path: "scripts/add_slide.py",
      description: "슬라이드 또는 레이아웃을 패키지 북키핑과 함께 복제",
      requires: ["python3", "defusedxml"],
    },
    {
      path: "scripts/clean.py",
      description: "PPTX 패키지의 불필요한/끊어진 부분 정리",
      requires: ["python3", "defusedxml"],
    },
    {
      path: "scripts/apply_theme.js",
      description: "pptxgenjs 프레젠테이션에 테마 적용 (Node 스크립트)",
      requires: ["node", "pptxgenjs", "jszip"],
    },
  ],
  xlsx: [
    {
      path: "scripts/recalc.py",
      description: "수식 재계산·오류 검사(LibreOffice 사용)",
      requires: ["python3", "openpyxl", "LibreOffice (soffice)"],
    },
  ],
};

const SKILL_RUNTIME_NOTES: Record<DocumentSkillName, string[]> = {
  docx: [
    "문서 읽기/파싱은 번들된 Kordoc 엔진으로 LibreOffice 없이 가능합니다.",
    "새 DOCX 생성은 Node `docx` 패키지, PDF 변환·미리보기는 LibreOffice `soffice`·`pandoc`·`pdftoppm`이 선택적으로 필요합니다.",
  ],
  pptx: [
    "문서 읽기/텍스트 추출은 번들된 Kordoc 엔진으로 가능합니다(스킬의 slide_text.py는 python-pptx가 있을 때 사용).",
    "새 PPTX 생성은 `pptxgenjs`, 썸네일은 LibreOffice `soffice`·`pdftoppm`·Pillow가 선택적으로 필요합니다.",
  ],
  xlsx: [
    "문서 읽기/파싱은 번들된 Kordoc 엔진으로 가능합니다.",
    "편집·수식 재계산은 Python `openpyxl`/`pandas`와 LibreOffice `soffice`가 선택적으로 필요합니다.",
  ],
};

const SKILL_LICENSES: Record<DocumentSkillName, string> = {
  docx: "Apache-2.0 (resources/skills/docx/LICENSE.txt)",
  pptx: "Apache-2.0 (resources/skills/pptx/LICENSE.txt)",
  xlsx: "Apache-2.0 (resources/skills/xlsx/LICENSE.txt)",
};

function unquoteYamlScalar(raw: string): string {
  const value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

export function parseSkillFrontmatter(markdown: string): {
  name?: string;
  description?: string;
  license?: string;
  body: string;
} {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) {
    return { body: markdown };
  }
  const frontmatter = match[1];
  const body = markdown.slice(match[0].length);
  let name: string | undefined;
  let description: string | undefined;
  let license: string | undefined;

  for (const line of frontmatter.split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    const value = unquoteYamlScalar(kv[2]);
    if (key === "name") name = value;
    else if (key === "description") description = value;
    else if (key === "license") license = value;
  }

  return { name, description, license, body };
}

function findSkillModule(name: DocumentSkillName): { key: string; raw: string } | null {
  const suffix = `resources/skills/${name}/SKILL.md`;
  for (const [key, raw] of Object.entries(SKILL_MODULES)) {
    if (key.replace(/\\/g, "/").endsWith(suffix)) {
      return { key, raw: String(raw) };
    }
  }
  return null;
}

function buildSkill(name: DocumentSkillName): DocumentSkill | null {
  const mod = findSkillModule(name);
  if (!mod) return null;
  const fm = parseSkillFrontmatter(mod.raw);
  return {
    name,
    description: fm.description || `${name} document skill`,
    path: `resources/skills/${name}/SKILL.md`,
    body: fm.body.trim(),
    scripts: SKILL_SCRIPTS[name] || [],
    runtimeNotes: SKILL_RUNTIME_NOTES[name] || [],
    license: SKILL_LICENSES[name],
  };
}

export function listDocumentSkills(): DocumentSkillSummary[] {
  return DOCUMENT_SKILL_NAMES.map((name) => {
    const skill = buildSkill(name);
    if (!skill) {
      return { name, description: `${name} skill (missing SKILL.md)`, path: `resources/skills/${name}/SKILL.md` };
    }
    return { name: skill.name, description: skill.description, path: skill.path };
  });
}

export function getDocumentSkill(name: string): DocumentSkill | null {
  const normalized = String(name || "").trim().toLowerCase() as DocumentSkillName;
  if (!DOCUMENT_SKILL_NAMES.includes(normalized)) return null;
  return buildSkill(normalized);
}

/**
 * Tool result payload for `load_skill`. Returns a JSON string so tool output is
 * machine-readable and privacy-masking friendly.
 */
export function loadDocumentSkill(name: string): string {
  const skill = getDocumentSkill(name);
  if (!skill) {
    const result: DocumentSkillLoadResult = {
      ok: false,
      error: `알 수 없는 스킬: '${name}'. 사용 가능한 스킬: ${DOCUMENT_SKILL_NAMES.join(", ")}`,
      availableSkills: [...DOCUMENT_SKILL_NAMES],
    };
    return JSON.stringify(result);
  }
  const result: DocumentSkillLoadResult = { ok: true, skill };
  return JSON.stringify(result);
}

/**
 * Concise, format-agnostic notice injected on every attachment. It tells the
 * AI that the document skills exist and can be invoked on demand, without
 * dumping the full SKILL.md bodies into every prompt.
 */
export function buildAttachmentSkillNotice(): string {
  return [
    "### [문서 스킬 안내]",
    "첨부 파일의 형식·확장자와 관계없이, DOCX·PPTX·XLSX 문서 작업이 필요하면 `load_skill` 도구로 `docx`, `pptx`, `xlsx` 스킬을 불러와 해당 SKILL.md 지침을 따를 수 있습니다. 스킬은 필요할 때만 호출하십시오.",
    "- `docx`: Word 문서(.docx/.dotx) 생성·편집·분석 지침",
    "- `pptx`: PowerPoint(.pptx/.potx) 생성·편집·분석 지침",
    "- `xlsx`: 스프레드시트(.xlsx/.xlsm/.csv) 생성·편집·분석 지침",
    "첨부 파일 형식이 위와 다르거나 확장자를 알 수 없어도 동일하게 스킬을 호출할 수 있습니다. 문서 읽기/파싱은 기본 Kordoc 엔진이 처리하며, 스킬의 외부 도구(Python, LibreOffice, pandoc 등)는 사용자 PC에 설치된 경우에만 사용할 수 있습니다.",
  ].join("\n");
}

export const ATTACHMENT_SKILL_NOTICE = buildAttachmentSkillNotice();
