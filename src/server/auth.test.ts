import { describe, expect, test } from "bun:test";
import { config } from "./config";
import { isAllowed, parseIdToken } from "./auth";

config.auth.clientId = "cid.apps.googleusercontent.com";
config.auth.allowedEmails.add("owner@example.com");

const now = 1_800_000_000_000;
const token = (claims: object) =>
  `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
const valid = { iss: "https://accounts.google.com", aud: config.auth.clientId, exp: now / 1000 + 60, email: "a@b.c" };

describe("parseIdToken", () => {
  test("accepts Google-issued token for this client", () => {
    expect(parseIdToken(token(valid), now)?.email).toBe("a@b.c");
    expect(parseIdToken(token({ ...valid, iss: "accounts.google.com" }), now)).not.toBeNull();
  });

  test("rejects wrong audience, issuer, expired or garbage", () => {
    expect(parseIdToken(token({ ...valid, aud: "other" }), now)).toBeNull();
    expect(parseIdToken(token({ ...valid, iss: "https://evil.example" }), now)).toBeNull();
    expect(parseIdToken(token({ ...valid, exp: now / 1000 - 1 }), now)).toBeNull();
    expect(parseIdToken("not-a-jwt", now)).toBeNull();
  });
});

test("allowlist is case-insensitive", () => {
  expect(isAllowed("Owner@Example.com")).toBe(true);
  expect(isAllowed("someone@example.com")).toBe(false);
});

test("* trusts every verified account Google lets through", () => {
  config.auth.allowedEmails.add("*");
  expect(isAllowed("anyone@gmail.com")).toBe(true);
  config.auth.allowedEmails.delete("*");
});
