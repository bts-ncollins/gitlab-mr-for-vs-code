import { GitReader, type Head } from './git';

export function redact(text: string): string {
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED]')
    .replace(/\b(?:glpat-|gh[pousr]_|github_pat_|sk-(?:proj-)?)[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '[REDACTED]')
    .replace(/((?:["']?\b)(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)["']?\s*[=:]\s*)(?:["'][^"'\r\n]*["']|[^\s,;]+)/gi, '$1[REDACTED]')
    .replace(/(\bAuthorization\s*:\s*(?:Bearer|Basic)\s+)\S+/gi, '$1[REDACTED]')
    .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, '$1[REDACTED]@');
}

export function boundContext(value: unknown, limit: number): string {
  if (!Number.isInteger(limit) || limit < 256 || limit > 256000) throw new Error('The context limit is invalid.');
  // Redact plaintext before JSON escaping, so quoted secrets and multiline keys
  // cannot escape detection when embedded in diffs, commits, or templates.
  const clean = JSON.stringify(value, (_key, item: unknown) => typeof item === 'string' ? redact(item) : item, 2);
  const wrap = (text: string, truncated: boolean) => JSON.stringify({ notice: truncated ? 'TRUNCATED: evidence omitted; do not infer missing changes or verification.' : 'Complete within configured collection limits.', truncated, evidence: text });
  if (wrap(clean, false).length <= limit) return wrap(clean, false);
  let low = 0, high = clean.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (wrap(clean.slice(0, mid), true).length <= limit) low = mid; else high = mid - 1;
  }
  // Avoid cutting a UTF-16 surrogate pair.
  if (low && /[\uD800-\uDBFF]/.test(clean[low - 1]!)) low--;
  return wrap(clean.slice(0, low), true);
}

// Bounded dynamic programming avoids catastrophic regular-expression backtracking.
export function matchesGlob(path: string, pattern: string): boolean {
  if (path.length > 4096 || pattern.length > 256) return false;
  let row = new Uint8Array(path.length + 1); row[0] = 1;
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i]!; const next = new Uint8Array(path.length + 1);
    if (char === '*') {
      const deep = pattern[i + 1] === '*'; if (deep) i++;
      next[0] = row[0]!;
      for (let j = 1; j <= path.length; j++) next[j] = row[j]! || ((deep || path[j - 1] !== '/') && next[j - 1] ? 1 : 0);
    } else for (let j = 1; j <= path.length; j++) next[j] = row[j - 1] && (char === path[j - 1] || (char === '?' && path[j - 1] !== '/')) ? 1 : 0;
    row = next;
  }
  return row[path.length] === 1;
}
function excluded(path: string, extra: string[]): boolean {
  return /(?:^|\/)(?:node_modules|vendor|dist|build|coverage|\.git|\.next|out)(?:\/|$)/i.test(path)
    || /(?:^|\/)(?:\.env(?:\..*)?|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock)$/i.test(path)
    || /\.(?:min\.[cm]?js|map|generated\.[^.]+|pem|key|p12|pfx)$/i.test(path)
    || extra.some(pattern => matchesGlob(path, pattern));
}
export interface ContextOptions {
  source: Head; target: Head; templatePath?: string; instructionsPath?: string;
  limit: number; excludePatterns?: string[]; signal?: AbortSignal;
}
export interface GenerationContext {
  payload: string; template: string; defaultTitle: string; issues: string[];
  excludedFiles: number; truncated: boolean;
}
export async function listTemplates(git: GitReader, sha: string, signal?: AbortSignal): Promise<string[]> {
  return (await git.trackedFiles(sha, signal, '.gitlab/merge_request_templates')).filter(path => /^\.gitlab\/merge_request_templates\/[^/]+\.md$/i.test(path)).sort();
}
export async function buildContext(git: GitReader, options: ContextOptions): Promise<GenerationContext> {
  const { source, target, signal } = options;
  await git.ensureCommit(source.commit, signal); await git.ensureCommit(target.commit, signal);
  const base = await git.mergeBase(target.commit, source.commit, signal);
  const extra = options.excludePatterns ?? [];
  if (extra.length > 100 || extra.some(p => p.length > 256)) throw new Error('Use at most 100 exclusion patterns of 256 characters each.');
  const raw = await git.read(['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--numstat', '-z', base, source.commit, '--'], signal);
  const entries = raw.split('\0').filter(Boolean).map(entry => {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(entry);
    if (!match) throw new Error('Git returned an invalid change list.');
    return { added: match[1]!, removed: match[2]!, path: match[3]! };
  }).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const included = entries.filter(entry => entry.added !== '-' && entry.removed !== '-' && !excluded(entry.path, extra));
  // Keep argv under conservative cross-platform command-line limits.
  const selected: typeof entries = []; let argumentCharacters = 0;
  for (const entry of included) {
    if (selected.length >= 300 || argumentCharacters + entry.path.length > 12000) break;
    selected.push(entry); argumentCharacters += entry.path.length + 3;
  }
  const patch = selected.length ? await git.read(['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-color', '--unified=3', base, source.commit, '--', ...selected.map(entry => entry.path)], signal, 8 * 1024 * 1024) : '';
  const log = await git.read(['log', '--no-show-signature', '--format=%H%x00%B%x00', '--max-count=101', `${target.commit}..${source.commit}`, '--'], signal);
  const chunks = log.split('\0'); const commits: { sha: string; message: string }[] = [];
  for (let i = 0; i + 1 < chunks.length; i += 2) commits.push({ sha: chunks[i]!.trim(), message: chunks[i + 1]!.trim() });
  const template = options.templatePath ? await git.blob(source.commit, options.templatePath, signal) ?? '' : '';
  const instructions = options.instructionsPath ? await git.blob(source.commit, options.instructionsPath, signal) ?? '' : '';
  const issues = [...new Set((source.name + '\n' + commits.map(c => c.message).join('\n')).match(/\b[A-Z][A-Z0-9]+-\d+\b|(?<!\w)#\d+\b/g) ?? [])].sort();
  const collectionTruncated = selected.length < included.length || commits.length > 100;
  const value = {
    source, target, mergeBase: base,
    notice: collectionTruncated ? 'TRUNCATED: file or commit collection limit reached.' : 'Committed changes only; no test execution evidence supplied.',
    issues, template, projectInstructions: instructions,
    commits: commits.slice(0, 100), files: selected, excludedFiles: entries.length - included.length,
    omittedFiles: included.length - selected.length, diff: patch,
  };
  const payload = boundContext(value, options.limit);
  const defaultTitle = (commits[0]?.message.split(/\r?\n/)[0] || source.name).slice(0, 248);
  return { payload, template, defaultTitle, issues, excludedFiles: entries.length - included.length, truncated: collectionTruncated || JSON.parse(payload).truncated === true };
}
