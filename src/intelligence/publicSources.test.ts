import { describe, expect, it } from "vitest";
import { plainText } from "./publicSources";

describe("plainText", () => {
  it("reads Greenhouse's escaped HTML: one decode to the markup, then the text's own entities once", () => {
    expect(plainText("&lt;p&gt;R&amp;amp;D &amp;nbsp;team&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Python&lt;/li&gt;&lt;/ul&gt;")).toBe("R&D team\nPython");
  });

  it("never decodes twice in plain HTML: an escaped entity in the text stays as text", () => {
    expect(plainText("<p>Use &amp;lt;b&amp;gt; for bold &amp; more</p>")).toBe("Use &lt;b&gt; for bold & more");
  });
});
