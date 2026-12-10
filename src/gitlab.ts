import { assertSha } from './git';
import { ProcessError, runProcess, type Runner } from './process';
import type { ProjectAddress } from './remotes';
import { validateContent } from './ai/types';

export interface Branch { name: string; commit: string }
export interface CreateInput { source: string; target: string; title: string; description: string; draft: boolean }
export interface MrResult { url: string; created: boolean }
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('GitLab returned an unexpected response.');
  return value as Record<string, unknown>;
}
export function mergeRequestTitle(title: string, draft: boolean): string {
  const hasDraftPrefix = /^\s*(?:draft:|\[draft\]|\(draft\))/i.test(title);
  if (!draft && hasDraftPrefix) throw new Error('Remove the Draft prefix from the title or select Draft before creating the merge request.');
  const finalTitle = draft && !hasDraftPrefix ? `Draft: ${title}` : title;
  if (finalTitle.length > 255) throw new Error('Shorten the merge request title so the final title, including any Draft prefix, is at most 255 characters. Your draft is preserved.');
  return finalTitle;
}
export class GitLabClient {
  private readonly endpoint: string;
  private projectId?: number;
  constructor(private readonly executable: string, readonly address: ProjectAddress, private readonly cwd: string, private readonly runner: Runner = runProcess) {
    this.endpoint = `projects/${encodeURIComponent(address.project)}`;
  }
  async check(signal?: AbortSignal): Promise<void> {
    try { await this.runner(this.executable, ['version'], { cwd: this.cwd, signal }); }
    catch (error) { if (signal?.aborted) throw error; throw new Error('Install GitLab CLI (glab) or configure its native executable path in GitLab MR settings.'); }
    try { await this.runner(this.executable, ['auth', 'status', '--hostname', this.address.host], { cwd: this.cwd, signal }); }
    catch (error) { if (signal?.aborted) throw error; throw new Error(`Authenticate for ${this.address.host} with glab auth login --hostname ${this.address.host}, then retry.`); }
  }
  private async api(suffix: string, signal?: AbortSignal, body?: unknown): Promise<unknown> {
    const args = ['api', this.endpoint + suffix, '--hostname', this.address.host, '--method', body === undefined ? 'GET' : 'POST'];
    if (body !== undefined) args.push('--header', 'Content-Type: application/json', '--input', '-');
    const result = await this.runner(this.executable, args, { cwd: this.cwd, signal, input: body === undefined ? undefined : JSON.stringify(body) });
    try { return JSON.parse(result.stdout); } catch { throw new Error('GitLab returned invalid JSON. Check the host and glab version.'); }
  }
  private error(error: unknown, action: string): Error {
    if (error instanceof ProcessError) {
      if (error.code === 'cancelled') return error;
      if (error.status === 401 || error.status === 403) return new Error(`GitLab denied access. Re-authenticate with glab auth login --hostname ${this.address.host} and check project permissions.`);
      if (error.status === 429) return new Error('GitLab is rate limiting requests. Wait before retrying.');
      if (error.code === 'timeout') return new Error(`GitLab timed out while ${action}. Check connectivity and retry.`);
    }
    return new Error(`Could not ${action}. Check the selected GitLab host/project, connectivity and permissions.`);
  }
  async project(signal?: AbortSignal): Promise<{ defaultBranch: string | null }> {
    try {
      const object = record(await this.api('', signal));
      if (typeof object.id !== 'number' || !Number.isSafeInteger(object.id) || object.id <= 0 || typeof object.path_with_namespace !== 'string' || object.path_with_namespace.toLowerCase() !== this.address.project.toLowerCase() || (object.default_branch !== null && typeof object.default_branch !== 'string')) throw new Error('Unexpected project identity.');
      this.projectId = object.id;
      return { defaultBranch: object.default_branch as string | null };
    } catch (error) { throw this.error(error, 'verify this GitLab project'); }
  }
  private parseBranch(value: unknown): Branch {
    const object = record(value); const commit = record(object.commit);
    if (typeof object.name !== 'string' || !object.name || typeof commit.id !== 'string') throw new Error('Invalid GitLab branch response.');
    return { name: object.name, commit: assertSha(commit.id) };
  }
  async branches(signal?: AbortSignal): Promise<Branch[]> {
    const branches: Branch[] = [];
    try {
      for (let page = 1; page <= 100; page++) {
        const result = await this.api(`/repository/branches?per_page=100&page=${page}`, signal);
        if (!Array.isArray(result)) throw new Error('Invalid branch list.');
        branches.push(...result.map(value => this.parseBranch(value)));
        if (result.length < 100) return branches;
      }
    } catch (error) { throw this.error(error, 'list target branches'); }
    throw new Error('This project exceeds the 10,000-branch safety limit. Narrow the repository branch set before using this proof of concept.');
  }
  async branch(name: string, signal?: AbortSignal): Promise<Branch> {
    try { return this.parseBranch(await this.api(`/repository/branches/${encodeURIComponent(name)}`, signal)); }
    catch (error) {
      if (error instanceof ProcessError && error.status === 404) throw new Error(`Publish the branch "${name}" to the selected project manually before creating a merge request.`);
      throw this.error(error, 'verify the published branch');
    }
  }
  private url(value: unknown): string {
    if (typeof value !== 'string') throw new Error('GitLab did not return a merge request URL.');
    let url: URL;
    try { url = new URL(value); } catch { throw new Error('GitLab returned an invalid URL.'); }
    if (!['https:', 'http:'].includes(url.protocol) || url.host.toLowerCase() !== this.address.host.toLowerCase() || url.username || url.password || !url.pathname.startsWith(`/${this.address.project}/-/merge_requests/`) || !/\/merge_requests\/\d+$/.test(url.pathname)) throw new Error('GitLab returned an unexpected merge request URL.');
    return url.toString();
  }
  async existing(source: string, signal?: AbortSignal, target?: string): Promise<{ url: string; target: string } | undefined> {
    try {
      if (this.projectId === undefined) await this.project(signal);
      for (let page = 1; page <= 100; page++) {
        const list = await this.api(`/merge_requests?state=opened&scope=all&source_branch=${encodeURIComponent(source)}&per_page=100&page=${page}`, signal);
        if (!Array.isArray(list)) throw new Error('Invalid merge request list.');
        for (const item of list) {
          const object = record(item);
          if (typeof object.source_project_id !== 'number' || typeof object.target_project_id !== 'number') throw new Error('Invalid merge request project identity.');
          // A target project's list can include incoming fork MRs with the same branch name.
          if (object.source_project_id !== this.projectId || object.target_project_id !== this.projectId) continue;
          if (typeof object.target_branch !== 'string' || object.source_branch !== source) throw new Error('Invalid merge request branch identity.');
          if (target !== undefined && object.target_branch !== target) continue;
          return { url: this.url(object.web_url), target: object.target_branch };
        }
        if (list.length < 100) return undefined;
      }
      throw new Error('Existing merge request lookup exceeded its safety limit.');
    } catch (error) { throw this.error(error, 'check existing merge requests'); }
  }
  async create(input: CreateInput, signal?: AbortSignal): Promise<MrResult> {
    if (!input.source || !input.target || input.source === input.target) throw new Error('Choose different source and target branches.');
    const title = mergeRequestTitle(input.title, input.draft);
    validateContent({ title, description: input.description });
    let result: unknown;
    try {
      result = await this.api('/merge_requests', signal, { source_branch: input.source, target_branch: input.target, title, description: input.description });
    } catch (error) {
      if (error instanceof ProcessError && error.status !== undefined && error.status >= 400 && error.status < 500 && error.status !== 408) {
        if ([401, 403, 429].includes(error.status)) throw this.error(error, 'create the merge request');
        throw new Error(`GitLab rejected the merge request (HTTP ${error.status}). Check the source/target branches, title and project requirements. Your draft is preserved.`);
      }
      if (!signal?.aborted) {
        try { const found = await this.existing(input.source, signal, input.target); if (found) return { created: false, url: found.url }; } catch { /* Preserve uncertain creation outcome below; never retry POST. */ }
      }
      throw new Error('Merge request submission did not complete reliably. It may have succeeded: check existing merge requests before retrying. Your draft is preserved.');
    }
    return { url: this.url(record(result).web_url), created: true };
  }
}
