import { describe, expect, it } from "vitest";
import { GLOSSARY, startHere } from "./startHere";

const m = (state: string) => ({ state }) as { state: never };

describe("start here", () => {
  it("is all to do on a new Atlas", () => {
    const s = startHere({ tourTaken: false, hidden: false, missions: [] });
    expect(s.steps.map((x) => x.done)).toEqual([false, false, false, false]);
    expect(s.next).toBe("tour");
    expect(s.show).toBe(true);
  });

  it("reads steps 2 to 4 from the missions, not from clicks", () => {
    expect(startHere({ tourTaken: true, hidden: false, missions: [m("AWAITING_APPROVAL")] }).next).toBe("approve");
    expect(startHere({ tourTaken: true, hidden: false, missions: [m("RUNNING")] }).next).toBe("review");
    expect(startHere({ tourTaken: true, hidden: false, missions: [m("CANCELLED")] }).next).toBe("approve");
  });

  it("goes away when all four are done or when hidden", () => {
    expect(startHere({ tourTaken: true, hidden: false, missions: [m("COMPLETED")] }).show).toBe(false);
    expect(startHere({ tourTaken: false, hidden: true, missions: [] }).show).toBe(false);
  });

  it("stays out of the way when the missions can't be read, instead of guessing", () => {
    expect(startHere({ tourTaken: false, hidden: false, missions: null }).show).toBe(false);
  });

  it("explains every term once, in plain words", () => {
    const terms = GLOSSARY.map((g) => g.term);
    expect(new Set(terms).size).toBe(terms.length);
    for (const g of GLOSSARY) expect(g.means.length).toBeLessThan(160);
  });
});
