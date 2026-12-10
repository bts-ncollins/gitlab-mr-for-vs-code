import { readFile, readdir, writeFile } from 'node:fs/promises';
import { release } from 'node:os';
import { join } from 'node:path';
import { runProcess, type Runner } from '../process';
import { discoverCli } from './discovery';
import { isolated, requireAbsent } from './isolation';
import { generationPrompt } from './prompt';
import { contentSchema, validateContent, type AiProvider, type GenerationRequest, type ProviderStatus } from './types';
export const claudeVersion = '2.1.337';
// Windows 2.1.337: authenticated normal/hostile synthetic tests recorded in docs/validation.md.
const qualified = process.platform === 'win32';
export function claudeArguments(directory: string, model?: string): string[] {
  return ['--print', '--safe-mode', '--restricted', '--tools', '', '--disallowedTools', 'mcp__*', '--strict-mcp-config', '--mcp-config', join(directory, 'mcp.json'), '--disable-slash-commands', '--settings', join(directory, 'settings.json'), '--no-session-persistence', '--output-format', 'json', '--json-schema', JSON.stringify(contentSchema), ...(model ? ['--model', model] : [])];
}
export function parseClaudeOutput(raw: string) {
  let result: { type?: string; subtype?: string; is_error?: boolean; structured_output?: unknown };
  try { result = JSON.parse(raw); } catch { throw new Error('Claude returned invalid structured output.'); }
  if (result?.type !== 'result' || result.subtype !== 'success' || result.is_error !== false) throw new Error('Claude did not complete generation successfully.');
  return validateContent(result.structured_output);
}
export class ClaudeProvider implements AiProvider {
  readonly id = 'claude';
  constructor(private readonly executable: string, private readonly extension: ProviderStatus['extension'], private readonly runner: Runner = runProcess) {}
  private async preflight(directory: string, signal?: AbortSignal): Promise<void> {
    if (process.platform === 'darwin' || /microsoft/i.test(release())) throw new Error('Claude generation on macOS/WSL awaits managed-policy qualification. Use a native model or manual content.');
    const system = process.platform === 'win32' ? 'C:\\Program Files\\ClaudeCode' : '/etc/claude-code';
    await requireAbsent(['managed-settings.json', 'managed-settings.d', 'managed-mcp.json'].map(name => join(system, name)));
    const options = { cwd: directory, signal, timeoutMs: 15000, maxBytes: 128000 };
    if (process.platform === 'win32') {
      // Fixed script: no repository data or configuration values are interpolated.
      const probe = await this.runner(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop'; if ((Test-Path -LiteralPath 'HKLM:\\SOFTWARE\\Policies\\ClaudeCode') -or (Test-Path -LiteralPath 'HKCU:\\SOFTWARE\\Policies\\ClaudeCode')) { 'managed' } else { 'absent' }"], options);
      if (probe.stdout.trim() !== 'absent') throw new Error('Claude managed registry policy prevents text-only qualification.');
    }
    const auth = await this.runner(this.executable, ['auth', 'status', '--json'], options);
    let status: { loggedIn?: boolean; authMethod?: string };
    try { status = JSON.parse(auth.stdout); } catch { throw new Error('Claude authentication status could not be verified.'); }
    if (!status.loggedIn || !['claude.ai', 'oauth_token'].includes(status.authMethod ?? '')) throw new Error('Sign in using claude auth login. This profile reuses a Claude subscription login.');
    const doctor = await this.runner(this.executable, ['doctor'], options);
    const lines = doctor.stdout.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith('Managed settings (remote):'));
    if (lines.length !== 1 || !['Managed settings (remote): none configured for this organization', 'Managed settings (remote): not fetched — requires an Enterprise or Team subscription'].includes(lines[0]!)) throw new Error('Claude remote policy is present or cannot be verified. Text-only generation is unavailable.');
  }
  async discover(signal?: AbortSignal): Promise<ProviderStatus> {
    const status = await discoverCli(this.id, 'Anthropic Claude Code', this.executable, this.extension, this.runner, signal);
    if (status.version !== claudeVersion) return { ...status, reason: `This profile requires Claude Code ${claudeVersion}; other versions are not qualified.` };
    try { await isolated(directory => this.preflight(directory, signal)); }
    catch (error) { if (signal?.aborted) throw error; return { ...status, reason: 'Claude subscription authentication or managed-policy qualification failed. Check claude auth status and claude doctor, or continue manually.' }; }
    return { ...status, authentication: 'authenticated', available: qualified, reason: qualified ? 'Authenticated text-only profile.' : 'This operating system awaits live execution-boundary qualification. Use a native model or manual content.' };
  }
  async generate(request: GenerationRequest) {
    if (!qualified) throw new Error('Claude execution-boundary qualification is incomplete.');
    return this.runQualified(request);
  }
  async runQualified(request: GenerationRequest) {
    return isolated(async directory => {
      const version = await discoverCli(this.id, 'Anthropic Claude Code', this.executable, this.extension, this.runner, request.signal);
      if (version.version !== claudeVersion) throw new Error('Claude version changed. This profile is unavailable.');
      await this.preflight(directory, request.signal);
      const settings = JSON.stringify({ disableAllHooks: true, disableClaudeAiConnectors: true });
      const mcp = '{"mcpServers":{}}';
      await writeFile(join(directory, 'settings.json'), settings, { mode: 0o600 });
      await writeFile(join(directory, 'mcp.json'), mcp, { mode: 0o600 });
      const result = await this.runner(this.executable, claudeArguments(directory, request.model), { cwd: directory, input: generationPrompt(request.context), signal: request.signal, timeoutMs: request.timeoutMs, maxBytes: 1024 * 1024 });
      if ((await readdir(directory)).some(name => !['settings.json', 'mcp.json'].includes(name)) || await readFile(join(directory, 'settings.json'), 'utf8') !== settings || await readFile(join(directory, 'mcp.json'), 'utf8') !== mcp) throw new Error('Claude changed its isolated generation directory. The profile must be requalified.');
      return parseClaudeOutput(result.stdout);
    });
  }
}
