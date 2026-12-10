import { afterEach, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runProcess } from '../../src/process';
import { GitReader } from '../../src/git';
import { buildContext, redact, boundContext, matchesGlob } from '../../src/context';
const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }); });
it('builds reproducible committed diff context and excludes binary/generated/secrets', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'mr-context-')); dirs.push(cwd);
  const git = async (...args: string[]) => (await runProcess('git', args, { cwd })).stdout.trim();
  await git('init', '-b', 'main'); await git('config', 'user.name', 'Fixture'); await git('config', 'user.email', 'fixture@example.invalid');
  await writeFile(join(cwd, 'app.ts'), 'export const count = 1;\n'); await git('add', '.'); await git('-c', 'core.hooksPath=', '-c', 'commit.gpgSign=false', 'commit', '-m', 'Base');
  const target = await git('rev-parse', 'HEAD'); await git('switch', '-c', 'feat/ABC-123');
  await mkdir(join(cwd, '.gitlab', 'merge_request_templates'), { recursive: true }); await mkdir(join(cwd, 'dist'));
  await writeFile(join(cwd, '.gitlab', 'merge_request_templates', 'Default.md'), '## Summary\n\n## Testing\n- [ ] Verified\n');
  await writeFile(join(cwd, 'app.ts'), 'export const count = 2;\nconst api_key = "sk-secret-example-long-value";\n');
  await writeFile(join(cwd, 'dist', 'out.js'), 'generated-secret'); await writeFile(join(cwd, 'image.bin'), Buffer.from([0, 1, 2, 3]));
  await git('add', '.'); await git('-c', 'core.hooksPath=', '-c', 'commit.gpgSign=false', 'commit', '-m', 'Support #42 and ABC-123');
  const source = await git('rev-parse', 'HEAD'); await writeFile(join(cwd, 'app.ts'), 'UNCOMMITTED_DO_NOT_SEND');
  const options = { source: { name: 'feat/ABC-123', commit: source }, target: { name: 'main', commit: target }, templatePath: '.gitlab/merge_request_templates/Default.md', limit: 8000 };
  const first = await buildContext(new GitReader('git', cwd), options);
  expect(first).toEqual(await buildContext(new GitReader('git', cwd), options));
  expect(first.payload).toContain('count = 2'); expect(first.payload).toContain('[REDACTED]');
  expect(first.payload).not.toContain('sk-secret-example-long-value'); expect(first.payload).not.toContain('generated-secret'); expect(first.payload).not.toContain('UNCOMMITTED');
  expect(first.issues).toEqual(['#42', 'ABC-123']); expect(first.template).toContain('## Testing'); expect(first.excludedFiles).toBe(2);
});
it('redacts secrets before truncating and always labels truncation', () => {
  const bounded = boundContext({ diff: 'x'.repeat(10000) + '\npassword=supersecret', template: 'secret=othersecret' }, 1000);
  expect(bounded.length).toBeLessThanOrEqual(1000); expect(bounded).toContain('TRUNCATED');
  expect(bounded).not.toContain('supersecret'); expect(bounded).not.toContain('othersecret');
  expect(redact('-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----')).toContain('[REDACTED]');
});
it('matches exclusion globs without interpreting regex or shell syntax', () => {
  expect(matchesGlob('src/deep/a.ts', '**/*.ts')).toBe(true);
  expect(matchesGlob('src/deep/a.ts', 'src/*.ts')).toBe(false);
  expect(matchesGlob('dist/a.js', 'dist/**')).toBe(true);
});
it('redacts quoted JSON secrets and multiline keys before serialization', () => {
  const payload = boundContext({ diff: '+"password": "quoted secret with spaces"\n+const apiKey = \'another-secret\';', template: '-----BEGIN PRIVATE KEY-----\nprivate-material\n-----END PRIVATE KEY-----', commits: ['Authorization: Bearer bearer-secret'] }, 8000);
  for (const secret of ['quoted secret with spaces', 'another-secret', 'private-material', 'bearer-secret']) expect(payload).not.toContain(secret);
  expect(JSON.parse(payload).evidence).toContain('[REDACTED]');
});

