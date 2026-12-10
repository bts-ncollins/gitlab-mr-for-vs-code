import { expect, it, vi } from 'vitest';
import { ProviderRegistry, type Selection } from '../../src/ai/registry';
import { discoverCli } from '../../src/ai/discovery';
import type { AiProvider, ProviderStatus } from '../../src/ai/types';
import type { WorkflowUi } from '../../src/workflow';
const status: ProviderStatus = { id: 'test', name: 'Fixture Provider', available: true, installed: true, authentication: 'authenticated', extension: 'visible-active' };
function fixture() {
  let selection: Selection | undefined = { provider: 'test', model: 'chosen' };
  const provider: AiProvider = { id: 'test', discover: vi.fn(async () => status), generate: vi.fn(async () => ({ title: 'Evidence title', description: 'Evidence description' })) };
  const ui: WorkflowUi = { pick: async () => undefined, input: async () => undefined, description: async () => undefined, confirm: vi.fn(async () => true), preview: vi.fn(async () => {}), error: vi.fn(async () => {}), info: async () => {}, progress: async (_, action) => action(new AbortController().signal) };
  const registry = new ProviderRegistry([provider], ui, { get: () => selection, set: async value => { selection = value; } }, () => true, () => 30);
  const context = { payload: '{"exact":"redacted payload"}', template: '', defaultTitle: '', issues: [], excludedFiles: 0, truncated: false };
  return { provider, ui, registry, context, set: (value: Selection) => { selection = value; } };
}
it('transmits exactly the previewed context only after named-provider consent', async () => {
  const f = fixture(); expect(await f.registry.generate(f.context)).toEqual({ title: 'Evidence title', description: 'Evidence description' });
  expect(f.ui.preview).toHaveBeenCalledWith('AI context preview', f.context.payload);
  expect(f.ui.confirm).toHaveBeenCalledWith('Send repository content to Fixture Provider?', expect.stringContaining('chosen'), 'Send and generate');
  expect(f.provider.generate).toHaveBeenCalledWith(expect.objectContaining({ context: f.context.payload, model: 'chosen' }));
});
it('sends nothing when consent is denied', async () => {
  const f = fixture(); f.ui.confirm = async () => false; await f.registry.generate(f.context); expect(f.provider.generate).not.toHaveBeenCalled();
});
it('never falls back when a saved provider disappears or fails', async () => {
  const f = fixture(); f.set({ provider: 'missing' }); await expect(f.registry.generate(f.context)).rejects.toThrow('explicitly'); expect(f.provider.generate).not.toHaveBeenCalled();
});
it('bounds an unresponsive provider and signals cancellation', async () => {
  const f = fixture(); let aborted = false;
  f.provider.generate = async request => new Promise(() => { request.signal.addEventListener('abort', () => { aborted = true; }); });
  await expect(f.registry.generate(f.context)).rejects.toThrow('timed out'); expect(aborted).toBe(true);
});
it('does not advertise availability based on extension or CLI presence', async () => {
  const result = await discoverCli('test', 'Test', 'fixture', 'visible-active', async () => ({ stdout: 'tool 1.2.3', stderr: '' }));
  expect(result).toMatchObject({ installed: true, available: false, authentication: 'unknown', version: '1.2.3' });
});
it('bounds a model provider that never finishes discovery', async () => {
  const f = fixture(); let aborted = false;
  f.provider.discover = async signal => new Promise(() => { signal?.addEventListener('abort', () => { aborted = true; }); });
  await expect(f.registry.generate(f.context)).rejects.toThrow('timed out');
  expect(aborted).toBe(true); expect(f.ui.confirm).not.toHaveBeenCalled(); expect(f.provider.generate).not.toHaveBeenCalled();
});
it('does not turn discovery cancellation into a provider choice or send content', async () => {
  const f = fixture(); f.ui.pick = vi.fn(async () => undefined);
  const controller = new AbortController();
  f.ui.progress = async (_, action) => action(controller.signal);
  f.provider.discover = async () => { controller.abort(); return new Promise(() => {}); };
  await expect(f.registry.select()).rejects.toThrow('cancelled'); expect(f.ui.pick).not.toHaveBeenCalled();
  expect(f.provider.generate).not.toHaveBeenCalled();
});
