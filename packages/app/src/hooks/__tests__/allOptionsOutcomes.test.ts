import { getLoadedAllOptions } from '@/hooks/allOptionsOutcomes';

describe('getLoadedAllOptions', () => {
  it('keeps loaded "All" selections, including ones with no options', () => {
    const options = getLoadedAllOptions(
      [
        { name: 'env', values: ['dev', 'prod'], all: true },
        { name: 'empty', values: [], all: true },
        { name: 'loading', values: [], all: true },
        { name: 'picked', values: ['a'] },
      ],
      new Map([['loading', { isLoading: true, message: 'Loading' }]]),
    );

    expect(options).toEqual(
      new Map([
        ['env', ['dev', 'prod']],
        ['empty', []],
      ]),
    );
  });
});
