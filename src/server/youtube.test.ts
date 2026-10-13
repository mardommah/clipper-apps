import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { uploadVideo } from "./youtube";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const meta = { title: "Clip", description: "", tags: [], privacy: "private" as const };
const SESSION = "https://upload.example/session";

/** Fake YouTube resumable endpoint; `script` decides each PUT's answer. */
function fakeYoutube(size: number, script: (put: number, range: string) => Response | "drop") {
  const ranges: string[] = [];
  let puts = 0;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (init?.method === "POST") {
      expect(headers.get("X-Upload-Content-Length")).toBe(String(size));
      return new Response(null, { status: 200, headers: { location: SESSION } });
    }
    expect(String(url)).toBe(SESSION);
    const range = headers.get("Content-Range")!;
    ranges.push(range);
    const answer = script(puts++, range);
    if (answer === "drop") throw new TypeError("network down");
    return answer;
  }) as typeof fetch;
  return ranges;
}

async function tempClip(size: number) {
  const path = join(tmpdir(), `yt-test-${crypto.randomUUID()}.mp4`);
  await Bun.write(path, new Uint8Array(size));
  return path;
}

const MB = 1024 * 1024;
const done = () => Response.json({ id: "abc123" });
const resume = (last: number) => new Response(null, { status: 308, headers: { range: `bytes=0-${last}` } });

test("uploads in 8 MiB chunks and returns the video id", async () => {
  const size = 10 * MB;
  const ranges = fakeYoutube(size, (put) => (put === 0 ? resume(8 * MB - 1) : done()));
  const id = await uploadVideo(await tempClip(size), meta, async () => "tok", () => {});
  expect(id).toBe("abc123");
  expect(ranges).toEqual([`bytes 0-${8 * MB - 1}/${size}`, `bytes ${8 * MB}-${size - 1}/${size}`]);
});

test("after a dropped connection, asks how much arrived and resumes from there", async () => {
  const size = 10 * MB;
  const ranges = fakeYoutube(size, (put) => {
    if (put === 0) return "drop";
    if (put === 1) return resume(4 * MB - 1); // probe: only 4 MiB made it
    return done();
  });
  const id = await uploadVideo(await tempClip(size), meta, async () => "tok", () => {});
  expect(id).toBe("abc123");
  expect(ranges).toEqual([`bytes 0-${8 * MB - 1}/${size}`, `bytes */${size}`, `bytes ${4 * MB}-${size - 1}/${size}`]);
});

test("quota errors are not retried and say what to do", async () => {
  fakeYoutube(MB, () => Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 }));
  await expect(uploadVideo(await tempClip(MB), meta, async () => "tok", () => {})).rejects.toThrow("quota");
});
