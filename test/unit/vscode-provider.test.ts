import { expect, it, vi } from 'vitest';
const api = vi.hoisted(() => ({ select: vi.fn(), send: vi.fn(), count: vi.fn(async () => 10) }));
vi.mock('vscode', () => ({
  lm: { selectChatModels: api.select },
  LanguageModelChatMessage: { User: (content: string) => ({ content }) },
  LanguageModelError: class extends Error {},
  CancellationTokenSource: class { token = { isCancellationRequested: false }; cancel() { this.token.isCancellationRequested = true; } dispose() {} },
}));
import { VscodeProvider } from '../../src/ai/vscode';
const model = { id: 'local-model', name: 'Local', vendor: 'not-copilot', maxInputTokens: 1000, countTokens: api.count, sendRequest: api.send };
it('discovers every vendor without a Copilot selector', async () => {
  api.select.mockResolvedValue([model]);
  const status = await new VscodeProvider().discover();
  expect(api.select).toHaveBeenCalledWith(); expect(status.models?.[0]?.name).toContain('not-copilot'); expect(status.authentication).toBe('unknown');
});
it('generates with no tools and validates streamed output', async () => {
  api.select.mockResolvedValue([model]);
  api.send.mockResolvedValue({ text: (async function* () { yield '{"title":"Actual change",'; yield '"description":"Testing not verified."}'; })() });
  expect(await new VscodeProvider().generate({ context: '{}', model: model.id, signal: new AbortController().signal, timeoutMs: 1000 })).toEqual({ title: 'Actual change', description: 'Testing not verified.' });
  expect(api.send).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ tools: [] }), expect.anything());
});
it('does not invoke a model after cancellation or an over-budget context', async () => {
  api.send.mockClear(); const controller = new AbortController(); controller.abort();
  await expect(new VscodeProvider().generate({ context: '{}', model: model.id, signal: controller.signal, timeoutMs: 1000 })).rejects.toThrow('cancelled'); expect(api.send).not.toHaveBeenCalled();
  api.count.mockResolvedValueOnce(2000); api.select.mockResolvedValue([model]);
  await expect(new VscodeProvider().generate({ context: '{}', model: model.id, signal: new AbortController().signal, timeoutMs: 1000 })).rejects.toThrow('cannot fit'); expect(api.send).not.toHaveBeenCalled();
});
