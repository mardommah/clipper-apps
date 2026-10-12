import { expect, test } from "bun:test";
import { parseIsoDuration, speaks } from "./trending";

test("parseIsoDuration", () => {
  expect(parseIsoDuration("PT1H2M3S")).toBe(3723);
  expect(parseIsoDuration("PT4M")).toBe(240);
  expect(parseIsoDuration("PT45S")).toBe(45);
  expect(parseIsoDuration("P1DT2H")).toBe(93600);
  expect(parseIsoDuration("P0D")).toBe(0); // live
});

test("speaks: audio language wins, metadata only when audio unset", () => {
  expect(speaks({ audioLanguage: "id", metaLanguage: "id" }, "id")).toBe(true);
  expect(speaks({ audioLanguage: "en-US", metaLanguage: "id" }, "id")).toBe(false);
  expect(speaks({ audioLanguage: "zxx", metaLanguage: "id" }, "id")).toBe(true);
  expect(speaks({ metaLanguage: "id-ID" }, "id")).toBe(true);
  expect(speaks({ metaLanguage: "en" }, "id")).toBe(false);
  expect(speaks({}, "id")).toBe(false);
});
