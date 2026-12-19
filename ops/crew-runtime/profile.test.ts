// The CrewAI runtime builds agents only from the profiles Atlas sends (src/organization/brief.ts). The shadow
// fixtures hold copies of those profiles; this test fails when Atlas's profile changes and a copy doesn't,
// so the runtime can never drift into a second agent registry. Refresh: UPDATE_CREW_PROFILE=1 npx vitest run ops/crew-runtime
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { professionalProfile } from "../../src/organization/brief";

const FIXTURES: Record<string, string> = {
  "benjaire-product-lab": "leila-profile.json",
  "benjaire-ops-monitor": "andre-profile.json",
  "soc-detection-lead": "connor-profile.json",
};

describe("crew runtime profile fixtures", () => {
  for (const [agent, file] of Object.entries(FIXTURES)) {
    it(`match Atlas's professional profile for ${agent}`, () => {
      const url = new URL(`./fixtures/${file}`, import.meta.url);
      const live = JSON.parse(JSON.stringify(professionalProfile(agent)));
      expect(live?.agentId).toBe(agent);
      if (process.env.UPDATE_CREW_PROFILE) writeFileSync(url, JSON.stringify(live, null, 2) + "\n");
      expect(JSON.parse(readFileSync(url, "utf8"))).toEqual(live);
    });
  }
});
