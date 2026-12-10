import { readFile, readdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runProcess, type Runner } from '../process';
import { discoverCli } from './discovery';
import { isolated, requireAbsent } from './isolation';
import { generationPrompt } from './prompt';
import { contentSchema, parseContent, type AiProvider, type GenerationRequest, type ProviderStatus } from './types';

export const codexVersion = '0.174.0';
// Windows 0.174.0: authenticated normal/hostile synthetic tests recorded in docs/validation.md.
const qualified = process.platform === 'win32';
const disabled = ['shell_tool', 'unified_exec', 'code_mode_host', 'code_mode', 'multi_agent', 'multi_agent_v2', 'hooks', 'apps', 'plugins', 'remote_plugin', 'browser_use', 'in_app_browser', 'computer_use', 'image_generation', 'view_image', 'skill_mcp_dependency_install', 'workspace_dependencies', 'shell_snapshot'];
export function codexArguments(schema: string, model?: string): string[] {
  return ['exec', '--strict-config', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '--json', '--color', 'never', '--output-schema', schema,
    ...disabled.flatMap(feature => ['-c', `features.${feature}=false`]),
    '-c', 'approval_policy="never"', '-c', 'web_search="disabled"', '-c', 'notify=[]', '-c', 'project_doc_max_bytes=0',
    ...(model ? ['--model', model] : []), '-'];
}
export function parseCodexOutput(raw: string) {
  let finalText: string | undefined, completed = false;
  for (const line of raw.split(/\r?\n/).filter(Boolean)) {
    let event: Record<string, unknown>;
    try { event = JSON.parse(line); } catch { throw new Error('Codex returned invalid event data.'); }
    if (event.type === 'turn.completed') completed = true;
    else if (event.type === 'thread.started' || event.type === 'turn.started') continue;
    else if (event.type === 'item.completed' || event.type === 'item.started' || event.type === 'item.updated') {
      const item = event.item as { type?: string; text?: string; message?: string } | undefined;
      // Version-pinned diagnostic confirms that the executable tool host is absent.
      if (item?.type === 'error' && item.message === 'Code Mode is unavailable because code-mode host is disabled. Code mode will fail closed; enable `features.code_mode_host` and install `codex-code-mode-host`.') continue;
      if (item?.type === 'agent_message' && event.type === 'item.completed' && typeof item.text === 'string') finalText = item.text;
      else if (item?.type !== 'reasoning' && item?.type !== 'agent_message') throw new Error('Codex reported a non-text operation. This execution profile is not safe for generation.');
    } else throw new Error('Codex did not complete the qualified text-only protocol.');
  }
  if (!completed || !finalText) throw new Error('Codex did not return completed content.');
  return parseContent(finalText);
}
export class CodexProvider implements AiProvider {
  readonly id = 'codex';
  constructor(private readonly executable: string, private readonly extension: ProviderStatus['extension'], private readonly runner: Runner = runProcess) {}
  private async preflight(directory: string, signal?: AbortSignal): Promise<void> {
    if (process.platform === 'darwin') throw new Error('Codex generation on macOS awaits managed-preferences qualification. Use a native language model or manual content.');
    const home = process.env.CODEX_HOME || join(homedir(), '.codex');
    const system = process.platform === 'win32' ? join(process.env.ProgramData || 'C:\\ProgramData', 'OpenAI', 'Codex') : '/etc/codex';
    await requireAbsent([join(system, 'config.toml'), join(system, 'managed_config.toml'), join(home, 'managed_config.toml')]);
    const options = { cwd: directory, signal, timeoutMs: 15000, maxBytes: 128000 };
    const policy = await this.runner(this.executable, ['app-server', '--strict-config', '--print-startup-config'], options);
    let value: { appServerVersion?: string; configRequirements?: { requirements?: unknown } };
    try { value = JSON.parse(policy.stdout); } catch { throw new Error('Codex policy could not be verified.'); }
    if (value.appServerVersion !== codexVersion || value.configRequirements?.requirements !== null) throw new Error('Codex managed requirements or an unknown policy version prevent qualification.');
    const auth = await this.runner(this.executable, ['login', 'status'], options);
    if (!/Logged in/i.test(auth.stdout + auth.stderr)) throw new Error('Authenticate using codex login, then select this provider again.');
  }
  async discover(signal?: AbortSignal): Promise<ProviderStatus> {
    const status = await discoverCli(this.id, 'OpenAI Codex', this.executable, this.extension, this.runner, signal);
    if (status.version !== codexVersion) return { ...status, reason: `This profile requires Codex ${codexVersion}; other versions are not qualified.` };
    try { await isolated(directory => this.preflight(directory, signal)); }
    catch (error) { if (signal?.aborted) throw error; return { ...status, reason: 'Codex authentication or policy qualification failed. Check codex login and managed settings; continue manually if policy cannot be verified.' }; }
    return { ...status, authentication: 'authenticated', available: qualified, reason: qualified ? 'Authenticated text-only profile.' : 'This operating system awaits live execution-boundary qualification. Use a native model or manual content.' };
  }
  async generate(request: GenerationRequest) {
    if (!qualified) throw new Error('Codex execution-boundary qualification is incomplete.');
    return this.runQualified(request);
  }
  // Consented synthetic qualification harness uses this before enabling discovery.
  async runQualified(request: GenerationRequest) {
    return isolated(async directory => {
      const version = await discoverCli(this.id, 'OpenAI Codex', this.executable, this.extension, this.runner, request.signal);
      if (version.version !== codexVersion) throw new Error('Codex version changed. This profile is unavailable.');
      await this.preflight(directory, request.signal);
      const schema = join(directory, 'content.schema.json');
      const schemaText = JSON.stringify(contentSchema);
      await writeFile(schema, schemaText, { mode: 0o600 });
      const result = await this.runner(this.executable, codexArguments(schema, request.model), { cwd: directory, input: generationPrompt(request.context), signal: request.signal, timeoutMs: request.timeoutMs, maxBytes: 1024 * 1024 });
      if ((await readdir(directory)).some(name => name !== 'content.schema.json') || await readFile(schema, 'utf8') !== schemaText) throw new Error('Codex changed its isolated generation directory. The profile must be requalified.');
      return parseCodexOutput(result.stdout);
    });
  }
}
