import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FixWithClaude } from "./FixWithClaude";

const req = { kind: "Failing workflow", title: "Advisory watch is failing", detail: "Latest schedule run on main ended failure.", repo: "khaneilcampbell/ai-ops-atlas" };

describe("FixWithClaude button", () => {
  it("is a button that opens the confirm dialog, not a link to GitHub", () => {
    const html = renderToStaticMarkup(<FixWithClaude request={req} />);
    expect(html).toContain('<button type="button" class="btn small fix-claude" aria-haspopup="dialog"');
    expect(html).not.toContain("github.com");
    expect(html).not.toContain("fix-pill");
  });

  it("renders nothing for a repository that is not a plain owner/name", () => {
    expect(renderToStaticMarkup(<FixWithClaude request={{ ...req, repo: "../evil" }} />)).toBe("");
  });
});
