import { describe, expect, it } from "vitest";
import { agentLine, atlasOrigin, documentBody, idemKey, missionBody, outcome, pageOf, runnable, taskBody } from "./logic.js";
import { checkFields, parseRecordWrite } from "../../src/data/records";
import { STARTABLE, validIdem } from "../../src/n8n/startable";
import { listed } from "../../server/n8nStart";
import { validateMissionRequest } from "../../src/missions/planner";

const page = pageOf({ title: "Pricing digital wallpapers", url: "https://example.com/a?b=1" });

describe("Atlas Chrome popup logic", () => {
  it("keeps only an https Atlas origin", () => {
    expect(atlasOrigin("https://atlas.example.com/tasks")).toBe("https://atlas.example.com");
    expect(atlasOrigin("http://atlas.example.com")).toBeNull();
    expect(atlasOrigin("https://u:p@atlas.example.com")).toBeNull();
    expect(atlasOrigin("not a url")).toBeNull();
  });

  it("puts only https links in link fields", () => {
    expect(page.https).toBe("https://example.com/a?b=1");
    const local = pageOf({ title: "", url: "chrome://extensions" });
    expect(local.https).toBeNull();
    expect(local.title).toBe("chrome://extensions");
    expect(documentBody(local, "life").fields.storage_url).toBeUndefined();
    expect(documentBody(local, "life").fields.summary).toContain("chrome://extensions");
  });

  it("sends only columns the site accepts, with valid values", () => {
    for (const [table, body] of [["documents", documentBody(page, "career", "compare prices")], ["tasks", taskBody(page, "nope")]]) {
      const parsed = parseRecordWrite(table, body);
      expect(parsed.ok).toBe(true);
      expect(checkFields(table, body.fields, "create").ok).toBe(true);
    }
    expect(documentBody(page, "career").fields.access_category).toBe("private");
    expect(taskBody(page, "nope").fields.area).toBe("business");
  });

  it("files missions as a dry run the planner accepts", () => {
    const m = missionBody(page);
    expect(m.mode).toBe("dry_run");
    expect(validateMissionRequest(m, new Date("2026-12-14T12:00:00Z")).ok).toBe(true);
    const long = missionBody(pageOf({ title: "x".repeat(200), url: `https://e.com/${"y".repeat(1900)}` }));
    expect(validateMissionRequest(long, new Date("2026-12-14T12:00:00Z")).ok).toBe(true);
  });

  it("offers only workflows one tap can start, from the site's own list", () => {
    const list = runnable(STARTABLE.map(listed), page);
    const keys = list.map((w) => w.key);
    for (const w of STARTABLE) {
      const needsTyping = w.fields.some((f) => f.required && f.kind !== "url");
      if (needsTyping) expect(keys).not.toContain(w.key);
      if (!w.fields.length) expect(keys).toContain(w.key);
    }
    expect(runnable(STARTABLE.map(listed), pageOf({ title: "t", url: "chrome://x" })).every((w) => !w.usesPage)).toBe(true);
  });

  it("makes keys the site accepts and reads answers", () => {
    expect(idemKey("doc")).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(validIdem(idemKey("career-job"))).toBe(true);
    expect(outcome({ type: "opaqueredirect", status: 0 }).kind).toBe("signin");
    expect(outcome({ status: 201, ok: true }).kind).toBe("ok");
    expect(outcome({ status: 400, ok: false }, { message: "title can't be empty." })).toEqual({ kind: "error", message: "title can't be empty." });
    const now = Date.parse("2026-12-14T12:00:00Z");
    expect(agentLine({ agents: [{ lastRunAt: "2026-12-14T10:00:00Z" }, { lastRunAt: "2026-12-10T10:00:00Z", lastFailureAt: "2026-12-11T10:00:00Z" }] }, now)).toBe("Agents: 1 ran today, 1 failing");
  });
});
