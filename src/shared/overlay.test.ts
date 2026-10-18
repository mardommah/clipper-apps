import { expect, test } from "bun:test";
import { hasOverlay, headlineParts, overlayAss } from "./overlay";

test("headlineParts highlights *words*, leaves an unclosed star literal", () => {
  expect(headlineParts("pilih *tim* yang *tepat")).toEqual([
    { text: "pilih ", highlight: false },
    { text: "tim", highlight: true },
    { text: " yang *tepat", highlight: false },
  ]);
});

test("overlayAss: source top right, headline upper-cased with yellow highlight, no injected tags", () => {
  const ass = overlayAss({ source: "Source: YT/@curhatbang", headline: "dengar *kritik* {\\fs200}rakyat\\N" }, true);
  expect(ass).toContain("PlayResX: 1080");
  expect(ass).toContain(",Source,,0,0,0,,Source: YT/@curhatbang\n");
  expect(ass).toContain(",Headline,,0,0,0,,DENGAR {\\1c&H0000D7FF&}KRITIK{\\1c&H00FFFFFF&} RAKYATN\n");
  expect(ass).not.toContain("FS200");
});

test("empty fields are left out", () => {
  expect(overlayAss({ source: " ", headline: "Judul" }, false)).not.toContain(",Source,,");
  expect(hasOverlay({ source: " ", headline: "{}" })).toBe(false);
  expect(hasOverlay(undefined)).toBe(false);
});

test("with a banner the headline is bottom aligned just above the video box", () => {
  // 1:1 box at y=280 of 1280 -> 420 of 1920 ASS px; 1920 - 420 + 36 = 1536.
  const ass = overlayAss({ source: "", headline: "x" }, true, { ratio: "1:1", top: "#000000", bottom: "#000000" });
  expect(ass).toMatch(/Style: Headline,.*,2,70,70,1536,1$/m);
});
