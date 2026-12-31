import { describe, it, expect } from 'vitest';
import { parseEmailList, removeEmailAt, splitEmails, MAX_NOTIFY_EMAILS } from './emailList';

describe('emailList', () => {
  it('splits Excel-pasted lines and other separators', () => {
    expect(splitEmails('a@x.com\r\nb@x.com;c@x.com, d@x.com  e@x.com\n\n')).toEqual([
      'a@x.com',
      'b@x.com',
      'c@x.com',
      'd@x.com',
      'e@x.com',
    ]);
    expect(splitEmails(undefined)).toEqual([]);
  });

  it('separates valid, invalid and duplicate addresses', () => {
    const r = parseEmailList('A@x.com\nbad\nb@x.com\na@X.com\nno@dot');
    expect(r.valid).toEqual(['a@x.com', 'b@x.com']);
    expect(r.invalid).toEqual([
      { index: 2, text: 'bad' },
      { index: 5, text: 'no@dot' },
    ]);
    expect(r.duplicates).toBe(1);
  });

  it('removes one entry by its position', () => {
    expect(removeEmailAt('a@x.com\nbad\nb@x.com', 2)).toBe('a@x.com\nb@x.com');
  });

  it('limit is 50', () => {
    expect(MAX_NOTIFY_EMAILS).toBe(50);
  });
});
