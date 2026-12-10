import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { GitReader, type GitExtension, type GitRepository } from '../../src/git';
import { runCreation, type WorkflowUi } from '../../src/workflow';
import type { CreateInput, GitLabClient } from '../../src/gitlab';

export async function run(): Promise<void> {
  assert.equal(vscode.extensions.getExtension('GitHub.copilot'), undefined, 'Copilot must be absent in the isolated profile');
  const extension = vscode.extensions.getExtension('ncollins.gitlab-mr-for-vscode');
  assert.ok(extension); await extension.activate();
  const commands = await vscode.commands.getCommands(true);
  assert.ok(commands.includes('gitlabMr.create')); assert.ok(commands.includes('gitlabMr.selectAiProvider'));
  const menus = extension.packageJSON.contributes.menus['scm/title'];
  assert.ok(menus.some((menu: { command: string; when: string }) => menu.command === 'gitlabMr.create' && menu.when.includes('scmProvider == git')));
  const gitExtension = vscode.extensions.getExtension<GitExtension>('vscode.git'); assert.ok(gitExtension);
  const api = (await gitExtension.activate()).getAPI(1);
  const folder = vscode.workspace.workspaceFolders?.[0]; assert.ok(folder, 'Fixture workspace must be open');
  const opened = await (api as typeof api & { openRepository(uri: vscode.Uri): Promise<GitRepository | null> }).openRepository(folder.uri);
  const deadline = Date.now() + 15000;
  while (!api.repositories.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
  const repository = opened ?? api.repositories[0]; assert.ok(repository, `Built-in Git must open the fixture repository (Git: ${api.git.path}; trusted: ${vscode.workspace.isTrusted})`);
  await repository.status();
  const reader = new GitReader(api.git.path, repository.rootUri.fsPath);
  const head = await reader.head(); assert.equal(head.name, 'feat/integration');
  assert.equal(repository.state.HEAD?.name, head.name);
  const target = { name: 'main', commit: (await reader.read(['rev-parse', 'main'])).trim() };
  let submitted: CreateInput | undefined, notifications = 0, reviewed = false;
  const ui: WorkflowUi = {
    pick: async (title, choices) => title === 'Choose target branch' ? choices[0]?.value : choices.find(choice => choice.value === 'create')?.value,
    input: async (_, value) => value, description: async value => value,
    confirm: async () => { assert.equal(reviewed, true); return true; },
    preview: async (_, content) => { reviewed = content.startsWith('# Draft: Change example\n'); },
    info: async (_, url) => { assert.equal(url, 'https://gitlab.example.invalid/fixture/project/-/merge_requests/1'); notifications++; },
    error: async text => { throw new Error(text); }, progress: async (_, action) => action(new AbortController().signal),
  };
  const fakeClient = { check: async () => {}, project: async () => ({ defaultBranch: 'main' }), existing: async () => undefined, branch: async (name: string) => name === head.name ? head : target, branches: async () => [head, target], create: async (value: CreateInput) => { assert.equal(submitted, undefined); submitted = value; return { created: true, url: 'https://gitlab.example.invalid/fixture/project/-/merge_requests/1' }; } } as unknown as GitLabClient;
  await runCreation({ ui, repositories: () => api.repositories, trusted: () => vscode.workspace.isTrusted, git: () => reader, gitlab: () => fakeClient, contextOptions: () => ({ limit: 8000 }), ai: { select: async () => {}, generate: async () => undefined } }, repository.rootUri.fsPath);
  assert.deepEqual(submitted, { source: 'feat/integration', target: 'main', title: 'Draft: Change example', description: '', draft: true });
  assert.equal(notifications, 1);
  assert.equal((await reader.read(['status', '--porcelain'])).trim(), '');
  console.log('Extension Host integration passed: activation, SCM contribution, actual Git API, approved workflow, Copilot absent. GitLab transport was a fixture.');
}
