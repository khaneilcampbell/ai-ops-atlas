import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JsonViewer, MarkdownViewer, TextViewer } from "./ArtifactViewer";

// Agent files are untrusted: viewers draw them as text and never produce live markup or unsafe links.
describe("Library viewers render untrusted content safely", () => {
  it("Markdown: headings get a contents list, raw HTML stays text, only https links become links", () => {
    const html = renderToStaticMarkup(<MarkdownViewer text={"# Plan\n\n## Storage\n- a\n\n<script>alert(1)</script>\n\n[ok](https://example.com) [bad](javascript:alert(1))\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n"} />);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('href="https://example.com/"');
    expect(html).not.toMatch(/href="javascript/);
    expect(html).toContain('aria-label="Contents"');
    expect(html).toContain("<table>");
  });

  it("JSON: shows a summary taken from the file and redacts secrets", () => {
    const html = renderToStaticMarkup(<JsonViewer value={{ summary: "All checks passed.", token: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789" }} raw="{}" />);
    expect(html).toContain("Summary, from the file");
    expect(html).toContain("All checks passed.");
    expect(html).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
  });

  it("Text reports: detected sections become an outline and the text is kept", () => {
    const html = renderToStaticMarkup(<TextViewer text={"REPORT\n======\n\nEXECUTIVE SUMMARY\nAll good.\n\nFINDINGS\nNone.\n"} mode="report" />);
    expect(html).toContain('aria-label="Sections in this file"');
    expect(html).toContain("All good.");
  });
});
