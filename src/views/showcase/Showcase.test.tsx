import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHAPTERS, FLAGSHIP } from "../../showcase/snapshot";
import { Showcase } from "./Showcase";

const noop = () => {};
const render = (start: number) => renderToStaticMarkup(<Showcase onClose={noop} onOpenCity={noop} start={start} />);

describe("Atlas Showcase (guided tour, read-only)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders every chapter without a network call or a stored write", () => {
    const fetchSpy = vi.fn();
    const setItem = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubGlobal("localStorage", { getItem: () => null, setItem, removeItem: setItem, clear: setItem, key: () => null, length: 0 });
    CHAPTERS.forEach((c, i) => {
      const html = render(i);
      expect(html).toContain(`Chapter ${i + 1} of ${CHAPTERS.length}`);
      expect(html).toContain("Showcase · read-only");
      expect(html.length, c.id).toBeGreaterThan(500);
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it("says the city is a visualization, and the flagship says pending until a live run is recorded", () => {
    expect(render(1)).toContain("visualization");
    const flagship = render(CHAPTERS.findIndex((c) => c.id === "flagship"));
    expect(flagship).toContain(FLAGSHIP.liveRun ? FLAGSHIP.liveRun.result : "Live run pending");
    expect(flagship).toContain("fictional");
  });
});
