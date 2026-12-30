import { renderHook } from '@testing-library/react';

import { useAutoSelectOnlyOption } from '@/hooks/useAutoSelectOnlyOption';

const run = (options: string[] | undefined, selected: string[]) => {
  const onSelect = jest.fn();
  renderHook(() => useAutoSelectOnlyOption({ options, selected, onSelect }));
  return onSelect;
};

describe('useAutoSelectOnlyOption', () => {
  it('selects the only option when nothing is selected', () => {
    expect(run(['prod'], [])).toHaveBeenCalledWith('prod');
  });

  it('replaces a selection that is no longer offered', () => {
    expect(run(['prod'], ['dev'])).toHaveBeenCalledWith('prod');
    expect(run(['prod'], ['prod', 'dev'])).toHaveBeenCalledWith('prod');
  });

  it.each([
    ['the only option is already selected', ['prod'], ['prod']],
    ['there are several options', ['prod', 'dev'], []],
    ['there are no options', [], []],
    ['the options are unknown', undefined, []],
  ])('leaves the selection alone when %s', (_case, options, selected) => {
    expect(run(options, selected)).not.toHaveBeenCalled();
  });

  it('selects once the options narrow to one', () => {
    const onSelect = jest.fn();
    const { rerender } = renderHook(
      ({ options }) =>
        useAutoSelectOnlyOption({ options, selected: [], onSelect }),
      { initialProps: { options: ['prod', 'dev'] } },
    );
    expect(onSelect).not.toHaveBeenCalled();

    rerender({ options: ['dev'] });
    expect(onSelect).toHaveBeenCalledWith('dev');
  });
});
