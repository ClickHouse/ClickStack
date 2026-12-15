import { useMemo } from 'react';
import { parseAsString, parseAsStringEnum, useQueryStates } from 'nuqs';
import { Filter, SourceKind } from '@hyperdx/common-utils/dist/types';

import { useResolvedSourceParam } from '@/hooks/useResolvedSourceParam';
import { parseAsJsonEncoded, parseAsStringEncoded } from '@/utils/queryParsers';

// This is outside as it needs to be a stable reference
const queryStateMap = {
  source: parseAsString,
  where: parseAsStringEncoded,
  select: parseAsStringEncoded,
  whereLanguage: parseAsStringEnum<'sql' | 'lucene'>(['sql', 'lucene']),
  filters: parseAsJsonEncoded<Filter[]>(),
  orderBy: parseAsStringEncoded,
};

/**
 * The search in the URL: the query the page is showing, as opposed to the
 * one being edited in the form.
 */
export function useSearchUrlConfig() {
  const [rawSearchedConfig, setSearchedConfig] = useQueryStates(queryStateMap);

  // `?source=` accepts a source name as well as a source ID. Resolve it to an ID
  // here. The param is not changed until the user changes the source in the UI.
  const { source: searchedSource } = useResolvedSourceParam(
    rawSearchedConfig.source,
    {
      kinds: [SourceKind.Log, SourceKind.Trace],
    },
  );

  const searchedConfig = useMemo(
    () => ({ ...rawSearchedConfig, source: searchedSource?.id }),
    [rawSearchedConfig, searchedSource?.id],
  );

  return {
    /** The URL params as written. `source` may be a source name. */
    rawSearchedConfig,
    /** The URL params with `source` resolved to a source ID. */
    searchedConfig,
    searchedSource,
    setSearchedConfig,
  };
}

type SearchUrlConfig = ReturnType<typeof useSearchUrlConfig>;
export type SearchedConfig = SearchUrlConfig['searchedConfig'];
export type SetSearchedConfig = SearchUrlConfig['setSearchedConfig'];
