import { spawn } from 'node:child_process';
import { join } from 'node:path';

export type ProcessCode = 'missing' | 'exit' | 'timeout' | 'cancelled' | 'output-limit' | 'invalid-executable';
export class ProcessError extends Error {
  constructor(public readonly code: ProcessCode, message: string, public readonly status?: number) { super(message); }
}
export interface ProcessOptions {
  cwd?: string; input?: string; signal?: AbortSignal; timeoutMs?: number; maxBytes?: number;
  env?: NodeJS.ProcessEnv;
}
export interface ProcessResult { stdout: string; stderr: string }
export type Runner = (executable: string, args: readonly string[], options?: ProcessOptions) => Promise<ProcessResult>;

// The host launches only native executables. Shell wrappers require shell parsing on Windows.
export const runProcess: Runner = (executable, args, options = {}) => {
  if (!executable || /[\r\n\0]/.test(executable) || /\.(?:cmd|bat|ps1)$/i.test(executable)) {
    return Promise.reject(new ProcessError('invalid-executable', 'Choose a native executable, not a shell script or command string.'));
  }
  if (options.signal?.aborted) return Promise.reject(new ProcessError('cancelled', 'Operation cancelled.'));
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [...args], {
      cwd: options.cwd, shell: false, windowsHide: true, detached: process.platform !== 'win32',
      env: options.env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout: Buffer[] = [], stderr: Buffer[] = [], bytes = 0, finished = false;
    let failure: ProcessError | undefined;
    let killDeadline: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => { clearTimeout(timer); clearTimeout(killDeadline); options.signal?.removeEventListener('abort', cancel); };
    const settle = (error?: Error) => {
      if (finished) return;
      finished = true; cleanup();
      if (error) reject(error); else resolve({ stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') });
      stdout = []; stderr = [];
    };
    const stop = (error: ProcessError) => {
      if (failure || finished) return;
      failure = error;
      if (child.pid) {
        if (process.platform === 'win32') {
          const killer = spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, shell: false, stdio: 'ignore' });
          const killerDeadline = setTimeout(() => killer.kill(), 3000);
          killerDeadline.unref();
          killer.on('error', () => child.kill());
          killer.on('close', code => { clearTimeout(killerDeadline); if (code !== 0) child.kill(); });
        } else {
          try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
        }
      }
      killDeadline = setTimeout(() => { child.kill('SIGKILL'); child.stdout.destroy(); child.stderr.destroy(); child.stdin.destroy(); settle(error); }, 3000);
      killDeadline.unref();
    };
    const cancel = () => stop(new ProcessError('cancelled', 'Operation cancelled.'));
    const timer = setTimeout(() => stop(new ProcessError('timeout', 'The command timed out.')), options.timeoutMs ?? 30000);
    options.signal?.addEventListener('abort', cancel, { once: true });
    const collect = (target: Buffer[], chunk: Buffer) => {
      if (failure) return;
      bytes += chunk.length;
      if (bytes > (options.maxBytes ?? 2 * 1024 * 1024)) stop(new ProcessError('output-limit', 'The command output exceeded the safety limit.'));
      else target.push(chunk);
    };
    child.stdout.on('data', (chunk: Buffer) => collect(stdout, chunk));
    child.stderr.on('data', (chunk: Buffer) => collect(stderr, chunk));
    child.on('error', (error: NodeJS.ErrnoException) => settle(new ProcessError(error.code === 'ENOENT' ? 'missing' : 'exit', error.code === 'ENOENT' ? 'The executable was not found. Check its installation and configured path.' : 'The executable could not be started.')));
    child.on('close', code => {
      if (failure) return settle(failure);
      if (code !== 0) {
        // Keep only the HTTP status, never raw stderr (it can contain credentials).
        const match = /(?:HTTP[ /]|status(?: code)?[: =]+)([45]\d{2})\b/i.exec(Buffer.concat(stderr).toString('utf8'));
        settle(new ProcessError('exit', `The command failed (exit ${code ?? 'unknown'}).`, match ? Number(match[1]) : undefined));
      } else settle();
    });
    child.stdin.on('error', () => { /* Early child exit is handled by close/error, including EPIPE. */ });
    child.stdin.end(options.input ?? '');
    if (options.signal?.aborted) cancel();
  });
};
