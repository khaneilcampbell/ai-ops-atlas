import { describe, expect, it } from "vitest";
import { exampleDeck, readPresentation } from "./officeFiles";
import { clampSlide, findInSlides, imageDataUrl, nextMatch, slideImageMime, slideText } from "./slides";

const deck = () =>
  readPresentation(
    exampleDeck([
      { title: "Q4 review", bullets: ["Headline numbers"], notes: "Open with revenue." },
      { title: "Results", bullets: ["Revenue up 18%", "Checkout fixed"] },
      { title: "Pipeline", table: [["Stage", "Value"], ["Won", "$5,100"]], notes: "Mention the wholesale accounts." },
    ]),
  );

describe("Slide viewer rules", () => {
  it("reads every slide's text, tables and notes", async () => {
    const { slides } = await deck();
    expect(slideText(slides[2])).toContain("Won\t$5,100");
    expect(slideText(slides[2])).toContain("wholesale");
    expect(slideText(slides[2], false)).not.toContain("wholesale");
  });

  it("finds words on slides and in notes, ignoring case; under two characters finds nothing", async () => {
    const { slides } = await deck();
    expect(findInSlides(slides, "revenue")).toEqual([1, 2]);
    expect(findInSlides(slides, "WHOLESALE")).toEqual([3]);
    expect(findInSlides(slides, "r")).toEqual([]);
    expect(findInSlides(slides, "nowhere")).toEqual([]);
  });

  it("moves between matches, wrapping around", () => {
    expect(nextMatch([1, 3], 1, 1)).toBe(3);
    expect(nextMatch([1, 3], 3, 1)).toBe(1);
    expect(nextMatch([1, 3], 1, -1)).toBe(3);
    expect(nextMatch([], 1, 1)).toBeNull();
  });

  it("keeps the slide inside the deck", () => {
    expect(clampSlide(-2, 5)).toBe(0);
    expect(clampSlide(9, 5)).toBe(4);
    expect(clampSlide(Number.NaN, 5)).toBe(0);
    expect(clampSlide(3, 0)).toBe(0);
  });

  it("draws only real PNG, JPEG, GIF and WebP pictures, judged by their bytes", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
    expect(slideImageMime(png)).toBe("image/png");
    expect(slideImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(slideImageMime(new TextEncoder().encode('<svg onload="x()">'))).toBeNull(); // SVG named .png
    expect(slideImageMime(new Uint8Array([1, 0, 0, 0, 0x20, 0x45, 0x4d, 0x46]))).toBeNull(); // EMF
    expect(imageDataUrl(png, "image/png")).toBe(`data:image/png;base64,${btoa(String.fromCharCode(...png))}`);
  });
});
