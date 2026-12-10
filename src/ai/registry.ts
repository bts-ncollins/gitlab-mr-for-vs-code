import type { GenerationContext } from '../context';
import type { AiWorkflow, WorkflowUi } from '../workflow';
import { validateContent, type AiProvider, type ProviderStatus } from './types';
export interface Selection { provider: string; model?: string }
export interface SelectionStore { get(): Selection | undefined; set(selection: Selection): Promise<void> }

async function bounded<T>(signal: AbortSignal, milliseconds: number, action: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, milliseconds);
  let rejectAbort: (() => void) | undefined;
  const cancelled = new Promise<never>((_, reject) => {
    rejectAbort = () => reject(new Error('AI operation cancelled or timed out. Your draft is unchanged.'));
    controller.signal.addEventListener('abort', rejectAbort, { once: true });
  });
  try {
    if (signal.aborted) controller.abort();
    const operation = controller.signal.aborted ? cancelled : action(controller.signal);
    return await Promise.race([operation, cancelled]);
  } finally {
    clearTimeout(timer); signal.removeEventListener('abort', abort);
    if (rejectAbort) controller.signal.removeEventListener('abort', rejectAbort);
  }
}

export class ProviderRegistry implements AiWorkflow {
  constructor(private readonly providers: readonly AiProvider[], private readonly ui: WorkflowUi, private readonly store: SelectionStore, private readonly trusted: () => boolean, private readonly timeout: () => number) {}
  private discover(providers: readonly AiProvider[], ui = this.ui): Promise<ProviderStatus[]> {
    return ui.progress('Discovering AI providers', signal => bounded(signal, Math.min(30000, this.timeout()), innerSignal => Promise.all(providers.map(async provider => {
      try { return await provider.discover(innerSignal); }
      catch { if (innerSignal.aborted) throw new Error('Provider discovery cancelled.'); return { id: provider.id, name: provider.id, available: false, installed: false, authentication: 'unknown' as const, extension: 'absent-or-disabled' as const, reason: 'Discovery failed. Check this provider and retry.' }; }
    }))));
  }
  async select(): Promise<void> {
    if (!this.trusted()) throw new Error('Trust the workspace before discovering AI providers.');
    const states = await this.discover(this.providers);
    const selected = await this.ui.pick('Select AI provider (no automatic fallback)', states.map(value => ({ label: value.name, description: `${value.available ? 'Available' : 'Unavailable'} · auth: ${value.authentication}${value.version ? ` · ${value.version}` : ''} · ${value.reason ?? ''}`, value })));
    if (!selected) return;
    if (!selected.available) { await this.ui.error(selected.reason ?? 'This provider is unavailable.'); return; }
    let model: string | undefined;
    if (selected.models?.length) {
      model = await this.ui.pick('Choose a model', selected.models.map(value => ({ label: value.name, value: value.id })));
      if (model === undefined) return;
    } else {
      model = await this.ui.input('Optional model ID (leave empty for provider default)', this.store.get()?.provider === selected.id ? this.store.get()?.model ?? '' : '', 200, true);
      if (model === undefined) return;
    }
    await this.store.set({ provider: selected.id, model: model || undefined });
  }
  async generate(context: GenerationContext, ui = this.ui) {
    if (!this.trusted()) throw new Error('Trust the workspace before AI generation.');
    if (!this.store.get()) await this.select();
    const selection = this.store.get(); if (!selection) return;
    const provider = this.providers.find(candidate => candidate.id === selection.provider);
    if (!provider) throw new Error('The selected provider is no longer installed. Select a provider explicitly or continue manually.');
    const [status] = await this.discover([provider], ui);
    if (!status) throw new Error('The selected provider could not be discovered.');
    if (!status.available) throw new Error(status.reason ?? 'The selected provider is unavailable.');
    await ui.preview('AI context preview', context.payload);
    if (!await ui.confirm(`Send repository content to ${status.name}?`, `Provider: ${status.name}\nModel: ${selection.model ?? 'provider default'}\nThe displayed context is the exact redacted payload. Redaction cannot detect every secret. ${context.truncated ? 'Context is truncated.' : ''}`, 'Send and generate')) return;
    if (!this.trusted()) throw new Error('Workspace trust changed; no content was sent.');
    return ui.progress(`Generating with ${status.name}`, async signal => {
      const timeoutMs = this.timeout();
      try {
        const content = await bounded(signal, timeoutMs, innerSignal => provider.generate({ context: context.payload, model: selection.model, signal: innerSignal, timeoutMs }));
        return validateContent(content);
      } catch {
        throw new Error('The selected AI provider could not generate valid content, or generation was cancelled/timed out. Check its authentication and quota, retry, or continue manually. No fallback was used.');
      }
    });
  }
}
