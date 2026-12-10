import { discoverCli } from './discovery';
import type { AiProvider, GenerationRequest, ProviderStatus } from './types';
export class ClineProvider implements AiProvider {
  readonly id = 'cline';
  constructor(private readonly executable: string, private readonly extension: ProviderStatus['extension']) {}
  async discover(signal?: AbortSignal) {
    const status = await discoverCli(this.id, 'Cline', this.executable, this.extension, undefined, signal);
    return { ...status, available: false, reason: 'Cline generation is unavailable: its public task API lacks a text-result/per-call tool boundary, and a safe auth-reusing CLI/SDK route has not been verified. See docs/providers.md.' };
  }
  async generate(_request: GenerationRequest): Promise<never> { throw new Error('Cline has no qualified text-only integration in this release. Select another provider explicitly or continue manually.'); }
}
