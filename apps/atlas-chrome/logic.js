// Pure helpers for the Atlas Chrome popup (no chrome.* calls), so vitest can check them.
// The routes and limits mirror the site: src/data/records.ts (documents, tasks), src/missions/planner.ts
// (objective 12 to 600 characters, dry run unless "live" is sent) and src/n8n/startable.ts (the list
// comes from GET /api/n8n/start?list=1, so no workflow is named here).

export const AREAS = ["business", "projects", "career", "life", "finance"];
const TITLE_MAX = 200;
const OBJECTIVE_MIN = 12;
const OBJECTIVE_MAX = 600;

/** The Atlas address Khaneil types once: kept as an https origin only, or null. */
export function atlasOrigin(input) {
  try {
    const u = new URL(String(input ?? "").trim());
    if (u.protocol !== "https:" || u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}

const clip = (s, max) => {
  const t = String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** The page in the active tab, as Atlas can store it. Only https links go in link fields. */
export function pageOf(tab) {
  const url = String(tab?.url ?? "");
  let https = null;
  try {
    const u = new URL(url);
    if (u.protocol === "https:" && !u.username && !u.password && url.length <= 2000) https = url;
  } catch {
    /* not a web page */
  }
  const title = clip(tab?.title, TITLE_MAX) || clip(url, TITLE_MAX) || "Untitled page";
  return { title, url, https };
}

const area = (a) => (AREAS.includes(a) ? a : "business");

/** POST /api/data/records/documents ({fields}): a private note pointing at the page. */
export function documentBody(page, chosenArea, note = "") {
  const summary = clip([note, page.https ? "" : page.url].filter(Boolean).join("\n"), 4000);
  return {
    fields: {
      title: page.title,
      doc_type: "note",
      area: area(chosenArea),
      access_category: "private",
      ...(page.https ? { storage_url: page.https } : {}),
      ...(summary ? { summary } : {}),
    },
  };
}

/** POST /api/data/records/tasks ({fields}): a manual task with the link in its description. */
export function taskBody(page, chosenArea) {
  return { fields: { title: page.title, area: area(chosenArea), source: "manual", status: "queued", description: clip(`From ${page.url}`, 4000) } };
}

/** POST /api/missions/missions: always a dry run, filed for approval like one made in the app. */
export function missionBody(page) {
  let objective = clip(`Look into this page and say what Atlas should do with it: ${page.title} (${page.url})`, OBJECTIVE_MAX);
  if (objective.length < OBJECTIVE_MIN) objective = `${objective} (from Chrome)`;
  return { title: clip(page.title, 120), objective, mode: "dry_run" };
}

/**
 * The workflows one tap can start: those with no fields, or whose only required fields are links
 * (filled with the page's https link). Anything that needs typed input stays in the app.
 */
export function runnable(workflows, page) {
  const out = [];
  for (const w of Array.isArray(workflows) ? workflows : []) {
    const fields = Array.isArray(w?.fields) ? w.fields : [];
    const required = fields.filter((f) => f.required);
    if (required.some((f) => f.kind !== "url")) continue;
    const links = fields.filter((f) => f.kind === "url");
    if (required.length && !page.https) continue;
    if (!required.length && fields.length) {
      // Optional fields only: run with the page link when there is a link field, else skip.
      if (!links.length || !page.https) continue;
    }
    const input = {};
    for (const f of links) if (page.https) input[f.name] = page.https;
    out.push({ key: w.key, name: w.name, does: w.does, never: w.never, input, usesPage: Object.keys(input).length > 0 });
  }
  return out;
}

/** One line for the footer from GET /api/data/reports/agents. */
export function agentLine(report, now = Date.now()) {
  const agents = Array.isArray(report?.agents) ? report.agents : [];
  if (!agents.length) return "No agent runs recorded yet";
  const day = 24 * 3_600_000;
  const recent = agents.filter((a) => a.lastRunAt && now - Date.parse(a.lastRunAt) < day).length;
  const failing = agents.filter((a) => a.lastFailureAt && (!a.lastRunAt || Date.parse(a.lastFailureAt) >= Date.parse(a.lastRunAt))).length;
  return `Agents: ${recent} ran today${failing ? `, ${failing} failing` : ""}`;
}

/** A fresh idempotency key the site accepts (the data API takes 8 to 128 of A-Z a-z 0-9 . _ : -, workflow starts 3 to 120 of \w : -). */
export function idemKey(prefix, rand = () => Math.random().toString(36).slice(2, 12)) {
  return `chrome:${prefix}:${Date.now().toString(36)}${rand()}`.slice(0, 120);
}

/** What a fetch answer means for the popup. Access sends a sign-in redirect when the session is gone. */
export function outcome(res, body) {
  if (!res || res.type === "opaqueredirect" || res.status === 0) return { kind: "signin", message: "Sign in to Atlas, then open this again." };
  if (res.status === 401) return { kind: "signin", message: "Your Atlas sign-in ended. Sign in, then try again." };
  if (res.ok) return { kind: "ok" };
  const msg = body && typeof body.message === "string" ? body.message : `Atlas answered ${res.status}.`;
  return { kind: "error", message: clip(msg, 300) };
}
