import { expect, test } from "bun:test";

test("run() gives child processes PATH but none of the server's secrets", async () => {
  process.env.SUMOPOD_API_KEY = "secret-for-test";
  const { run } = await import("./run");
  const env = await run(["env"], { timeoutMs: 5_000 });
  expect(env).toContain("PATH=");
  expect(env).not.toContain("secret-for-test");
});
