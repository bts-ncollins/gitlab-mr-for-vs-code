import { tmpdir } from 'node:os';
import { ProcessError, runProcess, type Runner } from '../process';
import type { ProviderStatus } from './types';
export async function discoverCli(id: string, name: string, executable: string, extension: ProviderStatus['extension'], runner: Runner = runProcess, signal?: AbortSignal): Promise<ProviderStatus> {
  const status: ProviderStatus = { id, name, installed: extension !== 'absent-or-disabled', extension, available: false, authentication: 'unknown' };
  try {
    const output = await runner(executable, ['--version'], { cwd: tmpdir(), signal, maxBytes: 8192, timeoutMs: 10000 });
    const version = /\b\d+\.\d+\.\d+(?:-[\w.-]+)?\b/.exec(output.stdout)?.[0];
    return { ...status, installed: true, version, reason: version ? 'Executable found; safe generation profile has not been qualified.' : 'The executable did not report a recognized version.' };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { ...status, reason: error instanceof ProcessError && error.code === 'invalid-executable' ? error.message : 'Native CLI executable not found or could not be checked. Configure its path or continue manually.' };
  }
}
