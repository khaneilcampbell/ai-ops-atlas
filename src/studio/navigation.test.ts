import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SIDEBAR_SECTIONS } from "../lib/sections";
import { APPROVED_ICONS, applyNavEdit, checkLabel, DEFAULT_NAV, describeNavEdit, diffNav, LOCKED_IDS, normalizeNav, resolveNav, SIDEBAR_IDS, validateNav, visibleSidebar, type NavConfig } from "./navigation";

// Icon names the app can draw, read from the component source so this test needs no DOM.
const iconSrc = readFileSync(fileURLToPath(new URL("../components/Icon.tsx", import.meta.url)), "utf8");
const PATHS_FOR_TEST = [...iconSrc.slice(iconSrc.indexOf("const PATHS"), iconSrc.indexOf("export type IconName")).matchAll(/^\s+"?([a-z-]+)"?:/gm)].map((m) => m[1]);

const ids = (c: NavConfig) => visibleSidebar(c).map((s) => s.id);

describe("default navigation", () => {
  it("is exactly today's sidebar, so an empty config changes nothing on screen", () => {
    expect(visibleSidebar(DEFAULT_NAV)).toEqual(SIDEBAR_SECTIONS);
  });
  it("keeps Settings locked at the bottom", () => {
    expect(LOCKED_IDS).toEqual(["settings"]);
    expect(SIDEBAR_IDS[SIDEBAR_IDS.length - 1]).toBe("settings");
  });
  it("only offers icons the app can draw", () => {
    for (const i of APPROVED_ICONS) expect(PATHS_FOR_TEST).toContain(i);
  });
});

describe("edits", () => {
  it("moves a tab and keeps every view id", () => {
    const c = applyNavEdit(DEFAULT_NAV, { kind: "move", id: "agents", to: 0 });
    expect(ids(c)[0]).toBe("agents");
    expect(resolveNav(c).flatMap((i) => i.section.tabs.map((t) => t.view)).sort()).toEqual(SIDEBAR_SECTIONS.flatMap((s) => s.tabs.map((t) => t.view)).sort());
  });
  it("never moves anything below Settings", () => {
    const c = applyNavEdit(DEFAULT_NAV, { kind: "move", id: "projects", to: 99 });
    expect(ids(c).at(-1)).toBe("settings");
    expect(ids(c).at(-2)).toBe("projects");
    expect(() => applyNavEdit(DEFAULT_NAV, { kind: "move", id: "settings", to: 0 })).toThrow(/bottom/);
  });
  it("renames by display label only; the stable id stays", () => {
    const c = applyNavEdit(DEFAULT_NAV, { kind: "rename", id: "automations", label: "  Automations  " });
    const item = resolveNav(c).find((i) => i.section.id === "automations")!;
    expect(item.section.label).toBe("Automations");
    expect(item.section.tabs[0].view).toBe("automations");
    expect(applyNavEdit(c, { kind: "rename", id: "automations", label: null })).toEqual(DEFAULT_NAV);
  });
  it("hides and restores; Settings can't be hidden", () => {
    const c = applyNavEdit(DEFAULT_NAV, { kind: "hide", id: "grid", hidden: true });
    expect(ids(c)).not.toContain("grid");
    expect(resolveNav(c).find((i) => i.section.id === "grid")?.hidden).toBe(true);
    expect(applyNavEdit(c, { kind: "hide", id: "grid", hidden: false })).toEqual(DEFAULT_NAV);
    expect(() => applyNavEdit(DEFAULT_NAV, { kind: "hide", id: "settings", hidden: true })).toThrow(/can't be hidden/);
  });
  it("changes icons only within the approved set", () => {
    const c = applyNavEdit(DEFAULT_NAV, { kind: "icon", id: "tasks", icon: "pulse" });
    expect(resolveNav(c).find((i) => i.section.id === "tasks")?.section.icon).toBe("pulse");
    expect(() => applyNavEdit(DEFAULT_NAV, { kind: "icon", id: "tasks", icon: "car" })).toThrow(/approved/);
  });
  it("reset returns the repository sidebar", () => {
    const c = applyNavEdit(applyNavEdit(DEFAULT_NAV, { kind: "move", id: "intel", to: 0 }), { kind: "reset" });
    expect(c).toEqual(DEFAULT_NAV);
  });
  it("refuses unknown sections", () => {
    expect(() => applyNavEdit(DEFAULT_NAV, { kind: "move", id: "admin", to: 0 })).toThrow(/not a sidebar section/);
  });
  it("describes each edit in plain words", () => {
    expect(describeNavEdit({ kind: "move", id: "agents", to: 0 })).toBe("Moved Agents to position 1");
    expect(describeNavEdit({ kind: "hide", id: "grid", hidden: true })).toBe("Hid Grid");
  });
});

describe("validation (security: config is data, never code)", () => {
  it("accepts the default and an edited config", () => {
    expect(validateNav(DEFAULT_NAV).ok).toBe(true);
    expect(validateNav(applyNavEdit(DEFAULT_NAV, { kind: "move", id: "tasks", to: 0 })).ok).toBe(true);
  });
  it.each([
    ["not an object", "x"],
    ["array", []],
    ["newer schema", { version: 2, sidebar: [] }],
    ["unknown top-level key", { version: 1, sidebar: [], script: "alert(1)" }],
    ["unknown item key", { version: 1, sidebar: [{ id: "agents", onClick: "fetch('/x')" }] }],
    ["unknown section", { version: 1, sidebar: [{ id: "../../etc/passwd" }] }],
    ["duplicate", { version: 1, sidebar: [{ id: "agents" }, { id: "agents" }] }],
    ["markup in label", { version: 1, sidebar: [{ id: "agents", label: "<img src=x onerror=alert(1)>" }] }],
    ["overlong label", { version: 1, sidebar: [{ id: "agents", label: "x".repeat(25) }] }],
    ["unapproved icon", { version: 1, sidebar: [{ id: "agents", icon: "javascript:alert(1)" }] }],
    ["hidden Settings", { version: 1, sidebar: [{ id: "settings", hidden: true }] }],
    ["hidden not boolean", { version: 1, sidebar: [{ id: "grid", hidden: "yes" }] }],
  ])("refuses %s", (_, raw) => {
    expect(validateNav(raw).ok).toBe(false);
  });
  it("checks labels the owner types", () => {
    expect(checkLabel("  Life  Plan ")).toEqual({ ok: true, value: "Life Plan" });
    expect(checkLabel("").ok).toBe(false);
  });
});

describe("normalize and diff", () => {
  it("adds sections a newer release introduces, in their default place", () => {
    const old: NavConfig = { version: 1, sidebar: [{ id: "agents" }, { id: "projects" }] };
    expect(normalizeNav(old).map((i) => i.id)).toEqual(["agents", "projects", ...SIDEBAR_IDS.filter((i) => i !== "agents" && i !== "projects")]);
  });
  it("lists field changes for compare and conflicts", () => {
    const a = DEFAULT_NAV;
    const b = applyNavEdit(applyNavEdit(a, { kind: "rename", id: "tasks", label: "To-do" }), { kind: "hide", id: "grid", hidden: true });
    expect(diffNav(a, b)).toEqual(['tasks label: "Tasks" → "To-do"', "grid: hidden"]);
    expect(diffNav(b, b)).toEqual([]);
  });
});
