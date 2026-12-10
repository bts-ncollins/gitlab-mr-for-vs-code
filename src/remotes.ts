export interface Remote { name: string; fetchUrl?: string; pushUrl?: string }
export interface ProjectAddress { host: string; project: string }
export interface RemoteChoice extends ProjectAddress { remote: string; role: 'fetch' | 'push' | 'fetch/push' }

export function parseRemote(raw: string): ProjectAddress | undefined {
  if (/[\x00-\x20]/.test(raw) || /^[a-z]:[\\/]/i.test(raw)) return;
  let host: string, path: string;
  if (raw.includes('://')) {
    // Check before URL normalization, which otherwise hides traversal segments.
    if (/\/(?:\.|%2e){1,2}(?:\/|$)/i.test(raw)) return;
    let url: URL;
    try { url = new URL(raw); } catch { return; }
    if (!['https:', 'http:', 'ssh:'].includes(url.protocol) || url.search || url.hash) return;
    host = url.protocol === 'ssh:' ? url.hostname : url.host;
    path = url.pathname.replace(/^\//, '');
  } else {
    const match = /^(?:[^@/:]+@)?([a-z\d.-]+):(.+)$/i.exec(raw);
    if (!match) return;
    host = match[1]!; path = match[2]!;
  }
  if (!/^[a-z\d](?:[a-z\d.-]*[a-z\d])?(?::\d{1,5})?$/i.test(host)) return;
  try { path = path.split('/').map(segment => decodeURIComponent(segment)).join('/'); } catch { return; }
  path = path.replace(/\.git$/, '');
  const parts = path.split('/');
  if (parts.length < 2 || parts.some(part => !/^[a-z\d_.-]+$/i.test(part) || part === '.' || part === '..')) return;
  // Encoded separators are ambiguous even when decoding happens to produce a valid path.
  if (/%(?:2f|5c)/i.test(raw)) return;
  return { host: host.toLowerCase(), project: path };
}
export function remoteChoices(remotes: readonly Remote[]): RemoteChoice[] {
  const choices: RemoteChoice[] = [];
  for (const remote of remotes) {
    const fetch = remote.fetchUrl ? parseRemote(remote.fetchUrl) : undefined;
    const push = remote.pushUrl ? parseRemote(remote.pushUrl) : undefined;
    const same = fetch && push && fetch.host === push.host && fetch.project === push.project;
    if (fetch) choices.push({ ...fetch, remote: remote.name, role: same ? 'fetch/push' : 'fetch' });
    if (push && !same) choices.push({ ...push, remote: remote.name, role: 'push' });
  }
  return choices;
}
