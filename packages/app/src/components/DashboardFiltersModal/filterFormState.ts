import { Control } from 'react-hook-form';
import {
  getFilterVariableName,
  isFilterAutoSelectEnabled,
  isFilterBroadcastEnabled,
  isFilterGlobalRequirement,
  isFilterRequired,
  isFilterVariableEnabled,
  isReferenceVariableFilterType,
} from '@hyperdx/common-utils/dist/filters';
import { getOptionRegexPattern } from '@hyperdx/common-utils/dist/referenceVariableRegex';
import {
  AdhocDashboardFilter,
  DashboardFilter,
  DashboardFilterSchema,
  DataSourceDashboardFilter,
  PromqlLabelDashboardFilter,
  QueryExpressionDashboardFilter,
  SqlQueryDashboardFilter,
  StaticListDashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import { isFilterSingleSelect } from '@hyperdx/common-utils/dist/variables';

import { getStoredLanguage } from '@/components/SearchInput/SearchWhereInput';

/**
 * Flattened intersection of available dashboard filter types, representing the type
 * of a dashboard filter form which can be switched between filter type. Deliberately
 * not a `DashboardFilter`, since a mid-edit form may not be a valid DashboardFilter value.
 */
export type FilterFormValues = {
  type: DashboardFilter['type'];
  /** Boolean version of the persisted numeric `minSelections`. */
  isRequired: boolean;
  /** Always set, unlike the stored field, whose default lives in `isFilterGlobalRequirement`. */
  isGlobalRequirement: boolean;
  /** Boolean version of the persisted numeric `maxSelections`. */
  isSingleSelect: boolean;
} & Omit<
  QueryExpressionDashboardFilter,
  'type' | 'minSelections' | 'isGlobalRequirement' | 'maxSelections'
> &
  Omit<
    StaticListDashboardFilter,
    | 'type'
    | 'isBroadcastEnabled'
    | 'isVariableEnabled'
    | 'minSelections'
    | 'isGlobalRequirement'
    | 'maxSelections'
  > &
  Omit<
    PromqlLabelDashboardFilter,
    | 'type'
    | 'isBroadcastEnabled'
    | 'isVariableEnabled'
    | 'minSelections'
    | 'isGlobalRequirement'
    | 'maxSelections'
  > &
  Pick<AdhocDashboardFilter, 'sourceType' | 'sources'> &
  Pick<DataSourceDashboardFilter, 'allowedSourceKinds' | 'connection'> & {
    /** A data source or connection variable's options filter regex; empty for none. */
    regex?: string;
  } & Pick<SqlQueryDashboardFilter, 'connection' | 'sqlTemplate'>;

export type FilterFormControl = Control<FilterFormValues>;

export const toFormValues = (
  filter?: DashboardFilter,
  presetSourceId?: string,
): FilterFormValues => {
  const queried = filter?.type === 'QUERY_EXPRESSION' ? filter : undefined;
  const staticList = filter?.type === 'STATIC_LIST' ? filter : undefined;
  const promqlLabel = filter?.type === 'PROMETHEUS_LABEL' ? filter : undefined;
  const adhoc = filter?.type === 'ADHOC' ? filter : undefined;
  const dataSource = filter?.type === 'DATA_SOURCE' ? filter : undefined;
  const connection = filter?.type === 'CONNECTION' ? filter : undefined;
  const sqlQuery = filter?.type === 'SQL_QUERY' ? filter : undefined;

  return {
    id: filter?.id ?? crypto.randomUUID(),
    type: filter?.type ?? 'QUERY_EXPRESSION',
    name: filter?.name ?? '',
    variableName: filter?.variableName ?? '',
    isBroadcastEnabled: filter ? isFilterBroadcastEnabled(filter) : true,
    isVariableEnabled: filter ? isFilterVariableEnabled(filter) : false,
    isRequired: filter ? isFilterRequired(filter) : false,
    isGlobalRequirement: filter ? isFilterGlobalRequirement(filter) : false,
    isSingleSelect: filter ? isFilterSingleSelect(filter) : false,
    autoSelectOnlyOption: filter ? isFilterAutoSelectEnabled(filter) : false,

    // QUERY_EXPRESSION fields
    expression: queried?.expression ?? '',
    source:
      queried?.source ??
      promqlLabel?.source ??
      sqlQuery?.source ??
      presetSourceId ??
      '',
    sourceMetricType: queried?.sourceMetricType,
    where: queried?.where ?? adhoc?.where ?? '',
    whereLanguage:
      queried?.whereLanguage ??
      adhoc?.whereLanguage ??
      getStoredLanguage() ??
      'sql',
    appliesToSourceIds:
      queried?.appliesToSourceIds ?? adhoc?.appliesToSourceIds ?? [],

    // STATIC_LIST fields
    options: staticList?.options ?? [],

    // STATIC_LIST and SQL_QUERY fields
    allowAll: staticList?.allowAll ?? sqlQuery?.allowAll ?? false,

    // PROMETHEUS_LABEL fields
    label: promqlLabel?.label ?? '',
    match: promqlLabel?.match ?? '',

    // ADHOC fields
    sourceType: adhoc?.sourceType ?? 'sql',
    sources: adhoc?.sources ?? [],

    // DATA_SOURCE fields
    allowedSourceKinds: dataSource?.allowedSourceKinds ?? [],

    // DATA_SOURCE and SQL_QUERY fields
    connection: dataSource?.connection ?? sqlQuery?.connection ?? '',

    // DATA_SOURCE and CONNECTION fields
    regex: getOptionRegexPattern(dataSource ?? connection ?? {}) ?? '',

    // SQL_QUERY fields
    sqlTemplate: sqlQuery?.sqlTemplate ?? '',
  };
};

/** Normalizes the form values into the filter that gets stored. */
export const toSavedFilter = (values: FilterFormValues): DashboardFilter => {
  // Pulled out of the spread below so no key is stored unless it's relevant
  const {
    isRequired,
    isGlobalRequirement,
    isSingleSelect,
    allowAll,
    autoSelectOnlyOption,
    ...rest
  } = values;
  // False isn't stored
  const autoSelect = autoSelectOnlyOption ? { autoSelectOnlyOption: true } : {};
  const selectionLimits = {
    ...autoSelect,
    ...(isRequired
      ? {
          minSelections: 1,
          ...(isGlobalRequirement ? { isGlobalRequirement: true } : {}),
        }
      : {}),
    ...(isSingleSelect ? { maxSelections: 1 } : {}),
  };

  // Single-select filters don't offer "All", and false isn't stored
  const allowAllValue = allowAll && !isSingleSelect ? true : undefined;

  if (values.type === 'STATIC_LIST') {
    return DashboardFilterSchema.parse({
      ...rest,
      options: values.options.map(option => option.trim()),
      allowAll: allowAllValue,
      isBroadcastEnabled: false,
      isVariableEnabled: true,
      variableName: getFilterVariableName(values),
      ...selectionLimits,
    });
  }

  if (values.type === 'PROMETHEUS_LABEL') {
    return DashboardFilterSchema.parse({
      ...rest,
      label: values.label.trim(),
      match: values.match?.trim() || undefined,
      isBroadcastEnabled: false,
      isVariableEnabled: true,
      variableName: getFilterVariableName(values),
      ...selectionLimits,
    });
  }

  if (values.type === 'SQL_QUERY') {
    return DashboardFilterSchema.parse({
      ...rest,
      source: values.source || undefined,
      sqlTemplate: values.sqlTemplate.trim(),
      allowAll: allowAllValue,
      isBroadcastEnabled: false,
      isVariableEnabled: true,
      variableName: getFilterVariableName(values),
      ...selectionLimits,
    });
  }

  // Reference variables are always single-select and required, so only the
  // global requirement checkbox is consulted
  if (isReferenceVariableFilterType(values.type)) {
    return DashboardFilterSchema.parse({
      id: values.id,
      type: values.type,
      name: values.name,
      ...(values.type === 'DATA_SOURCE'
        ? {
            allowedSourceKinds: values.allowedSourceKinds,
            connection: values.connection || undefined,
          }
        : {}),
      // Spaces can be part of the pattern, so only a blank regex is dropped
      optionsFilter: values.regex?.trim()
        ? { type: 'regex', pattern: values.regex, target: 'label' }
        : undefined,
      minSelections: 1,
      maxSelections: 1,
      ...(isGlobalRequirement ? { isGlobalRequirement: true } : {}),
      ...autoSelect,
      isBroadcastEnabled: false,
      isVariableEnabled: true,
      variableName: getFilterVariableName(values),
    });
  }

  const appliesTo = values.appliesToSourceIds?.filter(id => !!id?.length);
  const trimmedWhere = values.where?.trim() ?? '';
  const whereFields = {
    where: trimmedWhere || undefined,
    whereLanguage: trimmedWhere ? (values.whereLanguage ?? 'sql') : undefined,
  };

  // Selection limits don't apply to conditions, so they aren't stored.
  if (values.type === 'ADHOC') {
    return DashboardFilterSchema.parse({
      id: values.id,
      type: values.type,
      name: values.name,
      sourceType: values.sourceType,
      sources: values.sources,
      // Only SQL suggestions can be narrowed; the input is hidden otherwise
      ...(values.sourceType === 'sql' ? whereFields : {}),
      isBroadcastEnabled: true,
      appliesToSourceIds: appliesTo?.length ? appliesTo : undefined,
      isVariableEnabled: true,
      variableName: getFilterVariableName(values),
    });
  }

  const isVariableEnabled = isFilterVariableEnabled(values);

  return DashboardFilterSchema.parse({
    ...rest,
    ...whereFields,
    appliesToSourceIds: appliesTo?.length ? appliesTo : undefined,
    isBroadcastEnabled: isFilterBroadcastEnabled(values),
    isVariableEnabled,
    variableName: isVariableEnabled ? getFilterVariableName(values) : undefined,
    ...selectionLimits,
  });
};
