import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodeViewer, HtmlViewer, SvgViewer } from "./MoreViewers";

// Phase 7 hardening: active content (HTML, SVG, scripts in code) never becomes live markup.
describe("Phase 3 viewers keep active content inert", () => {
  it("HTML opens in an iframe with an empty sandbox and our no-script policy first", () => {
    const html = renderToStaticMarkup(<HtmlViewer text={'<script>parent.alert(1)</script><form action="https://evil.example"><input></form>'} title="Page" truncated={false} />);
    expect(html).toMatch(/<iframe[^>]+sandbox=""/);
    expect(html).toMatch(/referrerPolicy="no-referrer"/i);
    const srcdoc = /srcDoc="([^"]*)"|srcdoc="([^"]*)"/i.exec(html)!;
    const doc = (srcdoc[1] ?? srcdoc[2]).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
    expect(doc.indexOf("default-src 'none'")).toBeGreaterThan(-1);
    expect(doc.indexOf("default-src 'none'")).toBeLessThan(doc.indexOf("<script>"));
    expect(doc).toContain("form-action 'none'");
    // Nothing from the file lands in the page itself.
    expect(html.replace(/srcdoc="[^"]*"/i, "")).not.toContain("<script");
  });

  it("a truncated HTML file shows its source as text only", () => {
    const html = renderToStaticMarkup(<HtmlViewer text="<script>alert(1)</script>" title="Page" truncated />);
    expect(html).not.toContain("<iframe");
    expect(html).toContain("&lt;script&gt;");
  });

  it("SVG is drawn through an image tag, never inlined", () => {
    const html = renderToStaticMarkup(<SvgViewer text={'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect/></svg>'} title="Badge" truncated={false} />);
    expect(html).toMatch(/<img[^>]+src="data:image\/svg\+xml;charset=utf-8,%3Csvg/);
    expect(html).not.toMatch(/<svg[^>]*onload/);
  });

  it("code is text: markup and secrets in it are never live", () => {
    const html = renderToStaticMarkup(<CodeViewer text={'const k = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";\n// <img src=x onerror=alert(1)>'} ext="js" mime="application/javascript" />);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789");
    expect(html).toContain('class="tk-keyword"');
  });
});
