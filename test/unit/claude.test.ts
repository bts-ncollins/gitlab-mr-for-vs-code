import { expect, it, vi } from 'vitest';
import { access, readFile } from 'node:fs/promises';
import { release } from 'node:os';
import { claudeArguments, ClaudeProvider, parseClaudeOutput } from '../../src/ai/claude';
import type { Runner } from '../../src/process';
vi.mock('../../src/ai/isolation', async importOriginal => ({ ...await importOriginal<typeof import('../../src/ai/isolation')>(), requireAbsent: vi.fn(async () => {}) }));
const content = { title: 'Personalize greetings', description: 'Accept a name. Testing not verified.' };
const output = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, structured_output: content });
const supported = process.platform !== 'darwin' && !/microsoft/i.test(release());
it('disables all built-in tools and MCP rather than relying on approval prompts', () => {
  const args = claudeArguments('/tmp/fixture', 'model; $(command)');
  expect(args[args.indexOf('--tools') + 1]).toBe(''); expect(args[args.indexOf('--disallowedTools') + 1]).toBe('mcp__*');
  expect(args).toContain('--restricted'); expect(args).toContain('--safe-mode'); expect(args).toContain('--strict-mcp-config');
  expect(args).toContain('--no-session-persistence'); expect(args.slice(-2)).toEqual(['--model', 'model; $(command)']);
});
it('requires successful structured content, not a result string or failed session', () => {
  expect(parseClaudeOutput(output)).toEqual(content);
  for (const result of [{ type: 'result', subtype: 'success', is_error: false, result: JSON.stringify(content) }, { type: 'result', subtype: 'error_max_turns', is_error: true, structured_output: content }, null]) expect(() => parseClaudeOutput(JSON.stringify(result))).toThrow();
});
function fixture(remote = 'none configured for this organization') {
  let directory = '', sent = false;
  const runner = vi.fn<Runner>(async (_, args, options) => {
    if (args[0] === '--version') return { stdout: '2.1.337 (Claude Code)', stderr: '' };
    if (args[0] === '-NoProfile') return { stdout: 'absent', stderr: '' };
    if (args[0] === 'auth') return { stdout: JSON.stringify({ loggedIn: true, authMethod: 'claude.ai' }), stderr: '' };
    if (args[0] === 'doctor') return { stdout: `Managed settings (remote): ${remote}`, stderr: '' };
    directory = options!.cwd!; sent = true;
    expect(options!.input).toContain('synthetic evidence'); expect(directory).not.toBe(process.cwd());
    const settings = JSON.parse(await readFile(args[args.indexOf('--settings') + 1]!, 'utf8'));
    expect(settings.disableAllHooks).toBe(true); expect(settings.disableClaudeAiConnectors).toBe(true);
    expect(JSON.parse(await readFile(args[args.indexOf('--mcp-config') + 1]!, 'utf8'))).toEqual({ mcpServers: {} });
    return { stdout: output, stderr: '' };
  });
  return { runner, directory: () => directory, sent: () => sent, adapter: new ClaudeProvider('claude', 'absent-or-disabled', runner) };
}
it.runIf(supported)('reuses subscription authentication and generates only in a cleaned isolated directory', async () => {
  const f = fixture();
  expect(await f.adapter.runQualified({ context: 'synthetic evidence', signal: new AbortController().signal, timeoutMs: 1000 })).toEqual(content);
  expect(f.sent()).toBe(true); await expect(access(f.directory())).rejects.toThrow();
});
it.runIf(supported)('rejects active or unrecognized remote policy before generation', async () => {
  for (const remote of ['loaded', 'fetch failed', 'not fetched — unknown reason']) {
    const f = fixture(remote);
    await expect(f.adapter.runQualified({ context: 'must not send', signal: new AbortController().signal, timeoutMs: 1000 })).rejects.toThrow('remote policy');
    expect(f.sent()).toBe(false);
  }
});
it('rejects an unknown executable version before authentication or generation', async () => {
  const runner = vi.fn<Runner>(async () => ({ stdout: '3.0.0', stderr: '' }));
  await expect(new ClaudeProvider('claude', 'visible-active', runner).runQualified({ context: 'must not send', signal: new AbortController().signal, timeoutMs: 1000 })).rejects.toThrow('version');
  expect(runner).toHaveBeenCalledTimes(1);
});
