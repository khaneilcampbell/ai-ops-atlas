// The Atlas popup (layout A, Quick buttons, picked by Khaneil 2026-12-14). It calls only the Atlas
// address saved in setup, with the browser's Cloudflare Access sign-in. No AI and no Claude usage:
// every button is a plain Atlas route. See README.md.
import { AREAS, agentLine, atlasOrigin, documentBody, idemKey, missionBody, outcome, pageOf, runnable, taskBody } from "./logic.js";

const $ = (id) => document.getElementById(id);
const state = { origin: null, page: null, area: "business", busy: false };

function say(text, tone = "") {
  $("msg").textContent = text;
  $("msg").className = `msg ${tone}`;
}

async function call(path, init = {}) {
  const res = await fetch(`${state.origin}${path}`, {
    ...init,
    credentials: "include",
    redirect: "manual",
    headers: { accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}), ...(init.headers ?? {}) },
  }).catch(() => null);
  const body = res && res.type !== "opaqueredirect" ? await res.json().catch(() => null) : null;
  return { res, body, out: outcome(res, body) };
}

function signedIn(ok) {
  $("state").textContent = ok ? "Signed in" : "Sign in needed";
  $("state").className = ok ? "pill" : "pill off";
}

async function post(path, body, idem, done) {
  if (state.busy) return;
  state.busy = true;
  say("Sending…");
  const r = await call(path, { method: "POST", body: JSON.stringify(body), headers: { "idempotency-key": idem } });
  state.busy = false;
  if (r.out.kind === "ok") return say(done, "ok");
  if (r.out.kind === "signin") signedIn(false);
  say(r.out.message, "bad");
}

async function loadWorkflows() {
  const box = $("runs");
  box.replaceChildren();
  const r = await call("/api/n8n/start?list=1");
  if (r.out.kind !== "ok") return say(r.out.message, "bad");
  if (!r.body?.configured) return say("Starting workflows isn't set up on the site yet.", "bad");
  const list = runnable(r.body.workflows, state.page);
  if (!list.length) return say("No workflow can start from this page with one tap.");
  for (const w of list) {
    const b = document.createElement("button");
    b.className = "btn sub";
    b.innerHTML = `<span class="tx"></span>`;
    b.querySelector(".tx").textContent = w.usesPage ? `${w.name} · with this page` : w.name;
    let armed = false;
    b.addEventListener("click", () => {
      if (!armed) {
        armed = true;
        b.querySelector(".tx").textContent = `Tap again to start ${w.name}`;
        return say(`${w.does} ${w.never}`);
      }
      post("/api/n8n/start", { workflow: w.key, input: w.input, idempotencyKey: idemKey(w.key) }, idemKey(`${w.key}-h`), `Started ${w.name}. See it in Atlas › Task Center.`);
    });
    box.append(b);
  }
  box.hidden = false;
}

async function showMain() {
  $("setup").hidden = true;
  $("main").hidden = false;
  $("open").onclick = (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: state.origin });
  };
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.page = pageOf(tab);
  $("page-title").textContent = state.page.title;
  $("page-url").textContent = state.page.url;
  for (const a of AREAS) {
    const b = document.createElement("button");
    b.textContent = a[0].toUpperCase() + a.slice(1);
    b.setAttribute("aria-pressed", String(a === state.area));
    b.onclick = () => {
      state.area = a;
      chrome.storage.sync.set({ area: a });
      for (const x of $("areas").children) x.setAttribute("aria-pressed", String(x === b));
    };
    $("areas").append(b);
  }
  $("do-save").onclick = () => post("/api/data/records/documents", documentBody(state.page, state.area, $("note").value), idemKey("doc"), "Saved to your Atlas documents.");
  $("do-task").onclick = () => post("/api/data/records/tasks", taskBody(state.page, state.area), idemKey("task"), "Task queued in the Task Center.");
  $("do-mission").onclick = () => post("/api/missions/missions", missionBody(state.page), idemKey("mission"), "Mission filed as a dry run. Approve it in Mission Control.");
  $("do-run").onclick = () => loadWorkflows();

  const r = await call("/api/data/reports/agents");
  signedIn(r.out.kind !== "signin");
  $("agents").textContent = r.out.kind === "ok" ? agentLine(r.body) : r.out.kind === "signin" ? "Not signed in" : "Agents: not available";
  if (r.out.kind === "signin") say(r.out.message, "bad");
}

async function setup() {
  $("state").textContent = "Not set up";
  $("setup").hidden = false;
  $("main").hidden = true;
  $("save-url").onclick = async () => {
    const origin = atlasOrigin($("atlas-url").value);
    if (!origin) return ($("setup-msg").textContent = "Use the full https address of your Atlas page.");
    const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
    if (!granted) return ($("setup-msg").textContent = "Chrome needs your OK to reach that address.");
    await chrome.storage.sync.set({ atlas: origin });
    state.origin = origin;
    showMain();
  };
}

const saved = await chrome.storage.sync.get(["atlas", "area"]);
if (AREAS.includes(saved.area)) state.area = saved.area;
state.origin = atlasOrigin(saved.atlas);
if (state.origin && (await chrome.permissions.contains({ origins: [`${state.origin}/*`] }))) showMain();
else setup();
