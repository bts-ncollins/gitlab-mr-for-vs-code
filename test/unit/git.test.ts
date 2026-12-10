import { afterEach, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runProcess } from '../../src/process';
import { GitReader } from '../../src/git';
const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }); });
export async function fixture() {
  const cwd = await mkdtemp(join(tmpdir(), 'gitlab-mr-test-')); dirs.push(cwd);
  const git = async (...args: string[]) => (await runProcess('git', args, { cwd })).stdout.trim();
  await git('init', '-b', 'main'); await git('config', 'user.name', 'Fixture'); await git('config', 'user.email', 'fixture@example.invalid');
  await writeFile(join(cwd, 'example.txt'), 'before\n'); await git('add', '.'); await git('-c', 'core.hooksPath=', '-c', 'commit.gpgSign=false', 'commit', '-m', 'Initial fixture');
  const base = await git('rev-parse', 'HEAD'); await git('switch', '-c', 'feat/123-example');
  await writeFile(join(cwd, 'example.txt'), 'after\n'); await git('add', '.'); await git('-c', 'core.hooksPath=', '-c', 'commit.gpgSign=false', 'commit', '-m', 'Fix #123 example');
  return { cwd, git, base, head: await git('rev-parse', 'HEAD') };
}
it('reads fixed snapshots and merge base without changing branches', async () => {
  const f = await fixture(); const reader = new GitReader('git', f.cwd);
  expect(await reader.head()).toEqual({ name: 'feat/123-example', commit: f.head });
  expect(await reader.mergeBase(f.base, f.head)).toBe(f.base);
  expect(await f.git('status', '--porcelain')).toBe('');
});
it('rejects detached HEAD and unknown commit objects', async () => {
  const f = await fixture(); const reader = new GitReader('git', f.cwd);
  await f.git('checkout', '--detach'); await expect(reader.head()).rejects.toThrow('named branch');
  await expect(reader.ensureCommit('0'.repeat(40))).rejects.toThrow('Fetch');
});

