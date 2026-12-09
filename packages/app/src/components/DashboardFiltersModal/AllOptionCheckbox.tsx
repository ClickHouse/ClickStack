import { useEffect } from 'react';
import { useController, useWatch } from 'react-hook-form';
import { ALL_SELECTION_MAX_OPTIONS } from '@hyperdx/common-utils/dist/variableSelection';
import { Checkbox } from '@mantine/core';

import { FilterFormControl } from './filterFormState';

export type AllOptionFilterType = 'STATIC_LIST' | 'SQL_QUERY';

const DESCRIPTIONS: Record<AllOptionFilterType, string> = {
  STATIC_LIST:
    'Selects every option at once. $variable and $__filter get every option, and $__conditionalAll expands to 1=1.',
  SQL_QUERY: `Selects every option the query returns, up to ${ALL_SELECTION_MAX_OPTIONS.toLocaleString('en-US')}; add a LIMIT if it can return more. $variable and $__filter get every option, and $__conditionalAll expands to 1=1.`,
};

export const isAllOptionFilterType = (
  type: string,
): type is AllOptionFilterType =>
  type === 'STATIC_LIST' || type === 'SQL_QUERY';

/**
 * Opts a filter into offering "All" in its dropdown. Disabled for
 * single-select filters, which don't offer it.
 */
export const AllOptionCheckbox = ({
  control,
  filterType,
}: {
  control: FilterFormControl;
  filterType: AllOptionFilterType;
}) => {
  const isSingleSelect = useWatch({ control, name: 'isSingleSelect' });
  const {
    field: { value, onChange, ...field },
  } = useController({ control, name: 'allowAll' });

  useEffect(() => {
    if (isSingleSelect && value) onChange(false);
  }, [isSingleSelect, value, onChange]);

  return (
    <Checkbox
      {...field}
      checked={!isSingleSelect && value}
      onChange={onChange}
      disabled={isSingleSelect}
      size="xs"
      label='Include "All" option'
      description={
        isSingleSelect
          ? 'Not available with single select.'
          : DESCRIPTIONS[filterType]
      }
      data-testid="filter-allow-all-checkbox"
    />
  );
};
