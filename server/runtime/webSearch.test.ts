import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GEMINI_PILOT } from "../../src/intelligence/providers";
import { GEMINI_SCHEMAS } from "../intelligence/geminiSchemas";
import { CREW_MAX_CALLS, CREW_TASKS, CREW_WORK, crewContext, crewRequest } from "./crew";
import type { JobRow } from "./queue";
import { MAX_SEARCHES_PER_JOB, SEARCH_TASKS, cleanQuery, serperSearch, sign, verifyObservations } from "./webSearch";

const env = { SERPER_API_KEY: "s".repeat(40), N8N_BRIDGE_TOKEN: "b".repeat(40) };
const job = { id: "job-1", state: "claimed", worker_id: "w", work: CREW_WORK, agent_id: "benjaire-product-lab", envelope: { idempotency_key: "PRODUCT-INTEL-001:k", objective: "o", findings_to_address: [], deadline: undefined, mission_code: "X", title: "t", task_key: "k" } } as unknown as JobRow;
const pages = [{ url: "https://benjaire.com/", text: "page" }];

describe("Leila's web search (Serper, run by the site)", () => {
  it("numbers the calls: scout 1-3, analyst 4-7, then one call per specialist", () => {
    expect(SEARCH_TASKS).toEqual({ niche_scout: { firstCall: 1, maxSteps: 3 }, market_analysis: { firstCall: 4, maxSteps: 4 } });
    expect(Object.fromEntries(Object.entries(CREW_TASKS).map(([k, t]) => [k, t.call]))).toEqual({ niche_scout: 1, market_analysis: 4, brand_strategy: 8, visual_identity: 9, copy_seo: 10, launch_plan: 11 });
    expect(CREW_MAX_CALLS).toBe(11);
    expect(MAX_SEARCHES_PER_JOB).toBe(5);
    const transport = readFileSync("ops/crew-runtime/atlas_crew/transport.py", "utf8");
    expect(transport).toContain('TASK_CALL = {"brand_strategy": 8, "visual_identity": 9, "copy_seo": 10, "launch_plan": 11,');
    const pi = readFileSync("ops/crew-runtime/atlas_crew/crews/product_intelligence.py", "utf8");
    expect(pi).toContain('SEARCH_STEPS = {"niche_scout": 3, "market_analysis": 4}');
    expect(pi).toContain('SEARCH_FIRST_CALL = {"niche_scout": 1, "market_analysis": 4}');
    expect(GEMINI_PILOT["benjaire-product-lab"].schemas).toEqual(expect.arrayContaining(["crew_niche_scout_step", "crew_market_analysis_step"]));
    expect(GEMINI_PILOT["benjaire-product-lab"].requestsPerDay).toBeGreaterThanOrEqual(2 * CREW_MAX_CALLS);
    expect(GEMINI_SCHEMAS.crew_niche_scout_step.properties?.final).toBeDefined();
    expect((crewContext({}, job, 0) as { limits: { tools: string[]; max_model_calls: number } }).limits).toMatchObject({ tools: ["public_page", "web_search"], max_model_calls: 11 });
  });

  it("builds each search step from the pages, then the signed results in order", async () => {
    const o1 = (await sign(env, job.id, { kind: "web_search", label: "freelancer planner", text: "1. A (https://a.example)" }))!;
    const r = crewRequest(job, { task_key: "niche_scout", call: 2, sources: pages, prior: {}, live: false }, undefined, undefined, undefined, [o1]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ schema: "crew_niche_scout_step", call: 2 });
    expect(r.value.context.map((c) => ("source" in c ? c.source : ""))).toEqual(["https://benjaire.com/", "https://www.google.com/search?q=freelancer%20planner"]);
    expect(r.value.instructions).toContain("step 2 of 3");
    const last = crewRequest(job, { task_key: "market_analysis", call: 7, sources: pages, prior: { niche_scout: {} }, live: false });
    expect(last.ok && last.value.instructions).toContain("It is your last");
    expect(crewRequest(job, { task_key: "niche_scout", call: 4, sources: pages, prior: {}, live: false })).toMatchObject({ ok: false, status: 400 });
    expect(crewRequest(job, { task_key: "niche_scout", call: 1, sources: pages, prior: {}, live: false }, undefined, undefined, undefined, [o1])).toMatchObject({ ok: false, status: 400 });
    expect(crewRequest(job, { task_key: "brand_strategy", call: 8, sources: [], prior: { niche_scout: {}, market_analysis: {} }, live: false }).ok).toBe(true);
  });

  it("accepts only results the site signed for this job", async () => {
    const o = (await sign(env, job.id, { kind: "web_search", label: "q", text: "results" }))!;
    expect(await verifyObservations(env, job.id, [o])).toMatchObject({ ok: true });
    expect(await verifyObservations(env, job.id, [{ ...o, text: "invented results" }])).toMatchObject({ ok: false });
    expect(await verifyObservations(env, "job-2", [o])).toMatchObject({ ok: false });
    expect(await verifyObservations({}, job.id, [o])).toMatchObject({ ok: false });
    expect(await sign({}, job.id, { kind: "web_search", label: "q", text: "r" })).toBeNull();
  });

  it("searches with the site's key, keeps https results, and never throws", async () => {
    let seen: RequestInit | undefined;
    const fake = (async (_u: string, init?: RequestInit) => {
      seen = init;
      return new Response(JSON.stringify({ organic: [{ title: "Shop", link: "https://www.etsy.com/x", snippet: "Budget planner" }, { title: "Bad", link: "http://x.example", snippet: "no" }] }));
    }) as typeof fetch;
    const r = await serperSearch(env, "budget planner", fake);
    expect(r).toEqual({ ok: true, text: "1. Shop (https://www.etsy.com/x)\n   Budget planner" });
    expect((seen?.headers as Record<string, string>)["X-API-KEY"]).toBe(env.SERPER_API_KEY);
    expect(await serperSearch({}, "q", fake)).toMatchObject({ ok: false });
    expect(await serperSearch(env, "q", (async () => new Response("", { status: 403 })) as typeof fetch)).toMatchObject({ ok: false, reason: expect.stringContaining("403") });
    expect(await serperSearch(env, "q", (async () => { throw new Error("down"); }) as typeof fetch)).toMatchObject({ ok: false });
    expect(cleanQuery("  a\nb  ")).toBe("a b");
    expect(cleanQuery("x")).toBeNull();
    expect(cleanQuery("y".repeat(201))).toBeNull();
  });
});
