import { expect, it } from 'vitest';
import { parseRemote, remoteChoices } from '../../src/remotes';
it.each([
  ['git@gitlab.example.com:team/nested/repo.git', 'gitlab.example.com', 'team/nested/repo'],
  ['https://user:token@gitlab.example.com:8443/team/repo.git', 'gitlab.example.com:8443', 'team/repo'],
  ['ssh://git@gitlab.example.com:2222/team/repo.git', 'gitlab.example.com', 'team/repo'],
])('parses %s without displaying credentials', (url, host, project) => {
  expect(parseRemote(url)).toEqual({ host, project });
});
it.each(['C:\\work\\repo', '/work/repo', 'file:///tmp/repo', 'https://gitlab.com/a/../b', 'https://gitlab.com/a/b?token=x', 'git@host:repo', 'https://host/a/%2Fbad'])('rejects unsafe or non-project remote %s', url => {
  expect(parseRemote(url)).toBeUndefined();
});
it('keeps distinct fetch/push destinations explicit and collapses identical URLs', () => {
  const choices = remoteChoices([{ name: 'origin', fetchUrl: 'git@host:a/r.git', pushUrl: 'https://host/b/r.git' }, { name: 'other', fetchUrl: 'https://host/a/r.git', pushUrl: 'https://host/a/r.git' }]);
  expect(choices.map(x => [x.remote, x.project, x.role])).toEqual([['origin', 'a/r', 'fetch'], ['origin', 'b/r', 'push'], ['other', 'a/r', 'fetch/push']]);
});
