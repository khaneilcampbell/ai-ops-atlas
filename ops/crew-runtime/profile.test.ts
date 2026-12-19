// The CrewAI runtime builds Leila only from the profile Atlas sends (src/organization/brief.ts). The shadow
// fixture holds a copy of that profile; this test fails when Atlas's profile changes and the copy doesn't,
// so the runtime can never drift into a second agent registry. Refresh: UPDATE_CREW_PROFILE=1 npx vitest run ops/crew-runtime
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { professionalProfile } from "../../src/organization/brief";

const FILE = new URL("./fixtures/leila-profile.json", import.meta.url);

describe("crew runtime profile fixture", () => {
  it("matches Atlas's professional profile for Leila", () => {
    const live = JSON.parse(JSON.stringify(professionalProfile("benjaire-product-lab")));
    expect(live?.agentId).toBe("benjaire-product-lab");
    if (process.env.UPDATE_CREW_PROFILE) writeFileSync(FILE, JSON.stringify(live, null, 2) + "\n");
    expect(JSON.parse(readFileSync(FILE, "utf8"))).toEqual(live);
  });
});
