import { GitReader, assertSha, type GitRepository, type Head } from './git';
import { GitLabClient, mergeRequestTitle } from './gitlab';
import { remoteChoices, type RemoteChoice } from './remotes';
import { buildContext, listTemplates, type GenerationContext } from './context';
import type { MergeRequestContent } from './ai/types';

export interface Choice<T> { label: string; description?: string; value: T }
export interface WorkflowUi {
  pick<T>(title: string, choices: Choice<T>[]): Promise<T | undefined>;
  input(title: string, value: string, maxLength?: number, allowEmpty?: boolean): Promise<string | undefined>;
  description(value: string): Promise<string | undefined>;
  confirm(title: string, detail: string, action: string): Promise<boolean>;
  preview(title: string, content: string): Promise<void>;
  info(message: string, url?: string): Promise<void>;
  error(message: string): Promise<void>;
  progress<T>(title: string, action: (signal: AbortSignal) => Promise<T>): Promise<T>;
}
export interface AiWorkflow {
  select(): Promise<void>;
  generate(context: GenerationContext, ui: WorkflowUi): Promise<MergeRequestContent | undefined>;
}
export interface WorkflowDependencies {
  ui: WorkflowUi; repositories: () => GitRepository[]; trusted: () => boolean;
  git: (repository: GitRepository) => GitReader;
  gitlab: (choice: RemoteChoice, repository: GitRepository) => GitLabClient;
  contextOptions: () => { limit: number; instructionsPath?: string; excludePatterns?: string[] };
  ai: AiWorkflow;
}
export function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The operation failed. Check the selected project and prerequisites.';
}
export function sameHead(left: Head, right: Head): boolean { return left.name === right.name && left.commit === right.commit; }
export async function runCreation(deps: WorkflowDependencies, rootHint?: string): Promise<void> {
  const { ui } = deps;
  if (!deps.trusted()) throw new Error('Trust this workspace before running GitLab MR commands.');
  const repositories = deps.repositories();
  if (!repositories.length) throw new Error('Open a Git repository and enable the built-in Git extension first.');
  const hinted = rootHint ? repositories.find(repo => repo.rootUri.fsPath === rootHint) : undefined;
  const repository = hinted ?? (repositories.length === 1 ? repositories[0] : await ui.pick('Choose the source repository', repositories.map(repo => ({ label: repo.rootUri.fsPath, value: repo }))));
  if (!repository) return;
  await repository.status();
  const git = deps.git(repository);
  const apiHead = repository.state.HEAD;
  if (!apiHead?.name) throw new Error('Check out a named branch before creating a merge request (HEAD is detached).');
  if (!apiHead.commit) throw new Error('Create a commit on this branch before creating a merge request.');
  const head: Head = { name: apiHead.name, commit: assertSha(apiHead.commit) };
  if (!sameHead(head, await git.head())) throw new Error('The source branch changed while reading repository state. Restart creation.');
  const choices = remoteChoices(repository.state.remotes);
  if (!choices.length) throw new Error('No supported GitLab remote URL was found. Configure an HTTPS or SSH project remote.');
  const choice = choices.length === 1 ? choices[0]! : await ui.pick('Choose the GitLab project remote', choices.map(value => ({ label: `${value.remote} (${value.role})`, description: `${value.host}/${value.project}`, value })));
  if (!choice) return;
  const client = deps.gitlab(choice, repository);
  const data = await ui.progress('Checking GitLab project and branches', async signal => {
    await client.check(signal); const project = await client.project(signal);
    const existing = await client.existing(head.name, signal);
    if (existing) return { existing, project, branches: [], published: undefined };
    const published = await client.branch(head.name, signal);
    if (published.commit !== head.commit) throw new Error('The local and published source commits differ. Publish or synchronize this branch manually, then retry.');
    return { existing, project, published, branches: await client.branches(signal) };
  });
  if (data.existing) { await ui.info('An open merge request already exists for this branch.', data.existing.url); return; }
  const targets = data.branches.filter(branch => branch.name !== head.name).sort((a, b) => a.name === data.project.defaultBranch ? -1 : b.name === data.project.defaultBranch ? 1 : a.name.localeCompare(b.name));
  if (!targets.length) throw new Error('No different target branch exists in this project. Create a target branch manually first.');
  const target = await ui.pick('Choose target branch', targets.map(value => ({ label: value.name, description: value.name === data.project.defaultBranch ? 'Default branch' : undefined, value })));
  if (!target) return;
  const templates = await listTemplates(git, head.commit);
  const templatePath = templates.length ? await ui.pick('Choose merge request template', [{ label: 'No template', value: '' }, ...templates.map(value => ({ label: value.split('/').at(-1)!, value }))]) : '';
  if (templatePath === undefined) return;
  const template = templatePath ? await git.blob(head.commit, templatePath) ?? '' : '';
  const titleDefault = (await git.read(['log', '-1', '--format=%s', '--no-show-signature', head.commit, '--'])).trim().slice(0, 248) || head.name.slice(0, 248);
  let content: MergeRequestContent = { title: titleDefault, description: template };
  let draft = true, manualEdits = false;
  for (;;) {
    const action = await ui.pick(`Merge request: ${head.name} → ${target.name}`, [
      { label: 'Edit title', description: content.title, value: 'title' },
      { label: 'Edit description', value: 'description' }, { label: 'Generate with AI', value: 'generate' },
      { label: 'Select AI provider / model', value: 'provider' },
      { label: draft ? 'Draft: Yes (change)' : 'Draft: No (change)', value: 'draft' },
      { label: 'Review and create merge request', value: 'create' },
    ]);
    if (!action) return;
    try {
      if (action === 'title') { const title = await ui.input('Merge request title', content.title, draft ? 248 : 255); if (title !== undefined) { manualEdits ||= title !== content.title; content = { ...content, title }; } }
      if (action === 'description') { const description = await ui.description(content.description); if (description !== undefined) { manualEdits ||= description !== content.description; content = { ...content, description }; } }
      if (action === 'provider') await deps.ai.select();
      if (action === 'draft') { const selected = await ui.pick('Create as draft?', [{ label: 'Draft', value: true }, { label: 'Ready for review', value: false }]); if (selected !== undefined) draft = selected; }
      if (action === 'generate') {
        if (manualEdits && !await ui.confirm('Replace manually edited content?', 'The generated result will replace your current title and description only if generation succeeds.', 'Replace after generation')) continue;
        if (!deps.trusted()) throw new Error('Workspace trust is required for AI generation.');
        if (!sameHead(head, await git.head())) throw new Error('The source branch changed. Cancel this flow and restart with the new branch.');
        const context = await ui.progress('Building generation context', signal => buildContext(git, { ...deps.contextOptions(), source: head, target, templatePath: templatePath || undefined, signal }));
        const generated = await deps.ai.generate(context, ui);
        if (generated) { content = generated; manualEdits = false; }
      }
      if (action === 'create') {
        const title = mergeRequestTitle(content.title, draft);
        await ui.preview('Review merge request', `# ${title}\n\nProject: ${choice.host}/${choice.project}\nSource: ${head.name}\nTarget: ${target.name}\nDraft: ${draft ? 'Yes' : 'No'}\n\n${content.description}`);
        if (!await ui.confirm('Create this merge request?', `${choice.host}/${choice.project}\n${head.name} → ${target.name}\n${title}\nDraft: ${draft ? 'Yes' : 'No'}`, 'Create merge request')) continue;
        const result = await ui.progress('Creating merge request', async signal => {
          if (!deps.trusted()) throw new Error('Workspace trust changed. Restart after trusting the workspace.');
          await repository.status();
          if (!sameHead(head, await git.head(signal))) throw new Error('The source branch changed. Restart creation and review the new changes.');
          const stillSelected = remoteChoices(repository.state.remotes).some(remote => remote.remote === choice.remote && remote.host === choice.host && remote.project === choice.project && remote.role === choice.role);
          if (!stillSelected) throw new Error('The selected remote changed. Restart creation to select the destination again.');
          const sourceNow = await client.branch(head.name, signal); const targetNow = await client.branch(target.name, signal);
          if (sourceNow.commit !== head.commit || targetNow.commit !== target.commit) throw new Error('A remote branch changed since review. Restart creation to review current changes.');
          const existing = await client.existing(head.name, signal, target.name);
          if (existing) return { created: false, url: existing.url };
          return client.create({ ...content, title, source: head.name, target: target.name, draft }, signal);
        });
        await ui.info(result.created ? 'Merge request created.' : 'An open merge request exists for this branch.', result.url);
        return;
      }
    } catch (error) { await ui.error(message(error)); }
  }
}
