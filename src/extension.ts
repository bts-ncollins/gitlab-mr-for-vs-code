import * as vscode from 'vscode';
import { GitReader, type GitExtension } from './git';
import { GitLabClient } from './gitlab';
import { message, runCreation } from './workflow';
import { createNativeUi } from './vscode-ui';
import { ProviderRegistry, type Selection } from './ai/registry';
import { VscodeProvider } from './ai/vscode';
import { CodexProvider } from './ai/codex';
import { ClaudeProvider } from './ai/claude';
import { ClineProvider } from './ai/cline';
import type { ProviderStatus } from './ai/types';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const nativeUi = createNativeUi(context);
  const gitExtension = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!gitExtension) throw new Error('Enable the built-in VS Code Git extension.');
  const api = (await gitExtension.activate()).getAPI(1);
  const config = () => vscode.workspace.getConfiguration('gitlabMr');
  const observed = (id: string): ProviderStatus['extension'] => { const extension = vscode.extensions.getExtension(id); return extension ? extension.isActive ? 'visible-active' : 'visible-inactive' : 'absent-or-disabled'; };
  const registry = () => new ProviderRegistry([
    new VscodeProvider(), new CodexProvider(config().get('codexPath', 'codex'), observed('openai.chatgpt')),
    new ClaudeProvider(config().get('claudePath', 'claude'), observed('anthropic.claude-code')),
    new ClineProvider(config().get('clinePath', 'cline'), observed('saoudrizwan.claude-dev')),
  ], nativeUi, { get: () => context.globalState.get<Selection>('aiSelection'), set: async value => context.globalState.update('aiSelection', value) }, () => vscode.workspace.isTrusted, () => Math.max(10, Math.min(600, config().get('generationTimeoutSeconds', 120))) * 1000);
  let running = false;
  context.subscriptions.push(vscode.commands.registerCommand('gitlabMr.selectAiProvider', async () => { try { await registry().select(); } catch (error) { await nativeUi.error(message(error)); } }));
  context.subscriptions.push(vscode.commands.registerCommand('gitlabMr.create', async (sourceControl?: vscode.SourceControl) => {
    if (running) { await nativeUi.info('A merge request creation flow is already open. Finish or cancel it first.'); return; }
    running = true;
    try {
      await runCreation({ ui: nativeUi, repositories: () => api.repositories, trusted: () => vscode.workspace.isTrusted,
        git: repo => new GitReader(api.git.path, repo.rootUri.fsPath),
        gitlab: (choice, repo) => new GitLabClient(config().get('glabPath', 'glab'), choice, repo.rootUri.fsPath),
        contextOptions: () => ({ limit: Math.max(8000, Math.min(256000, config().get('contextLimit', 64000))), instructionsPath: config().get('instructionsPath', '.gitlab/mr-generation.md'), excludePatterns: config().get<string[]>('excludePatterns', []) }),
        ai: registry(),
      }, sourceControl?.rootUri?.fsPath);
    } catch (error) { await nativeUi.error(message(error)); }
    finally { running = false; }
  }));
}
