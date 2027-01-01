import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  DOCUMENT_SKILL_NAMES,
  LOAD_SKILL_TOOL,
  LOAD_SKILL_TOOL_NAME,
  buildAttachmentSkillNotice,
  getDocumentSkill,
  listDocumentSkills,
  loadDocumentSkill,
  parseSkillFrontmatter,
} from "./skills.ts";

describe("agent/skills.ts - Document skill registry", () => {
  it("lists exactly docx, pptx, xlsx skills with bundled SKILL.md files", () => {
    const list = listDocumentSkills();
    expect(list.map((s) => s.name)).toEqual(["docx", "pptx", "xlsx"]);
    for (const skill of list) {
      expect(skill.description.length).toBeGreaterThan(20);
      expect(skill.path).toBe(`resources/skills/${skill.name}/SKILL.md`);
      const diskPath = path.resolve(process.cwd(), skill.path);
      expect(fs.existsSync(diskPath)).toBe(true);
      expect(fs.existsSync(path.resolve(process.cwd(), `resources/skills/${skill.name}/LICENSE.txt`))).toBe(true);
    }
  });

  it("parses YAML frontmatter including quoted descriptions and escaped quotes", () => {
    const md = [
      "---",
      "name: demo",
      'description: "Use when \\"deck\\" or .pptx is involved"',
      "license: Complete terms in LICENSE.txt",
      "---",
      "",
      "# Body",
      "hello",
    ].join("\n");
    const parsed = parseSkillFrontmatter(md);
    expect(parsed.name).toBe("demo");
    expect(parsed.description).toBe('Use when "deck" or .pptx is involved');
    expect(parsed.license).toBe("Complete terms in LICENSE.txt");
    expect(parsed.body.trim()).toBe("# Body\nhello");
  });

  it("loads full SKILL.md bodies individually and returns script metadata", () => {
    const result = JSON.parse(loadDocumentSkill("docx"));
    expect(result.ok).toBe(true);
    expect(result.skill.name).toBe("docx");
    expect(result.skill.path).toBe("resources/skills/docx/SKILL.md");
    expect(result.skill.body.length).toBeGreaterThan(2000);
    expect(result.skill.body).toContain("DOCX creation");
    expect(result.skill.scripts.length).toBeGreaterThan(0);
    expect(result.skill.scripts.some((s: any) => s.path === "scripts/comment.py")).toBe(true);
    expect(result.skill.license).toContain("Apache-2.0");
    expect(result.skill.runtimeNotes.join(" ")).toContain("Kordoc");
  });

  it("returns distinct bodies for pptx and xlsx (not a shared blob)", () => {
    const pptx = getDocumentSkill("pptx");
    const xlsx = getDocumentSkill("xlsx");
    expect(pptx).not.toBeNull();
    expect(xlsx).not.toBeNull();
    expect(pptx!.body).toContain("PPTX creation");
    expect(xlsx!.body).toContain("XLSX creation");
    expect(pptx!.body).not.toBe(xlsx!.body);
    expect(pptx!.scripts.some((s) => s.path === "scripts/slide_text.py")).toBe(true);
    expect(xlsx!.scripts.some((s) => s.path === "scripts/recalc.py")).toBe(true);
  });

  it("reports unknown skills cleanly with available names", () => {
    const result = JSON.parse(loadDocumentSkill("pdf"));
    expect(result.ok).toBe(false);
    expect(result.error).toContain("pdf");
    expect(result.availableSkills).toEqual(["docx", "pptx", "xlsx"]);
    expect(getDocumentSkill("../docx")).toBeNull();
  });

  it("exposes an on-demand load_skill tool spec", () => {
    expect(LOAD_SKILL_TOOL.name).toBe("load_skill");
    expect(LOAD_SKILL_TOOL_NAME).toBe("load_skill");
    const props = (LOAD_SKILL_TOOL.parameters as any).properties;
    expect(props.name.enum).toEqual(DOCUMENT_SKILL_NAMES);
    expect(LOAD_SKILL_TOOL.description).toContain("SKILL.md");
    expect(LOAD_SKILL_TOOL.description).toContain("필요할 때만");
  });

  it("builds a concise format-agnostic attachment notice naming all skills and the tool", () => {
    const notice = buildAttachmentSkillNotice();
    expect(notice).toContain("문서 스킬 안내");
    expect(notice).toContain("load_skill");
    for (const name of ["docx", "pptx", "xlsx"]) {
      expect(notice).toContain(name);
    }
    expect(notice).toMatch(/형식.*관계없이|확장자.*관계없이/);
    // Must stay short — full SKILL.md bodies are only returned by load_skill.
    expect(notice.length).toBeLessThan(1200);
    expect(notice).not.toContain("DOCX creation, editing, and analysis");
  });
});
