import { getAllSelectionOutcomes } from '@/hooks/allOptionsOutcomes';

describe('getAllSelectionOutcomes', () => {
  it('splits "All" selections into loaded, failed and loading', () => {
    const { options, failures } = getAllSelectionOutcomes(
      [
        { name: 'env', values: ['dev', 'prod'], all: true },
        { name: 'empty', values: [], all: true },
        { name: 'loading', values: [], all: true },
        { name: 'failed', values: [], all: true },
        { name: 'picked', values: ['a'] },
      ],
      new Map([
        ['loading', { isLoading: true, message: 'Loading' }],
        ['failed', { isLoading: false, message: 'Too many options.' }],
      ]),
    );

    expect(options).toEqual(
      new Map([
        ['env', ['dev', 'prod']],
        ['empty', []],
      ]),
    );
    expect(failures).toEqual(new Map([['failed', 'Too many options.']]));
  });
});
