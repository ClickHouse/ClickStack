import { useEffect, useMemo, useState } from 'react';
import { JSDataType } from '@hyperdx/common-utils/dist/clickhouse';
import {
  Field,
  parseKeyPath,
  TableConnection,
} from '@hyperdx/common-utils/dist/core/metadata';
import { BuilderChartConfigWithDateRange } from '@hyperdx/common-utils/dist/types';

import {
  resolveTableConnection,
  useFetchFacets,
} from '@/components/DBSearchPageFilters/hooks';
import { fieldMatchRank } from '@/components/SearchInput/luceneSuggest';
import type { FieldAtCursor } from '@/components/SearchInput/luceneTerm';
import { NOW } from '@/config';
import { deduplicate2dArray, type Facet } from '@/hooks/useMetadata';
import { useStableCallback } from '@/hooks/useStableCallback';
import { useSource } from '@/source';
import { mergePath, useDebounce } from '@/utils';

function chartConfigFromTableConnection(
  tc: TableConnection,
  timestampValueExpression: string,
  dateRange: [Date, Date],
): BuilderChartConfigWithDateRange {
  return {
    from: {
      tableName: tc.tableName,
      databaseName: tc.databaseName,
    },
    connection: tc.connectionId,
    source: undefined,
    select: '',
    where: '',
    timestampValueExpression,
    dateRange,
  };
}

// Derive top-level Map column names from a fields list. Matches on the
// canonical `JSDataType.Map` rather than the raw ClickHouse type string so
// wrapped Map types (e.g. `LowCardinality(Map(...))`, `Nullable(Map(...))`)
// are detected too: `convertCHDataTypeToJSType` unwraps those wrappers before
// classifying. Top-level only (path.length === 1) since nested Map sub-keys
// surface as deeper path segments and are not themselves Map-typed parents.
//
// Exported separately so a regression in `useAutoCompleteOptions`'s Map
// derivation trips a unit test: dropping or breaking this filter would
// silently re-introduce the array-index emission HDX-4369 fixed.
export function deriveMapColumnsFromFields(
  fields: readonly Field[] | undefined,
): string[] {
  return (fields ?? [])
    .filter(f => f.path.length === 1 && f.jsType === JSDataType.Map)
    .map(f => f.path[0]);
}

export interface ILanguageFormatter {
  formatFieldValue: (f: Field) => string;
  formatFieldLabel: (f: Field) => string;
  formatKeyValPair: (key: string, value: string) => string;
}

const NO_FIELD: FieldAtCursor = { name: '', typedColon: false };

// Map columns can return objects as values, so compare by content.
const sameValues = (a: Facet['value'], b: Facet['value']) =>
  a.length === b.length &&
  a.every((v, i) => v === b[i] || JSON.stringify(v) === JSON.stringify(b[i]));

