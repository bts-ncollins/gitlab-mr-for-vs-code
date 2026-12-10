import { expect, it } from 'vitest';
import { parseContent } from '../../src/ai/types';
it('accepts a bounded structured title and Markdown description', () => {
  expect(parseContent('{"title":"Fix parser","description":"## Changes\\nHandles empty input."}')).toEqual({ title: 'Fix parser', description: '## Changes\nHandles empty input.' });
});
it.each(['{}', '{"title":" ","description":""}', '{"title":"a\\nb","description":"x"}', '{"title":"x","description":0}', '{"title":"x","description":"y","command":"push"}'])('rejects invalid generated content %s', (raw) => {
  expect(() => parseContent(raw)).toThrow();
});
