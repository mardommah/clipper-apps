import { expect, test } from "bun:test";
import { anchorOf, defaultTexts, hasText, headlineParts, legacyTexts, newTextLayer, overlayAss, refillTexts, textLayerCss } from "./overlay";

test("headlineParts highlights *words*, leaves an unclosed star literal", () => {
  expect(headlineParts("pilih *tim* yang *tepat")).toEqual([
    { text: "pilih ", highlight: false },
    { text: "tim", highlight: true },
    { text: " yang *tepat", highlight: false },
  ]);
});

test("overlayAss: one style per layer, upper case before tags, highlight colour, no injected tags", () => {
  const ass = overlayAss(legacyTexts({ source: "Source: YT/@curhatbang", headline: "dengar *kritik* {\\fs200}rakyat\\N" }), true);
  expect(ass).toContain("PlayResX: 1080");
  expect(ass).toMatch(/^Style: T0,Arial,34,&H00FFFFFF,/m);
  expect(ass).toMatch(/^Style: T1,Arial,66,/m);
  // Source: top right slot = anchor 9 at the edge margin.
  expect(ass).toContain("{\\an9\\pos(1032,48)}Source: YT/@curhatbang\n");
  expect(ass).toContain("DENGAR {\\1c&H0000D7FF&}KRITIK{\\1c&H00FFFFFF&} RAKYATN\n");
  expect(ass).not.toContain("FS200");
});

test("custom position, box style and line breaks", () => {
  const layer = { ...newTextLayer("text", "satu\ndua"), slot: "custom" as const, x: 0.25, y: 0.75, align: 1 };
  layer.style = { ...layer.style, box: "#112233" };
  const ass = overlayAss([layer], false);
  expect(ass).toContain("{\\an1\\pos(480,810)}satu\\Ndua\n");
  // BorderStyle 3, box colour in OutlineColour (BGR).
  expect(ass).toMatch(/^Style: T0,Arial,42,&H00FFFFFF,&H00FFFFFF,&H00332211,&H80000000,1,0,0,0,100,100,0,0,3,13,0,/m);
  // Left anchored at x=480: wraps before the right edge (1920 - 36 - 480 = 1404 wide).
  expect(ass).toMatch(/,T0,,0,516,0,,/);
});

test("empty layers are left out", () => {
  const ass = overlayAss([newTextLayer("source", " "), newTextLayer("headline", "Judul")], false);
  expect(ass).not.toContain("Style: T0");
  expect(ass).toContain("Style: T1");
  expect(hasText([newTextLayer("text", "{}")])).toBe(false);
  expect(hasText(undefined)).toBe(false);
});

test("above/below video follow the banner box", () => {
  const headline = newTextLayer("headline", "x");
  // 1:1 box at y=280 of 1280 -> 420 of 1920 ASS px; 36 px above, bottom aligned.
  expect(anchorOf(headline, true, { ratio: "1:1", top: "#000000", bottom: "#000000" })).toEqual({ x: 540, y: 384, align: 2 });
  expect(anchorOf({ ...headline, slot: "below-video" }, true, { ratio: "1:1", top: "#000000", bottom: "#000000" })).toEqual({ x: 540, y: 1536, align: 8 });
  // No banner: top centre under the credit row.
  expect(anchorOf(headline, true)).toEqual({ x: 540, y: 130, align: 8 });
});

test("preview css uses the same anchor as the render", () => {
  const css = textLayerCss(newTextLayer("source", "a"), true);
  expect(css.left).toBe(`${(1032 / 1080) * 100}%`);
  expect(css.transform).toBe("translate(-100%, 0%)");
  expect(css.textAlign).toBe("right");
});

test("refillTexts keeps layout and extra text, swaps credit and headline", () => {
  const layout = [...defaultTexts("@lama"), { ...newTextLayer("text", "Part 1"), slot: "bottom" as const }];
  layout[1].text = "old headline";
  const next = refillTexts(layout, "@baru", "");
  expect(next.map((t) => t.text)).toEqual(["Source: YT/@baru", "", "Part 1"]);
  expect(next[2].slot).toBe("bottom");
  expect(next[0].id).not.toBe(layout[0].id);
  next[0].style.size = 99;
  expect(layout[0].style.size).toBe(34);
});