export function useAutoCompleteOptions(
  formatter: ILanguageFormatter,
  {
    tableConnection: _tableConnection,
    additionalSuggestions,
    sourceId,
    dateRange,
    fieldAtCursor = NO_FIELD,
  }: {
    tableConnection?: TableConnection | TableConnection[];
    additionalSuggestions?: string[];
    sourceId?: string;
    dateRange?: [Date, Date];
    /** The field at the input's cursor, whose values to fetch */
    fieldAtCursor?: FieldAtCursor;
  },
) {
  const { data: source } = useSource({ id: sourceId });
  // Values are fetched once the cursor settles, not for every field typed
  // through on the way.
  const field = useDebounce(fieldAtCursor, 300);

  const effectiveDateRange: [Date, Date] = useMemo(
    () => dateRange ?? [new Date(NOW - 24 * 60 * 60 * 1000), new Date(NOW)],
    [dateRange],
  );
  const tableConnection = _tableConnection
    ? Array.isArray(_tableConnection)
      ? _tableConnection[0]
      : _tableConnection
    : undefined;

  // Build chart config and keys for fetching values from rollup tables
  const chartConfig = useMemo<BuilderChartConfigWithDateRange>(
    () =>
      chartConfigFromTableConnection(
        resolveTableConnection(source, tableConnection),
        source?.timestampValueExpression ?? '',
        effectiveDateRange,
      ),
    [effectiveDateRange, source, tableConnection],
  );

  const {
    data: fetchFacetsData,
    isLoading: isFacetsLoading,
    loadMoreFacetsForKey,
    extraFacetKeys,
    loadMoreLoadingKeys,
  } = useFetchFacets({
    chartConfig,
    sourceId: sourceId ?? null,
    tableConnection,
    dateRange: effectiveDateRange,
    mode: 'all',
    disableValues: true,
  });
  const scope = [
    sourceId,
    tableConnection?.connectionId,
    tableConnection?.databaseName,
    tableConnection?.tableName,
  ].join('|');

  // Live Tail moves the time range every few seconds and the fields are
  // refetched for each new range, emptying the list until they arrive. Keep
  // the last list meanwhile, so the dropdown and its highlight don't blink;
  // another table starts afresh.
  const [lastFields, setLastFields] = useState({
    scope,
    fields: fetchFacetsData.keys,
  });
  useEffect(() => {
    if (isFacetsLoading) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLastFields(prev =>
      prev.scope === scope && prev.fields === fetchFacetsData.keys
        ? prev
        : { scope, fields: fetchFacetsData.keys },
    );
  }, [isFacetsLoading, fetchFacetsData.keys, scope]);
  const fields =
    isFacetsLoading && lastFields.scope === scope
      ? lastFields.fields
      : fetchFacetsData.keys;

  const { fieldCompleteOptions, fieldCompleteMap } = useMemo(() => {
    const _columns = (fields ?? []).filter(c => c.jsType !== null);

    const fieldCompleteMap = new Map<string, Field>();
    const baseOptions = _columns.map(c => {
      const val = {
        value: formatter.formatFieldValue(c),
        label: formatter.formatFieldLabel(c),
      };
      fieldCompleteMap.set(val.value, c);
      return val;
    });

    const suggestionOptions =
      additionalSuggestions?.map(column => ({
        value: column,
        label: column,
      })) ?? [];

    const fieldCompleteOptions = [...baseOptions, ...suggestionOptions];

    return { fieldCompleteOptions, fieldCompleteMap };
  }, [formatter, fields, additionalSuggestions]);

  // The field whose values to fetch: the one named at the cursor, or, once a
  // `:` is typed, the one field matching it as suggestions do, ignoring case
  // or by its ending (`service.name:` for `ResourceAttributes.service.name`):
  // the best tier with any match decides, and only an unambiguous one fetches.
  const searchField = useMemo(() => {
    const exact = fieldCompleteMap.get(field.name);
    if (exact != null || !field.typedColon || field.name === '') {
      return exact ?? null;
    }
    const typed = field.name.toLowerCase();
    let best = Infinity;
    let matches: Field[] = [];
    for (const [key, candidate] of fieldCompleteMap) {
      const rank = fieldMatchRank(key.toLowerCase(), typed);
      if (rank < 0 || rank > best) continue;
      if (rank < best) {
        best = rank;
        matches = [];
      }
      matches.push(candidate);
    }
    return matches.length === 1 ? matches[0] : null;
  }, [fieldCompleteMap, field]);

  // Map columns from the field list, so a path like `['LogAttributes', '1']`
  // on a Map(String, ...) renders as `LogAttributes['1']` instead of the
  // illegal array `LogAttributes[2]`. HDX-4369.
  const mapColumns = useMemo(
    () => deriveMapColumnsFromFields(fields),
    [fields],
  );

  // Moving back to a field already looked up needs no second query. Stable,
  // and the effect below follows the loaded keys rather than the loading
  // ones: it runs when the field changes or a scope change (time range,
  // source) clears what was loaded, but not when a fetch fails, so a failure
  // isn't retried in a loop.
  const fetchValues = useStableCallback((key: string) => {
    if (extraFacetKeys.has(key) || loadMoreLoadingKeys.has(key)) return;
    loadMoreFacetsForKey(key);
  });
  const valuesKey = useMemo(
    () =>
      searchField == null || searchField.type.startsWith('Map')
        ? null
        : mergePath(searchField.path, [], mapColumns),
    [searchField, mapColumns],
  );
  useEffect(() => {
    if (valuesKey != null) fetchValues(valuesKey);
  }, [valuesKey, fetchValues, extraFacetKeys]);

  // Values already looked up this session, per table. `useFetchFacets` drops
  // them whenever the time range moves (every Live Tail tick), which would
  // leave a bare word (`front`) nothing to match; values seen a moment ago
  // are still good suggestions, and keeping them costs no query.
  const keyValues = fetchFacetsData.keyValues;
  const [seenValues, setSeenValues] = useState(() => ({
    scope,
    byKey: new Map<string, Facet['value']>(),
  }));
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSeenValues(prev => {
      // On a new table, this render's values still belong to the old one
      // (they are cleared upstream right after), so start empty.
      if (prev.scope !== scope) return { scope, byKey: new Map() };
      const byKey = new Map(prev.byKey);
      let changed = false;
      for (const kv of keyValues ?? []) {
        const known = byKey.get(kv.key);
        if (kv.value.length === 0) continue;
        if (known != null && sameValues(known, kv.value)) continue;
        byKey.set(kv.key, kv.value);
        changed = true;
      }
      // Unchanged: return the same state so React skips the render.
      return changed ? { scope, byKey } : prev;
    });
  }, [keyValues, scope]);

  // Build key-value pair suggestions
  const keyValCompleteOptions = useMemo<
    { value: string; label: string }[]
  >(() => {
    return [...seenValues.byKey]
      .map(([key, value]) => ({ key, value }))
      .flatMap(kv => {
        const fieldName = parseKeyPath(kv.key).join('.');
        return kv.value.flatMap((v: string | Record<string, string>) => {
          if (typeof v === 'object' && v !== null) {
            // Map columns can return objects like { 'service.name': 'frontend' }
            return Object.entries(v).map(([subKey, subVal]) => {
              const formatted = formatter.formatKeyValPair(
                `${fieldName}.${subKey}`,
                subVal,
              );
              return { value: formatted, label: formatted };
            });
          }
          const formatted = formatter.formatKeyValPair(fieldName, v);
          return { value: formatted, label: formatted };
        });
      });
  }, [seenValues, formatter]);

  // Combine all autocomplete options
  const options = useMemo(() => {
    return deduplicate2dArray([fieldCompleteOptions, keyValCompleteOptions]);
  }, [fieldCompleteOptions, keyValCompleteOptions]);

  // The values seen for the field at the cursor, for editors that complete a
  // value on its own (SQL) rather than as a `field:value` pair.
  // Keyed on the name, not the field, which is rebuilt with each field list.
  const searchFieldName =
    searchField != null ? formatter.formatFieldValue(searchField) : null;
  const searchFieldValues =
    valuesKey != null ? seenValues.byKey.get(valuesKey) : undefined;
  const fieldValues = useMemo(
    () =>
      searchFieldName != null && searchFieldValues != null
        ? {
            name: searchFieldName,
            values: searchFieldValues.filter(v => typeof v === 'string'),
          }
        : null,
    [searchFieldName, searchFieldValues],
  );

  return { options, fieldValues, isLoadingValues: isFacetsLoading };
}
