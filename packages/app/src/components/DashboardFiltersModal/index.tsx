import { useCallback, useEffect, useState } from 'react';
import {
  BroadcastFilter,
  ChartVariable,
  DashboardFilter,
  TSource,
} from '@hyperdx/common-utils/dist/types';

import { UnavailableVariable } from '@/hooks/allOptionsOutcomes';

import { DashboardFilterEditForm } from './DashboardFilterEditForm';
import { DashboardFiltersEmptyState } from './DashboardFiltersEmptyState';
import { DashboardFiltersList } from './DashboardFiltersList';

interface DashboardFiltersEditModalProps {
  opened: boolean;
  filters: DashboardFilter[];
  isLoading?: boolean;
  source?: TSource;
  /** Whether to offer the broadcast / variable controls. */
  showVariableOptions: boolean;
  /** Whether to show the options for marking a filter as required. */
  showRequiredFilterOptions: boolean;
  /** The dashboard's variables, if any */
  variables?: ChartVariable[];
  /** Variables whose "All" options are loading or unavailable, which filter previews wait on. */
  unavailableVariables?: ReadonlyMap<string, UnavailableVariable>;
  /** The dashboard's date range, which filter previews run over */
  dateRange?: [Date, Date];
  /** The filter selections that broadcast to a source, for filter previews */
  getDashboardFilters?: (sourceId: string) => BroadcastFilter[];
  onClose: () => void;
  onSaveFilter: (filter: DashboardFilter) => void;
  onRemoveFilter: (id: string) => void;
  /** Moves the filter at `fromIndex` to `toIndex`. Omit to hide reorder controls. */
  onReorderFilter?: (fromIndex: number, toIndex: number) => void;
}

const DashboardFiltersModal = ({
  opened,
  filters,
  isLoading,
  source,
  showVariableOptions,
  showRequiredFilterOptions,
  variables,
  unavailableVariables,
  dateRange,
  getDashboardFilters,
  onClose,
  onSaveFilter,
  onRemoveFilter,
  onReorderFilter,
}: DashboardFiltersEditModalProps) => {
  // Undefined when not editing, set to the filter being edited when editing.
  // The filter is undefined when creating a new one.
  const [editState, setEditState] = useState<{ filter?: DashboardFilter }>();

  const startEditing = useCallback(
    (filter?: DashboardFilter) => setEditState({ filter }),
    [],
  );
  const stopEditing = useCallback(() => setEditState(undefined), []);

  useEffect(() => {
    if (opened) {
      setEditState(undefined);
    }
  }, [opened]);

  const handleAddNewFilter = useCallback(() => setEditState({}), []);

  const handleSaveFilter = useCallback(
    (filter: DashboardFilter) => {
      setEditState(undefined);
      onSaveFilter(filter);
    },
    [onSaveFilter],
  );

  if (!opened) {
    return null;
  } else if (editState) {
    return (
      <DashboardFilterEditForm
        filter={editState.filter}
        filters={filters}
        source={source}
        showVariableOptions={showVariableOptions}
        showRequiredFilterOptions={showRequiredFilterOptions}
        variables={variables}
        unavailableVariables={unavailableVariables}
        dateRange={dateRange}
        getDashboardFilters={getDashboardFilters}
        onSave={handleSaveFilter}
        onCancel={stopEditing}
        onClose={onClose}
      />
    );
  } else if (filters.length === 0) {
    return (
      <DashboardFiltersEmptyState
        onCreateFilter={handleAddNewFilter}
        onClose={onClose}
      />
    );
  } else {
    return (
      <DashboardFiltersList
        filters={filters}
        onEdit={startEditing}
        onRemove={onRemoveFilter}
        onReorder={onReorderFilter}
        onClose={onClose}
        onAddNew={handleAddNewFilter}
        isLoading={isLoading}
        hideAppliesTo={!!source}
        showVariableOptions={showVariableOptions}
      />
    );
  }
};

export default DashboardFiltersModal;
