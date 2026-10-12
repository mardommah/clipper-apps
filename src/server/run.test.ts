import { expect, test } from "bun:test";

test("run() gives child processes PATH but none of the server's secrets", async () => {
  process.env.SUMOPOD_API_KEY = "secret-for-test";
  const { run } = await import("./run");
  const env = await run(["env"], { timeoutMs: 5_000 });
  expect(env).toContain("PATH=");
  expect(env).not.toContain("secret-for-test");
});

test("run() timeout also kills grandchildren that hold the output pipe", async () => {
  const { run } = await import("./run");
  const started = Date.now();
  await expect(run(["sh", "-c", "sleep 30 & sleep 30; wait"], { timeoutMs: 300 })).rejects.toThrow("timed out");
  expect(Date.now() - started).toBeLessThan(3_000);
});

test("run() returns once the command exits even if a background child lingers", async () => {
  const { run } = await import("./run");
  const started = Date.now();
  expect(await run(["sh", "-c", "echo hi; sleep 30 &"], { timeoutMs: 10_000 })).toBe("hi\n");
  expect(Date.now() - started).toBeLessThan(3_000);
});
