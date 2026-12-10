import type { Uri } from 'vscode';
import type { Remote } from './remotes';
import { runProcess, type Runner } from './process';

// Structural subset of the documented vscode.git API v1, not an internal command API.
export interface GitRepository {
  rootUri: Uri;
  state: { HEAD?: { name?: string; commit?: string }; remotes: readonly Remote[] };
  status(): Promise<void>;
}
export interface GitApi { repositories: GitRepository[]; git: { path: string } }
export interface GitExtension { getAPI(version: 1): GitApi }
export interface Head { name: string; commit: string }
export function assertSha(sha: string): string {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(sha)) throw new Error('The repository returned an invalid commit identity.');
  return sha;
}
export class GitReader {
  constructor(readonly executable: string, readonly cwd: string, private readonly runner: Runner = runProcess) {}
  async read(args: readonly string[], signal?: AbortSignal, maxBytes = 2 * 1024 * 1024): Promise<string> {
    return (await this.runner(this.executable, ['-c', 'core.fsmonitor=false', '--no-pager', ...args], { cwd: this.cwd, signal, maxBytes })).stdout;
  }
  async head(signal?: AbortSignal): Promise<Head> {
    let name: string;
    try { name = (await this.read(['symbolic-ref', '--quiet', '--short', 'HEAD'], signal)).trim(); }
    catch (error) { if (signal?.aborted) throw error; throw new Error('Check out a named branch before creating a merge request (HEAD is detached).'); }
    let commit: string;
    try { commit = (await this.read(['rev-parse', '--verify', 'HEAD^{commit}'], signal)).trim(); }
    catch (error) { if (signal?.aborted) throw error; throw new Error('Create a commit on this branch before creating a merge request.'); }
    return { name, commit: assertSha(commit) };
  }
  async ensureCommit(sha: string, signal?: AbortSignal): Promise<void> {
    assertSha(sha);
    try { await this.read(['cat-file', '-e', `${sha}^{commit}`], signal); }
    catch (error) { if (signal?.aborted) throw error; throw new Error('The selected target commit is not available locally. Fetch this project manually, then retry.'); }
  }
  async mergeBase(target: string, source: string, signal?: AbortSignal): Promise<string> {
    const result = (await this.read(['merge-base', '--all', assertSha(target), assertSha(source)], signal)).trim().split(/\r?\n/);
    if (result.length !== 1 || !result[0]) throw new Error('The branches do not have a single merge base. Resolve their history before generating content.');
    return assertSha(result[0]);
  }
  async trackedFiles(sha: string, signal?: AbortSignal, directory?: string): Promise<string[]> {
    return (await this.read(['--literal-pathspecs', 'ls-tree', '-r', '-z', '--name-only', assertSha(sha), '--', ...(directory ? [directory] : [])], signal)).split('\0').filter(Boolean);
  }
  async blob(sha: string, path: string, signal?: AbortSignal, maxBytes = 100000): Promise<string | undefined> {
    assertSha(sha);
    if (!path || path.startsWith('/') || path.includes('\\') || path.split('/').some(p => p === '..' || p === '.') || /[\0\r\n]/.test(path)) throw new Error('The tracked context path is invalid.');
    const entry = await this.read(['--literal-pathspecs', 'ls-tree', '-z', sha, '--', path], signal);
    if (!entry) return undefined;
    const match = /^100(?:644|755) blob ([0-9a-f]+)\t/.exec(entry);
    if (!match) return undefined; // Symlinks and submodules are not followed.
    return this.read(['cat-file', 'blob', assertSha(match[1]!)], signal, maxBytes);
  }
}
