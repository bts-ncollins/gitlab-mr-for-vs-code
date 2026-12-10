import { expect, it } from 'vitest';
import { GitLabClient } from '../../src/gitlab';
import { ProcessError, type Runner } from '../../src/process';
const sha = 'a'.repeat(40);
const address = { host: 'gitlab.example.com', project: 'team/nested/repo' };
function fake(responses: unknown[]) {
  const calls: { args: readonly string[]; input?: string }[] = [];
  const runner: Runner = async (_, args, options) => { calls.push({ args, input: options?.input }); const value = responses.shift(); if (value instanceof Error) throw value; return { stdout: JSON.stringify(value), stderr: '' }; };
  return { client: new GitLabClient('glab', address, '.', runner), calls };
}
it('creates with literal JSON stdin and explicit encoded project/host', async () => {
  const f = fake([{ web_url: 'https://gitlab.example.com/team/nested/repo/-/merge_requests/1' }]);
  const result = await f.client.create({ source: 'feat/a', target: 'main', title: 'Fix $(x)', description: '@file\n`code`', draft: true });
  expect(result.created).toBe(true);
  expect(f.calls[0]?.args).toEqual(['api', 'projects/team%2Fnested%2Frepo/merge_requests', '--hostname', 'gitlab.example.com', '--method', 'POST', '--header', 'Content-Type: application/json', '--input', '-']);
  expect(JSON.parse(f.calls[0]!.input!)).toEqual({ source_branch: 'feat/a', target_branch: 'main', title: 'Draft: Fix $(x)', description: '@file\n`code`' });
});
it('paginates targets rather than hiding later branches', async () => {
  const first = Array.from({ length: 100 }, (_, i) => ({ name: `b${i}`, commit: { id: sha } }));
  const f = fake([first, [{ name: 'last', commit: { id: sha } }]]);
  expect((await f.client.branches()).at(-1)?.name).toBe('last');
  expect(f.calls[1]?.args[1]).toContain('page=2');
});
it('distinguishes unpublished source from authentication errors', async () => {
  await expect(fake([new ProcessError('exit', 'failure', 404)]).client.branch('feat')).rejects.toThrow('Publish');
  await expect(fake([new ProcessError('exit', 'failure', 401)]).client.branch('feat')).rejects.toThrow('authenticate');
});
it('does not retry POST after an uncertain response and reconciles an existing MR', async () => {
  const f = fake([new ProcessError('timeout', 'timeout'), { id: 7, path_with_namespace: address.project, default_branch: 'main' }, [{ web_url: 'https://gitlab.example.com/team/nested/repo/-/merge_requests/2', target_branch: 'main', source_branch: 'feat', source_project_id: 7, target_project_id: 7 }]]);
  expect(await f.client.create({ source: 'feat', target: 'main', title: 'Fix', description: '', draft: false })).toEqual({ created: false, url: 'https://gitlab.example.com/team/nested/repo/-/merge_requests/2' });
  expect(f.calls.filter(call => call.args.includes('POST'))).toHaveLength(1);
});
it('ignores incoming fork MRs with a colliding source branch name', async () => {
  const f = fake([{ id: 7, path_with_namespace: address.project, default_branch: 'main' }, [
    { source_project_id: 8, target_project_id: 7, source_branch: 'feat', target_branch: 'main', web_url: 'https://gitlab.example.com/team/nested/repo/-/merge_requests/2' },
    { source_project_id: 7, target_project_id: 7, source_branch: 'feat', target_branch: 'main', web_url: 'https://gitlab.example.com/team/nested/repo/-/merge_requests/3' },
  ]]);
  expect(await f.client.existing('feat')).toEqual({ target: 'main', url: 'https://gitlab.example.com/team/nested/repo/-/merge_requests/3' });
});
it.each([false, true])('reconciles uncertain creation only against the approved target (matching MR: %s)', async matching => {
  const wrong = { source_project_id: 7, target_project_id: 7, source_branch: 'feat', target_branch: 'release', web_url: 'https://gitlab.example.com/team/nested/repo/-/merge_requests/2' };
  const right = { ...wrong, target_branch: 'main', web_url: 'https://gitlab.example.com/team/nested/repo/-/merge_requests/3' };
  const f = fake([new ProcessError('timeout', 'timeout'), { id: 7, path_with_namespace: address.project, default_branch: 'main' }, matching ? [wrong, right] : [wrong]]);
  const result = f.client.create({ source: 'feat', target: 'main', title: 'Fix', description: '', draft: false });
  if (matching) await expect(result).resolves.toEqual({ created: false, url: right.web_url });
  else await expect(result).rejects.toThrow('may have succeeded');
  expect(f.calls.filter(call => call.args.includes('POST'))).toHaveLength(1);
});
it('rejects unexpected server data and cross-host result links', async () => {
  await expect(fake([{ default_branch: 42 }]).client.project()).rejects.toThrow();
  await expect(fake([{ web_url: 'https://evil.example/mr/1' }]).client.create({ source: 'feat', target: 'main', title: 'Fix', description: '', draft: false })).rejects.toThrow();
});
it('reports explicit rejection separately from an uncertain submission without retrying', async () => {
  const f = fake([new ProcessError('exit', 'failure', 400)]);
  await expect(f.client.create({ source: 'feat', target: 'main', title: 'Fix', description: '', draft: false })).rejects.toThrow('HTTP 400');
  expect(f.calls).toHaveLength(1);
});
it.each(['Draft: Fix greeting', '[Draft] Fix greeting', '(Draft) Fix greeting'])('rejects a ready MR with draft title %s before sending a request', async title => {
  const f = fake([]);
  await expect(f.client.create({ source: 'feat', target: 'main', title, description: '', draft: false })).rejects.toThrow('Remove the Draft prefix');
  expect(f.calls).toHaveLength(0);
});
it.each([
  { title: 'Fix greeting', draft: false },
  { title: '[Draft] Fix greeting', draft: true },
  { title: '(Draft) Fix greeting', draft: true },
])('preserves an already consistent title: $title', async input => {
  const f = fake([{ web_url: 'https://gitlab.example.com/team/nested/repo/-/merge_requests/1' }]);
  await f.client.create({ source: 'feat', target: 'main', description: '', ...input });
  expect(JSON.parse(f.calls[0]!.input!).title).toBe(input.title);
});
