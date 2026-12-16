import { describe, expect, it } from 'vitest';
import { mentionedNames, splitMentions } from '../src/mentions';

describe('mentions', () => {
  it('cuts the text at the names, the longest first', () => {
    expect(splitMentions('Hi @Ann Lee, see @Ann!', ['Ann', 'Ann Lee'])).toEqual([
      { text: 'Hi ' },
      { text: '@Ann Lee', name: 'Ann Lee' },
      { text: ', see ' },
      { text: '@Ann', name: 'Ann' },
      { text: '!' },
    ]);
  });

  it('leaves longer words, email addresses and unknown names alone', () => {
    expect([...mentionedNames('@Anna, me@Ann.com and @Bob', ['Ann'])]).toEqual([]);
    expect(splitMentions('', ['Ann'])).toEqual([]);
    expect(splitMentions('no names', [])).toEqual([{ text: 'no names' }]);
  });

  it('works with any script and with signs in a name', () => {
    expect([...mentionedNames('(@Олена К.) та @Dev (QA)', ['Олена К.', 'Dev (QA)', 'Олен'])]).toEqual(['Олена К.', 'Dev (QA)']);
  });
});
