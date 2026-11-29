import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { catalog } from "../../catalog";
import { BOC_WORKFLOW_OBJECTS } from "./bocWorkflowObjects";
import { BocWorkflowPanel } from "./BocWorkflowPanel";
import { ISC_WORKFLOW_OBJECTS } from "./workflowObjectRegistry";

// Outside the hosted site and the Mac app there is no secure start path and no n8n summary: the panel must say so.
vi.mock("../../n8n/runs", () => ({ useN8nRuns: () => ({ state: "off", message: "n8n runs are read by the hosted site and the Mac app.", value: null }) }));
const render = (id: string) => renderToStaticMarkup(<BocWorkflowPanel object={BOC_WORKFLOW_OBJECTS.find((o) => o.id === id)!} level={1} agents={catalog.agents} onClose={() => {}} />);

describe("workflow object panel (Nov 29)", () => {
  it("shows the object's purpose, agents, risk, approval and effects, as an accessible dialog", () => {
    const html = render("desk-shop-manager");
    for (const s of ["role=\"dialog\"", "Shop Order Manager", "Risk", "Approval", "External effects", "Close workflow panel"]) expect(html).toContain(s);
  });
  it("offers no Run button when nothing is verified, and says why", () => {
    const html = render("desk-shop-manager");
    expect(html).not.toMatch(/>Run</);
    expect(html).toMatch(/Run status unavailable/);
    expect(html).toMatch(/Unconfigured for launch|Can&#x27;t run|Can't run/);
  });
  it("shows the boardroom's mission and that no mission workflow exists yet", () => {
    const html = render("boardroom-executive");
    for (const s of ["Mission", "Approval checkpoints", "Unconfigured."]) expect(html).toContain(s);
  });
  it("lists the wallboard's failed runs only from verified data", () => {
    expect(render("wallboard-operations")).toMatch(/Failed runs can.{1,6}t be listed without verified n8n data/);
  });
});

describe("Innovation & Simulation Center objects in the same panel (Nov 29)", () => {
  const isc = (id: string) => renderToStaticMarkup(<BocWorkflowPanel object={ISC_WORKFLOW_OBJECTS.find((o) => o.id === id)!} level={1} floorNames={["Level 1", "Level 2", "Level 3"]} agents={catalog.agents} onClose={() => {}} />);
  it("names the floor, shows no agent yet and says the object is unconfigured, with no Run", () => {
    const html = isc("isc-desk");
    for (const s of ["Level 2", "No agent assigned yet", "Unconfigured."]) expect(html).toContain(s);
    expect(html).not.toMatch(/>Run</);
  });
  it("shows the integration console's connection status honestly when nothing is verified", () => {
    expect(isc("isc-console")).toMatch(/Secure start path: .*n8n run summary: unavailable here/);
  });
});
