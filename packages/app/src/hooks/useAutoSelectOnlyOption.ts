import { useEffect } from 'react';

/**
 * Selects a dropdown's only option whenever it offers exactly one and holds
 * anything else, replacing a selection it no longer offers.
 */
export function useAutoSelectOnlyOption({
  options,
  selected,
  onSelect,
}: {
  /**
   * What the dropdown currently offers. Undefined turns this off: the filter
   * hasn't opted in, or its options aren't known yet.
   */
  options: readonly string[] | undefined;
  selected: readonly string[];
  onSelect: (option: string) => void;
}) {
  const onlyOption = options?.length === 1 ? options[0] : undefined;
  const isSelected = selected.length === 1 && selected[0] === onlyOption;

  useEffect(() => {
    if (onlyOption != null && !isSelected) onSelect(onlyOption);
  }, [onlyOption, isSelected, onSelect]);
}
