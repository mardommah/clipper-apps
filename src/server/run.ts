/**
 * Run an external command (yt-dlp, ffmpeg) with an argv array — never a shell
 * string, so user input can't inject commands.
 */
export async function run(
  cmd: string[],
  opts: { timeoutMs: number; cwd?: string }
): Promise<string> {
  const proc = Bun.spawn(cmd, { cwd: opts.cwd, stdout: "pipe", stderr: "pipe" });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill();
  }, opts.timeoutMs);

  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  clearTimeout(timer);

  if (timedOut) throw new Error(`${cmd[0]} timed out after ${opts.timeoutMs / 1000}s`);
  if (code !== 0) {
    const tail = stderr.trim().split("\n").slice(-3).join(" | ");
    throw new Error(`${cmd[0]} exited ${code}: ${tail}`);
  }
  return stdout;
}
