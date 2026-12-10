import { lstat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function isolated<T>(action: (directory: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), 'gitlab-mr-ai-'));
  try { return await action(directory); }
  finally { await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
}

export async function requireAbsent(paths: readonly string[]): Promise<void> {
  for (const path of paths) {
    try { await lstat(path); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw new Error('AI policy locations could not be verified. Generation is unavailable.'); }
    throw new Error('Managed or system AI configuration is present. This text-only profile cannot verify its execution boundary.');
  }
}
