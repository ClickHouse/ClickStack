import { useCallback, useMemo } from 'react';
import {
  isOfferedByOptionRegex,
  ResolvedOptionRegex,
} from '@hyperdx/common-utils/dist/referenceVariableRegex';
import {
  isSourceOfferedByVariable,
  toVariableReference,
} from '@hyperdx/common-utils/dist/referenceVariables';
import {
  ConnectionDashboardFilter as ConnectionFilter,
  DataSourceDashboardFilter as DataSourceFilter,
  TSource,
} from '@hyperdx/common-utils/dist/types';
import {
  Center,
  CheckIcon,
  ComboboxItem,
  Group,
  Select,
  Stack,
  Text,
} from '@mantine/core';
import { IconServer, IconStack } from '@tabler/icons-react';

import { isValueInSelectData } from '@/components/SelectControlled';
import {
  getSourceOptionIcon,
  sourceSelectFilter,
  SourceSelectGroup,
  useFilteredSortedSourceItems,
  useSourceKindMap,
} from '@/components/sourceSelectUtils';
import { useAutoSelectOnlyOption } from '@/hooks/useAutoSelectOnlyOption';
import { useConnectionItems } from '@/hooks/useConnectionItems';
import { useSources } from '@/source';

import {
  DashboardFilterLabel,
  FilterCaution,
  FilterEffect,
  getPendingVariablesTooltip,
} from './DashboardFilterLabel';

import sourceSelectStyles from '@styles/SourceSelectControlled.module.scss';

const NO_PENDING_VARIABLES: string[] = [];
const NO_SELECTION: string[] = [];

type ReferenceVariableFilterProps = {
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  effect: FilterEffect;
  requiredTooltip: string;
  /** The variable's regex with the other variables' selections substituted. */
  optionRegex?: ResolvedOptionRegex;
  /** Whether to select the only offered option by itself. */
  autoSelectOnlyOption?: boolean;
};

/**
 * The filter bar control shared by data source and connection variables: a
 * single picker over the IDs the variable can select.
 */
function ReferenceVariableSelect({
  name,
  items,
  value,
  onChange,
  effect,
  requiredTooltip,
  pendingVariables = NO_PENDING_VARIABLES,
  optionRegex,
  autoSelectOnlyOption,
  placeholder,
  renderIcon,
}: ReferenceVariableFilterProps & {
  name: string;
  items: ComboboxItem[] | SourceSelectGroup[];
  pendingVariables?: string[];
  placeholder: string;
  renderIcon: (value: string | null) => React.ReactNode;
}) {
  // A selection that is no longer offered (deleted, disabled, or no longer
  // allowed by the variable) shows as empty, so it reads as unselected.
  const isOffered = useMemo(
    () => isValueInSelectData(items, value),
    [items, value],
  );
  const selected = value && isOffered ? value : null;
  const offeredIds = useMemo(
    () =>
      items.flatMap(item =>
        'items' in item ? item.items.map(({ value }) => value) : item.value,
      ),
    [items],
  );
  useAutoSelectOnlyOption({
    // A loading regex offers everything until it resolves
    options:
      autoSelectOnlyOption && optionRegex?.kind !== 'loading'
        ? offeredIds
        : undefined,
    selected: selected ? [selected] : NO_SELECTION,
    onSelect: onChange,
  });
  const allPendingVariables = useMemo(
    () =>
      optionRegex?.kind === 'pending'
        ? [...new Set([...pendingVariables, ...optionRegex.variables])]
        : pendingVariables,
    [pendingVariables, optionRegex],
  );

  const renderOption = useCallback(
    ({ option, checked }: { option: ComboboxItem; checked?: boolean }) => (
      <Group gap="xs" wrap="nowrap">
        {checked ? (
          <Center w={16}>
            <CheckIcon size={10} />
          </Center>
        ) : (
          renderIcon(option.value)
        )}
        <Text size="xs">{option.label}</Text>
      </Group>
    ),
    [renderIcon],
  );

  return (
    <Stack gap={2}>
      <DashboardFilterLabel name={name} effect={effect}>
        {selected == null && (
          <FilterCaution
            label={requiredTooltip}
            testId={`dashboard-filter-required-${name}`}
          />
        )}
        {allPendingVariables.length > 0 && (
          <FilterCaution
            label={getPendingVariablesTooltip(allPendingVariables)}
            testId={`dashboard-filter-pending-variable-${name}`}
          />
        )}
        {optionRegex?.kind === 'loading' && (
          <FilterCaution
            label={`Waiting for the options of ${optionRegex.variables.map(toVariableReference).join(', ')} to load.`}
            testId={`dashboard-filter-loading-variable-${name}`}
          />
        )}
        {optionRegex?.kind === 'unavailable' && (
          <FilterCaution
            label={optionRegex.message}
            testId={`dashboard-filter-unavailable-variable-${name}`}
            variant="danger"
          />
        )}
        {optionRegex?.kind === 'invalid' && (
          <FilterCaution
            label={`Invalid regex: ${optionRegex.message}`}
            testId={`dashboard-filter-invalid-regex-${name}`}
            variant="danger"
          />
        )}
      </DashboardFilterLabel>
      <Select
        w={250}
        size="xs"
        placeholder={placeholder}
        data={items}
        value={selected}
        onChange={id => onChange(id ?? undefined)}
        renderOption={renderOption}
        classNames={{ groupLabel: sourceSelectStyles.groupLabel }}
        maxDropdownHeight={300}
        filter={sourceSelectFilter}
        leftSection={renderIcon(selected)}
        searchable
        allowDeselect={false}
        data-testid={`dashboard-filter-select-${name}`}
      />
    </Stack>
  );
}

/**
 * A data source variable's picker. `filter` carries its connection resolved;
 * while that connection's variable is unselected no source is offered.
 */
export const DataSourceDashboardFilter = ({
  filter,
  pendingVariables,
  ...props
}: ReferenceVariableFilterProps & {
  filter: DataSourceFilter;
  pendingVariables?: string[];
}) => {
  const { data: sources } = useSources();
  const sourceKindMap = useSourceKindMap(sources);
  const isSourceAllowed = useCallback(
    (source: TSource) =>
      isSourceOfferedByVariable(source, filter) &&
      isOfferedByOptionRegex(source.name, props.optionRegex),
    [filter, props.optionRegex],
  );
  const items = useFilteredSortedSourceItems({
    sources,
    isSourceAllowed,
    groupBySection: true,
  });
  const renderIcon = useCallback(
    (value: string | null) =>
      getSourceOptionIcon(value ?? undefined, sourceKindMap) ?? (
        <IconStack size={16} />
      ),
    [sourceKindMap],
  );

  return (
    <ReferenceVariableSelect
      {...props}
      name={filter.name}
      items={items}
      pendingVariables={pendingVariables}
      placeholder="Select a source"
      renderIcon={renderIcon}
    />
  );
};

const renderConnectionIcon = () => <IconServer size={16} />;

/** A connection variable's picker. */
export const ConnectionDashboardFilter = ({
  filter,
  ...props
}: ReferenceVariableFilterProps & { filter: ConnectionFilter }) => {
  const allItems = useConnectionItems({ sorted: true });
  const items = useMemo(
    () =>
      allItems.filter(item =>
        isOfferedByOptionRegex(item.label, props.optionRegex),
      ),
    [allItems, props.optionRegex],
  );

  return (
    <ReferenceVariableSelect
      {...props}
      name={filter.name}
      items={items}
      placeholder="Select a connection"
      renderIcon={renderConnectionIcon}
    />
  );
};
