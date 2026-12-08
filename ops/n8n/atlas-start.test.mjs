import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { atlasStartOperations, verifyAtlasStartCode } from "./atlas-start.mjs";
import { STARTABLE } from "../../src/n8n/startable";

const require = createRequire(import.meta.url);

// Runs the Verify Atlas Start Code node the way n8n would, after n8n has checked the token's signature.
function verify(key, { claims = {}, payload = "{}" } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const sha = createHash("sha256").update(payload, "utf8").digest("base64url");
  const jwtPayload = { iss: "atlas-site", aud: key, jti: "run:x:1", iat: now, exp: now + 120, sha, ...claims };
  const $input = { first: () => ({ json: { jwtPayload, body: { payload } } }) };
  return new Function("$input", "require", "Buffer", verifyAtlasStartCode(key))($input, require, Buffer)[0].json;
}

describe("Atlas Start for workflows that take no input", () => {
  it("accepts Atlas's signed start for this workflow", () => {
    expect(verify("health-check")).toEqual({ ok: true, atlas_idem: "run:x:1", atlas_task: "" });
  });
  it("refuses a token for another workflow, an old token, a changed payload or another issuer", () => {
    expect(verify("health-check", { claims: { aud: "security-sheet" } }).ok).toBe(false);
    expect(verify("health-check", { claims: { exp: 1 } }).ok).toBe(false);
    expect(verify("health-check", { claims: { sha: "nope" } }).ok).toBe(false);
    expect(verify("health-check", { claims: { iss: "someone" } }).ok).toBe(false);
    expect(verify("health-check", { payload: "[]", claims: { sha: createHash("sha256").update("[]").digest("base64url") } }).ok).toBe(false);
  });
  it("adds five nodes that end at the workflow's first step", () => {
    const ops = atlasStartOperations("health-check", "Read Atlas health", [0, 400]);
    expect(ops.filter((o) => o.type === "addNode").map((o) => o.node.name)).toEqual(["Atlas Start", "Verify Atlas Start", "Signed by Atlas?", "Tell Atlas Started", "Tell Atlas Refused"]);
    expect(ops.find((o) => o.type === "addNode").node.parameters.path).toBe("atlas-start-health-check");
    expect(ops.at(-1)).toMatchObject({ source: "Tell Atlas Started", target: "Read Atlas health" });
  });
  it("every no-input workflow on the start list has a key the Verify step accepts", () => {
    for (const w of STARTABLE.filter((x) => x.fields.length === 0)) expect(() => verifyAtlasStartCode(w.key)).not.toThrow();
  });
});
