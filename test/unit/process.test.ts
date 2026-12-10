import { describe, expect, it } from 'vitest';
import { runProcess } from '../../src/process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('safe process boundary', () => {
  it('passes metacharacters literally and sends stdin without a shell', async () => {
    const value = '$(whoami); & | "quoted"\nnext';
    const result = await runProcess(process.execPath, ['-e', 'process.stdin.on("data",d=>process.stdout.write(JSON.stringify([process.argv[1],d.toString()])))', value], { input: value });
    expect(JSON.parse(result.stdout)).toEqual([value, value]);
  });
  it('bounds output and terminates a noisy process', async () => {
    await expect(runProcess(process.execPath, ['-e', 'setInterval(()=>process.stdout.write("x".repeat(1024)),1)'], { maxBytes: 100 })).rejects.toMatchObject({ code: 'output-limit' });
  });
  it('times out and honours cancellation', async () => {
    await expect(runProcess(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeoutMs: 40 })).rejects.toMatchObject({ code: 'timeout' });
    const controller = new AbortController();
    controller.abort();
    await expect(runProcess(process.execPath, ['-e', 'process.exit(0)'], { signal: controller.signal })).rejects.toMatchObject({ code: 'cancelled' });
  });
  it('does not leak raw child output in errors', async () => {
    await expect(runProcess(process.execPath, ['-e', 'console.error("secret-token");process.exit(1)'])).rejects.toMatchObject({ message: 'The command failed (exit 1).', code: 'exit' });
  });
  it('cancels a running process and its spawned child', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mr-process-'));
    const pidFile = join(directory, 'child.pid');
    const controller = new AbortController();
    let descendant = 0;
    const operation = runProcess(process.execPath, ['-e', 'const {spawn}=require("node:child_process"); const fs=require("node:fs"); const child=spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore"}); fs.writeFileSync(process.argv[1],String(child.pid)); setInterval(()=>{},1000);', pidFile], { signal: controller.signal, timeoutMs: 10000 });
    // Attach the rejection handler before triggering abort.
    const outcome = operation.then(() => 'success', (error: { code: string }) => error.code);
    try {
      const deadline = Date.now() + 5000;
      while (!descendant && Date.now() < deadline) {
        descendant = Number(await readFile(pidFile, 'utf8').catch(() => '0'));
        if (!descendant) await new Promise(resolve => setTimeout(resolve, 25));
      }
      expect(descendant).toBeGreaterThan(0);
      controller.abort(); expect(await outcome).toBe('cancelled');
      const stopped = () => { try { process.kill(descendant, 0); return false; } catch { return true; } };
      const stopDeadline = Date.now() + 3000;
      while (!stopped() && Date.now() < stopDeadline) await new Promise(resolve => setTimeout(resolve, 25));
      expect(stopped()).toBe(true);
    } finally {
      controller.abort(); await outcome;
      if (descendant) { try { process.kill(descendant, 'SIGKILL'); } catch { /* Already stopped. */ } }
      await rm(directory, { recursive: true, force: true });
    }
  });
});
