// Bun.spawn would hand children all of process.env, which includes every secret Bun loaded
// from .env. yt-dlp/ffmpeg/OpenCV parse untrusted media, so they only get what they need.
const CHILD_ENV_KEYS = ["PATH", "HOME", "LANG", "LC_ALL", "TZ", "TMPDIR", "XDG_CACHE_HOME", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY"];
const childEnv = Object.fromEntries(
  CHILD_ENV_KEYS.flatMap((key) => (process.env[key] ? [[key, process.env[key]!]] : []))
);

/**
 * Run an external command (yt-dlp, ffmpeg) with an argv array — never a shell
 * string, so user input can't inject commands.
 */
const KILL_GRACE_MS = 5_000;

/** Signal the child's whole process group (yt-dlp runs ffmpeg/deno as its own children). */
function killGroup(pid: number, signal: NodeJS.Signals) {
  try {
    process.kill(-pid, signal);
  } catch {
    // group already gone
  }
}

export async function run(
  cmd: string[],
  opts: { timeoutMs: number; cwd?: string }
): Promise<string> {
  // Own process group, so a timeout can kill grandchildren too. Before this, a killed yt-dlp left
  // its ffmpeg holding stdout open: run() never returned and the single job slot stayed taken.
  const proc = Bun.spawn(cmd, { cwd: opts.cwd, env: childEnv, stdout: "pipe", stderr: "pipe", detached: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    killGroup(proc.pid, "SIGTERM");
    setTimeout(() => killGroup(proc.pid, "SIGKILL"), KILL_GRACE_MS).unref();
  }, opts.timeoutMs);

  const stdoutText = new Response(proc.stdout).text();
  const stderrText = new Response(proc.stderr).text();
  const code = await proc.exited;
  clearTimeout(timer);
  // Leftover descendants would keep the pipes (and this job) alive: end them, then read what's there.
  killGroup(proc.pid, "SIGKILL");
  const [stdout, stderr] = await Promise.all([
    Promise.race([stdoutText, Bun.sleep(KILL_GRACE_MS).then(() => "")]),
    Promise.race([stderrText, Bun.sleep(KILL_GRACE_MS).then(() => "")]),
  ]);

  if (timedOut) throw new Error(`${cmd[0]} timed out after ${opts.timeoutMs / 1000}s`);
  if (code !== 0) {
    const tail = stderr.trim().split("\n").slice(-3).join(" | ");
    throw new Error(`${cmd[0]} exited ${code}: ${tail}`);
  }
  return stdout;
}
