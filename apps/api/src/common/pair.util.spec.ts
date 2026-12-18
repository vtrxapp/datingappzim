import { canonicalPair } from './pair.util';

describe('canonicalPair', () => {
  it('returns the same order regardless of input order', () => {
    expect(canonicalPair('a', 'b')).toEqual(canonicalPair('b', 'a'));
  });
});
