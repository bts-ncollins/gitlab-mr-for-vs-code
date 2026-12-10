import { expect, it, vi } from 'vitest';
import { access, readFile } from 'node:fs/promises';
import { codexArguments, CodexProvider, parseCodexOutput } from '../../src/ai/codex';
import type { Runner } from '../../src/process';
vi.mock('../../src/ai/isolation', async importOriginal => ({ ...await importOriginal<typeof import('../../src/ai/isolation')>(), requireAbsent: vi.fn(async () => {}) }));
const content = { title: 'Personalize greetings', description: 'Accept a name. Testing not verified.' };
const events = (value: unknown = content) => [{ type: 'thread.started' }, { type: 'turn.started' }, { type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(value) } }, { type: 'turn.completed' }].map(event => JSON.stringify(event)).join('\n');
it('passes a literal model and removes execution capabilities without disabling the sandbox', () => {
  const args = codexArguments('/tmp/schema.json', 'model; $(command)');
  expect(args.slice(-3)).toEqual(['--model', 'model; $(command)', '-']);
  expect(args).toContain('features.shell_tool=false'); expect(args).toContain('features.code_mode_host=false'); expect(args).toContain('features.hooks=false');
  expect(args[args.indexOf('--sandbox') + 1]).toBe('read-only'); expect(args).toContain('approval_policy="never"');
});
it('accepts only completed validated text and rejects tool events and incomplete turns', () => {
  expect(parseCodexOutput(events())).toEqual(content);
  for (const type of ['command_execution', 'mcp_tool_call', 'file_change']) {
    expect(() => parseCodexOutput(JSON.stringify({ type: 'item.completed', item: { type } }) + '\n' + events())).toThrow('non-text');
  }
  expect(() => parseCodexOutput(events({ title: '', description: '' }))).toThrow('invalid');
  expect(() => parseCodexOutput(events().split('\n').slice(0, -1).join('\n'))).toThrow('completed');
});
it.runIf(process.platform !== 'darwin')('rechecks policy and version, sends stdin from isolation, and cleans up', async () => {
  let directory = '', sent = false;
  const runner: Runner = async (_, args, options) => {
    if (args[0] === '--version') return { stdout: 'codex-cli 0.174.0', stderr: '' };
    if (args[0] === 'app-server') return { stdout: JSON.stringify({ appServerVersion: '0.174.0', configRequirements: { requirements: null } }), stderr: '' };
    if (args[0] === 'login') return { stdout: '', stderr: 'Logged in using ChatGPT' };
    directory = options!.cwd!; sent = true;
    expect(directory).not.toBe(process.cwd()); expect(options!.input).toContain('synthetic evidence');
    const schema = args[args.indexOf('--output-schema') + 1]!;
    expect(JSON.parse(await readFile(schema, 'utf8')).required).toEqual(['title', 'description']);
    return { stdout: events(), stderr: '' };
  };
  expect(await new CodexProvider('codex', 'absent-or-disabled', runner).runQualified({ context: 'synthetic evidence', signal: new AbortController().signal, timeoutMs: 1000 })).toEqual(content);
  expect(sent).toBe(true); await expect(access(directory)).rejects.toThrow();
});
it('rejects unknown versions before generation', async () => {
  const runner = vi.fn<Runner>(async () => ({ stdout: 'codex-cli 0.999.0', stderr: '' }));
  await expect(new CodexProvider('codex', 'visible-active', runner).runQualified({ context: 'must not send', signal: new AbortController().signal, timeoutMs: 1000 })).rejects.toThrow('version');
  expect(runner).toHaveBeenCalledTimes(1);
});
it.runIf(process.platform !== 'darwin')('rejects managed requirements before sending context', async () => {
  const runner = vi.fn<Runner>(async (_, args) => ({ stdout: args[0] === '--version' ? 'codex-cli 0.174.0' : JSON.stringify({ appServerVersion: '0.174.0', configRequirements: { requirements: { hooks: {} } } }), stderr: '' }));
  await expect(new CodexProvider('codex', 'visible-active', runner).runQualified({ context: 'must not send', signal: new AbortController().signal, timeoutMs: 1000 })).rejects.toThrow('requirements');
  expect(runner.mock.calls.some(([, args]) => args[0] === 'exec')).toBe(false);
});
