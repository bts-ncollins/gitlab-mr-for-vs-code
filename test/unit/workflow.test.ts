import { expect, it, vi } from 'vitest';
import { runCreation, type Choice, type WorkflowDependencies, type WorkflowUi } from '../../src/workflow';
import type { GitReader, GitRepository } from '../../src/git';
import type { CreateInput, GitLabClient } from '../../src/gitlab';
const head = { name: 'feat/one', commit: 'a'.repeat(40) }, target = { name: 'main', commit: 'b'.repeat(40) };
function fixture(actions: (string | boolean)[], approved = true) {
  const repository = { rootUri: { fsPath: '/repo' }, state: { HEAD: head, remotes: [{ name: 'origin', fetchUrl: 'https://gitlab.example.com/group/repo.git' }] }, status: vi.fn(async () => {}) } as unknown as GitRepository;
  const client = { check: vi.fn(async () => {}), project: vi.fn(async () => ({ defaultBranch: 'main' })), existing: vi.fn(async () => undefined), branch: vi.fn(async (name: string) => name === head.name ? head : target), branches: vi.fn(async () => [head, target]), create: vi.fn(async (_input: CreateInput, _signal?: AbortSignal) => ({ created: true, url: 'https://gitlab.example.com/group/repo/-/merge_requests/1' })) };
  const reader = { ensureCommit: vi.fn(async () => { throw new Error('Target commit unavailable'); }), head: vi.fn(async () => head), trackedFiles: vi.fn(async () => []), read: vi.fn(async () => 'Initial title'), blob: vi.fn(async () => '') };
  const ui: WorkflowUi = {
    pick: vi.fn(async <T>(title: string, choices: Choice<T>[]) => { if (title === 'Choose target branch') return choices[0]?.value; const action = actions.shift(); return choices.find(choice => choice.value === action)?.value; }) as WorkflowUi['pick'],
    input: vi.fn(async () => 'Manually edited title'), description: vi.fn(async () => 'Manually edited description'),
    confirm: vi.fn(async () => approved), preview: vi.fn(async () => {}), info: vi.fn(async () => {}), error: vi.fn(async () => {}), progress: async (_, action) => action(new AbortController().signal),
  };
  const deps: WorkflowDependencies = { ui, repositories: () => [repository], trusted: () => true, git: () => reader as unknown as GitReader, gitlab: () => client as unknown as GitLabClient, contextOptions: () => ({ limit: 8000 }), ai: { select: vi.fn(async () => {}), generate: vi.fn(async () => undefined) } };
  return { deps, ui, client, reader, repository };
}
it('submits only reviewed and explicitly approved edited fields', async () => {
  const f = fixture(['title', 'description', 'create']); await runCreation(f.deps);
  expect(f.client.create).toHaveBeenCalledExactlyOnceWith({ source: head.name, target: 'main', title: 'Draft: Manually edited title', description: 'Manually edited description', draft: true }, expect.any(AbortSignal));
  expect(f.ui.preview).toHaveBeenCalledWith('Review merge request', expect.stringContaining('Manually edited description'));
  const submitted = f.client.create.mock.calls[0]![0];
  expect(f.ui.preview).toHaveBeenCalledWith('Review merge request', expect.stringContaining(`# ${submitted.title}\n`));
  expect(f.ui.confirm).toHaveBeenCalledWith('Create this merge request?', expect.stringContaining(`\n${submitted.title}\n`), 'Create merge request');
});
it('does not submit after rejected approval or cancelled target selection', async () => {
  const f = fixture(['create'], false); await runCreation(f.deps); expect(f.client.create).not.toHaveBeenCalled();
  const g = fixture([]); g.ui.pick = async () => undefined; await runCreation(g.deps); expect(g.client.create).not.toHaveBeenCalled();
});
it('rejects untrusted workspaces before touching repositories or commands', async () => {
  const f = fixture([]); f.deps.trusted = () => false;
  await expect(runCreation(f.deps)).rejects.toThrow('Trust'); expect(f.repository.status).not.toHaveBeenCalled();
});
it('does not submit when the branch changes after approval', async () => {
  const f = fixture(['create']); f.reader.head.mockResolvedValueOnce(head).mockResolvedValue({ name: 'feat/other', commit: 'c'.repeat(40) });
  await runCreation(f.deps); expect(f.client.create).not.toHaveBeenCalled(); expect(f.ui.error).toHaveBeenCalledWith(expect.stringContaining('branch changed'));
});
it('preserves edited content after generation fails', async () => {
  const f = fixture(['title', 'generate', 'create']);
  // The context read fails before transmission. The draft must still remain usable.
  await runCreation(f.deps); expect(f.ui.error).toHaveBeenCalled(); expect(f.client.create.mock.calls[0]?.[0]).toMatchObject({ title: 'Draft: Manually edited title' });
});
it('does not generate or overwrite edits when replacement is declined', async () => {
  const f = fixture(['title', 'generate', 'create']);
  f.ui.confirm = async title => title !== 'Replace manually edited content?';
  await runCreation(f.deps);
  expect(f.reader.ensureCommit).not.toHaveBeenCalled(); expect(f.deps.ai.generate).not.toHaveBeenCalled();
  expect(f.client.create.mock.calls[0]?.[0].title).toBe('Draft: Manually edited title');
});
it('blocks a contradictory ready title before approval and lets the user correct it', async () => {
  const f = fixture(['title', 'draft', false, 'create', 'title', 'create']);
  f.ui.input = vi.fn().mockResolvedValueOnce('Draft: Fix greeting').mockResolvedValueOnce('Fix greeting');
  await runCreation(f.deps);
  expect(f.ui.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Remove the Draft prefix'));
  expect(f.ui.confirm).toHaveBeenCalledTimes(1);
  expect(f.ui.preview).toHaveBeenCalledTimes(1);
  expect(f.client.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Fix greeting', draft: false }), expect.any(AbortSignal));
});
it('preserves an oversized draft title for correction before preview or approval', async () => {
  const f = fixture(['draft', false, 'title', 'draft', true, 'create', 'title', 'create']);
  const oversized = 'x'.repeat(252), corrected = 'x'.repeat(248);
  f.ui.input = vi.fn().mockResolvedValueOnce(oversized).mockResolvedValueOnce(corrected);
  await runCreation(f.deps);
  expect(f.ui.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('including any Draft prefix'));
  expect(f.ui.input).toHaveBeenLastCalledWith(expect.any(String), oversized, 248);
  expect(f.ui.preview).toHaveBeenCalledTimes(1);
  expect(f.ui.confirm).toHaveBeenCalledTimes(1);
  expect(f.client.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: `Draft: ${corrected}`, draft: true }), expect.any(AbortSignal));
});
it('scopes the final duplicate check to the approved target', async () => {
  const f = fixture(['create']);
  f.client.existing = vi.fn(async (_source: string, _signal?: AbortSignal, selectedTarget?: string) => {
    // Another MR appears after the initial lookup, but targets a different branch.
    if (f.client.existing.mock.calls.length > 1 && selectedTarget !== 'main') return { url: 'https://gitlab.example.com/group/repo/-/merge_requests/2', target: 'release' };
    return undefined;
  }) as unknown as typeof f.client.existing;
  await runCreation(f.deps);
  expect(f.client.create).toHaveBeenCalledOnce();
  expect(f.ui.info).not.toHaveBeenCalledWith(expect.any(String), expect.stringContaining('/merge_requests/2'));
});
it('asks for an ambiguous repository rather than selecting the first', async () => {
  const f = fixture([]); f.deps.repositories = () => [f.repository, { ...f.repository, rootUri: { fsPath: '/other' } } as GitRepository];
  await runCreation(f.deps); expect(f.ui.pick).toHaveBeenCalledWith('Choose the source repository', expect.any(Array)); expect(f.client.check).not.toHaveBeenCalled();
});
it('uses the toolbar repository context when supplied', async () => {
  const f = fixture([]); f.deps.repositories = () => [{ ...f.repository, rootUri: { fsPath: '/other' } } as GitRepository, f.repository];
  await runCreation(f.deps, '/repo'); expect(f.client.check).toHaveBeenCalled(); expect(f.ui.pick).not.toHaveBeenCalledWith('Choose the source repository', expect.anything());
});
it('rejects detached and unborn API branches before contacting GitLab', async () => {
  for (const branch of [{ commit: head.commit }, { name: head.name }]) {
    const f = fixture([]); f.repository.state.HEAD = branch;
    await expect(runCreation(f.deps)).rejects.toThrow(branch.name ? 'Create a commit' : 'named branch');
    expect(f.client.check).not.toHaveBeenCalled();
  }
});
it('stops on missing dependency or wrong-instance authentication without submission', async () => {
  for (const reason of ['Install glab and configure its executable path.', 'Authenticate with glab auth login --hostname gitlab.example.com.']) {
    const f = fixture(['create']); f.client.check.mockRejectedValue(new Error(reason));
    await expect(runCreation(f.deps)).rejects.toThrow(reason);
    expect(f.client.create).not.toHaveBeenCalled(); expect(f.client.branches).not.toHaveBeenCalled();
  }
});
it('requires manual publication and rejects a different published source commit', async () => {
  const unpublished = fixture(['create']); unpublished.client.branch.mockRejectedValue(new Error('Publish this branch manually, then retry.'));
  await expect(runCreation(unpublished.deps)).rejects.toThrow('Publish'); expect(unpublished.client.create).not.toHaveBeenCalled();
  const stale = fixture(['create']); stale.client.branch.mockResolvedValue({ ...head, commit: target.commit });
  await expect(runCreation(stale.deps)).rejects.toThrow('published source commits differ'); expect(stale.client.create).not.toHaveBeenCalled();
});
it('reports empty targets and opens an existing MR without creating another', async () => {
  const empty = fixture(['create']); empty.client.branches.mockResolvedValue([head]);
  await expect(runCreation(empty.deps)).rejects.toThrow('No different target'); expect(empty.client.create).not.toHaveBeenCalled();
  const duplicate = fixture(['create']);
  duplicate.client.existing = vi.fn(async () => ({ url: 'https://gitlab.example.com/group/repo/-/merge_requests/1' })) as unknown as typeof duplicate.client.existing;
  await runCreation(duplicate.deps); expect(duplicate.ui.info).toHaveBeenCalledWith(expect.stringContaining('already exists'), expect.stringContaining('/merge_requests/1'));
  expect(duplicate.client.create).not.toHaveBeenCalled(); expect(duplicate.client.branches).not.toHaveBeenCalled();
});
it('rechecks trust and remote target identity after approval', async () => {
  const untrusted = fixture(['create']);
  untrusted.ui.confirm = async () => { untrusted.deps.trusted = () => false; return true; };
  await runCreation(untrusted.deps); expect(untrusted.client.create).not.toHaveBeenCalled(); expect(untrusted.ui.error).toHaveBeenCalledWith(expect.stringContaining('trust changed'));
  const stale = fixture(['create']);
  stale.client.branch.mockImplementation(async name => name === head.name ? head : { ...target, commit: 'c'.repeat(40) });
  await runCreation(stale.deps); expect(stale.client.create).not.toHaveBeenCalled(); expect(stale.ui.error).toHaveBeenCalledWith(expect.stringContaining('remote branch changed'));
});

