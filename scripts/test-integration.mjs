import { mkdtemp, mkdir, rm, writeFile, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { runTests } from '@vscode/test-electron';

const root = resolve('.');
const temporary = await mkdtemp(join(tmpdir(), 'gitlab-mr-integration-'));
const workspace = join(temporary, 'workspace');
try {
  await mkdir(workspace);
  // Electron on Windows drops empty environment values. Preserve all inherited
  // command-scope Git settings, including empty credential helpers, in one include.
  const inheritedConfig = join(temporary, 'inherited.gitconfig');
  await writeFile(inheritedConfig, '', { mode: 0o600 });
  const inheritedCount = Number(process.env.GIT_CONFIG_COUNT ?? 0);
  if (!Number.isSafeInteger(inheritedCount) || inheritedCount < 0 || inheritedCount > 1000) throw new Error('Invalid inherited Git configuration count');
  for (let index = 0; index < inheritedCount; index++) {
    const key = process.env[`GIT_CONFIG_KEY_${index}`], value = process.env[`GIT_CONFIG_VALUE_${index}`];
    if (!key || value === undefined) throw new Error('Incomplete inherited Git configuration');
    execFileSync('git', ['config', '--file', inheritedConfig, '--add', key, value], { stdio: 'pipe' });
  }
  const extensionTestsEnv = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'include.path', GIT_CONFIG_VALUE_0: inheritedConfig };
  const git = (...args) => execFileSync('git', ['-c', 'core.hooksPath=', '-c', 'commit.gpgSign=false', ...args], { cwd: workspace, stdio: 'pipe' });
  git('init', '-b', 'main'); git('config', 'user.name', 'Integration Fixture'); git('config', 'user.email', 'fixture@example.invalid');
  await writeFile(join(workspace, 'example.txt'), 'initial\n'); git('add', '.'); git('commit', '-m', 'Initial fixture');
  git('switch', '-c', 'feat/integration'); await writeFile(join(workspace, 'example.txt'), 'changed\n'); git('add', '.'); git('commit', '-m', 'Change example');
  git('remote', 'add', 'origin', 'https://gitlab.example.invalid/fixture/project.git');
  await build({ entryPoints: ['test/integration/index.ts'], bundle: true, platform: 'node', target: 'node22', format: 'cjs', external: ['vscode'], outfile: 'dist/test/index.cjs' });
  await runTests({ version: '1.110.0', extensionTestsEnv, extensionDevelopmentPath: root, extensionTestsPath: join(root, 'dist/test/index.cjs'), launchArgs: [workspace, '--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--user-data-dir', join(temporary, 'user'), '--extensions-dir', join(temporary, 'extensions')] });
} catch (error) {
  // This isolated profile contains only the synthetic fixture; retain diagnostics before cleanup.
  const logs = join(temporary, 'user', 'logs');
  for (const entry of await readdir(logs, { recursive: true }).catch(() => [])) {
    if (entry.endsWith('Git.log')) console.error((await readFile(join(logs, entry), 'utf8')).slice(-12000));
  }
  throw error;
} finally { await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); }
