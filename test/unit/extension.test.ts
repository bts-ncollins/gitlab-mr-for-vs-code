import { beforeEach, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
const fixtures = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => Promise<void>>(),
  run: vi.fn(), info: vi.fn(async () => {}), error: vi.fn(async () => {}),
}));
vi.mock('vscode', () => ({
  extensions: { getExtension: (id: string) => id === 'vscode.git' ? { activate: async () => ({ getAPI: () => ({ repositories: [], git: { path: 'git' } }) }) } : undefined },
  commands: { registerCommand: (id: string, action: (...args: unknown[]) => Promise<void>) => { fixtures.commands.set(id, action); return { dispose() {} }; } },
  workspace: { isTrusted: true, getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }) },
}));
vi.mock('../../src/vscode-ui', () => ({ createNativeUi: () => ({ info: fixtures.info, error: fixtures.error }) }));
vi.mock('../../src/workflow', async importOriginal => ({ ...await importOriginal<typeof import('../../src/workflow')>(), runCreation: fixtures.run }));
import { activate } from '../../src/extension';
beforeEach(() => { fixtures.commands.clear(); fixtures.run.mockReset(); fixtures.info.mockClear(); fixtures.error.mockClear(); });
async function creationCommand() {
  await activate({ subscriptions: [], globalState: { get: () => undefined, update: async () => {} } } as unknown as vscode.ExtensionContext);
  return fixtures.commands.get('gitlabMr.create')!;
}
it('runs one creation flow per extension host and accepts another after completion', async () => {
  let finish!: () => void;
  fixtures.run.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; })).mockResolvedValue(undefined);
  const command = await creationCommand();
  const first = command({ rootUri: { fsPath: '/selected' } });
  await command();
  expect(fixtures.run).toHaveBeenCalledTimes(1);
  expect(fixtures.run).toHaveBeenCalledWith(expect.anything(), '/selected');
  expect(fixtures.info).toHaveBeenCalledWith(expect.stringContaining('already open'));
  finish(); await first; await command(); expect(fixtures.run).toHaveBeenCalledTimes(2);
});
it('releases the creation guard after a failed workflow', async () => {
  fixtures.run.mockRejectedValueOnce(new Error('Branch changed. Restart creation.')).mockResolvedValue(undefined);
  const command = await creationCommand(); await command(); await command();
  expect(fixtures.run).toHaveBeenCalledTimes(2);
  expect(fixtures.error).toHaveBeenCalledWith('Branch changed. Restart creation.');
});
