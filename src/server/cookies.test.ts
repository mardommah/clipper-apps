import { describe, expect, test } from "bun:test";
import { parseCookies } from "./cookies";

const line = (domain: string, name: string) => [domain, "TRUE", "/", "TRUE", "1900000000", name, "v"].join("\t");

describe("parseCookies", () => {
  test("keeps YouTube/Google lines incl. #HttpOnly_, drops other sites and comments", () => {
    const text = [
      "# Netscape HTTP Cookie File",
      line(".youtube.com", "LOGIN_INFO"),
      `#HttpOnly_${line(".google.com", "SID")}`,
      line(".bank.example", "session"),
      line(".notyoutube.com", "x"),
    ].join("\r\n");
    const { file, count } = parseCookies(text);
    expect(count).toBe(2);
    expect(file).toContain("LOGIN_INFO");
    expect(file).toContain("#HttpOnly_.google.com");
    expect(file).not.toContain("bank");
    expect(file).not.toContain("notyoutube");
  });

  test("rejects files without YouTube cookies or without sign-in", () => {
    expect(() => parseCookies("hello")).toThrow(/No YouTube cookies/);
    expect(() => parseCookies(line(".youtube.com", "VISITOR_INFO1_LIVE"))).toThrow(/not signed in/);
  });
});
