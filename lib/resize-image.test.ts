import { describe, expect, it } from 'vitest';
import { fitWithin } from './resize-image';

describe('fitWithin', () => {
  it('shrinks the longest side to the limit, in either orientation', () => {
    expect(fitWithin({ width: 4000, height: 3000 }, 2000)).toEqual({
      width: 2000,
      height: 1500,
    });
    expect(fitWithin({ width: 3000, height: 4000 }, 2000)).toEqual({
      width: 1500,
      height: 2000,
    });
  });

  it('never enlarges', () => {
    expect(fitWithin({ width: 300, height: 400 }, 2000)).toEqual({
      width: 300,
      height: 400,
    });
  });
});
