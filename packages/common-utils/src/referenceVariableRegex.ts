import { uniq } from 'lodash';
import isSafeRegex from 'safe-regex';

import {
  getFilterValuesTemplate,
  getFilterVariableName,
  isAdhocFilter,
  isFilterVariableEnabled,
  isReferenceVariableFilter,
} from '@/filters';
import {
  getFilterReferenceFields,
  getReferenceFieldValues,
  getReferenceVariableFilters,
  parseVariableReference,
} from '@/referenceVariables';
import {
  ChartVariable,
  ConnectionDashboardFilter,
  DashboardFilter,
  DataSourceDashboardFilter,
} from '@/types';
import {
  getReferencedVariableNames,
  getVariableReferences,
  hasSelection,
  scanTemplateTokens,
  substituteVariables,
  VARIABLE_FORMATS,
  VARIABLE_MACRO_NAMES,
} from '@/variables';

/**
 * A data source or connection variable's regex, with the selections of the
 * variables it references substituted.
 */
export type ResolvedOptionRegex =
  /** No regex: the variable offers every option its other settings allow. */
  | { kind: 'none' }
  | { kind: 'ready'; regex: RegExp }
  /** Variables the regex reads have no selection yet, so nothing is offered. */
  | { kind: 'pending'; variables: string[] }
  /**
   * Variables the regex reads are on "All" and their options haven't loaded.
   * Options aren't narrowed until they do, so a selection isn't dropped while
   * they load. Unlike `pending`, no one needs to act.
   */
  | { kind: 'loading'; variables: string[] }
  /** The substituted regex doesn't compile or isn't safe to run, so nothing is offered. */
  | { kind: 'invalid'; message: string };

const NO_OPTION_REGEX: ResolvedOptionRegex = { kind: 'none' };

const UNSAFE_REGEX_MESSAGE =
  'Nested quantifiers, such as (a+)+, can make matching hang. Simplify the regex.';

const getRegexReferences = (pattern: string) =>
  getVariableReferences(pattern, { skipSqlComments: false }).filter(
    reference => reference.kind !== 'macro',
  );

const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Compile a regex, or say why it can't be used. Each dashboard viewer's
 * browser runs it, so a pattern that can backtrack catastrophically is
 * refused rather than left to hang the tab.
 */
function compileOptionRegex(
  pattern: string,
  flags = '',
): { regex: RegExp } | { error: string } {
  let regex: RegExp;
  try {
    // Only run once safe-regex has passed it, against source and connection names
    // eslint-disable-next-line security/detect-non-literal-regexp
    regex = new RegExp(pattern, flags);
  } catch (error) {
    return { error: getErrorMessage(error) };
  }
  return isSafeRegex(regex) ? { regex } : { error: UNSAFE_REGEX_MESSAGE };
}

/** The variables a regex references, deduplicated. */
export function getOptionRegexVariables(pattern: string | undefined): string[] {
  return pattern
    ? uniq(getRegexReferences(pattern).map(reference => reference.name))
    : [];
}

/**
 * The variables a regex waits on before it can apply. A value variable in the
 * default `regex` format renders `.*` while empty, so it never waits. A data
 * source or connection variable renders nothing until selected. "All" stands
 * for its options, so it waits while they load; once loaded, even to none, it
 * renders like any other selection.
 */
function getWaitingVariables(
  pattern: string,
  variables: ChartVariable[],
  loadingVariables: ReadonlySet<string>,
): { pending: string[]; loading: string[] } {
  const byName = new Map(variables.map(variable => [variable.name, variable]));
  const pending: string[] = [];
  const loading: string[] = [];
  for (const reference of getRegexReferences(pattern)) {
    const variable = byName.get(reference.name);
    if (variable == null || hasSelection(variable)) continue;
    if (variable.all) {
      if (loadingVariables.has(variable.name)) loading.push(variable.name);
    } else if (
      variable.reference != null ||
      (reference.format ?? 'regex') !== 'regex'
    ) {
      pending.push(variable.name);
    }
  }
  return { pending: uniq(pending), loading: uniq(loading) };
}

const NO_LOADING_VARIABLES: ReadonlySet<string> = new Set();

// `/source/flags`, as written in JavaScript
const DELIMITED_REGEX = /^\/(.+)\/([a-z]*)$/s;

/**
 * A regex's source and flags. A plain regex ignores case. Wrapping it in
 * slashes, as in `/^Prod/`, matches case, unless followed by `i`.
 */
export function parseOptionRegex(
  pattern: string,
): { source: string; flags: string } | { error: string } {
  const delimited = DELIMITED_REGEX.exec(pattern);
  if (delimited == null) return { source: pattern, flags: 'i' };
  const [, source, flags] = delimited;
  if (!/^i?$/.test(flags)) {
    return { error: `Only the i flag can follow /regex/, not "${flags}".` };
  }
  return { source, flags };
}

/**
 * Substitute `variables` into a variable's regex and compile it. "All" must
 * already be expanded to its options (`expandAllSelections`); those still
 * loading are named in `loadingVariables`.
 */
export function resolveOptionRegex(
  pattern: string | undefined,
  variables: ChartVariable[],
  {
    loadingVariables = NO_LOADING_VARIABLES,
  }: {
    /** Variables on "All" whose options haven't loaded. */
    loadingVariables?: ReadonlySet<string>;
  } = {},
): ResolvedOptionRegex {
  if (!pattern) return NO_OPTION_REGEX;
  const parsed = parseOptionRegex(pattern);
  if ('error' in parsed) return { kind: 'invalid', message: parsed.error };
  const { pending, loading } = getWaitingVariables(
    parsed.source,
    variables,
    loadingVariables,
  );
  if (pending.length > 0) return { kind: 'pending', variables: pending };
  if (loading.length > 0) return { kind: 'loading', variables: loading };
  let substituted: string;
  try {
    substituted = substituteVariables(parsed.source, {
      variables,
      inputLanguage: 'regex',
    });
  } catch (error) {
    return { kind: 'invalid', message: getErrorMessage(error) };
  }
  const compiled = compileOptionRegex(substituted, parsed.flags);
  return 'regex' in compiled
    ? { kind: 'ready', regex: compiled.regex }
    : { kind: 'invalid', message: compiled.error };
}

/** Whether a variable's resolved regex offers the option named `name`. */
export function isOfferedByOptionRegex(
  name: string,
  optionRegex: ResolvedOptionRegex | undefined,
): boolean {
  if (optionRegex == null) return true;
  switch (optionRegex.kind) {
    case 'none':
    case 'loading':
      return true;
    case 'ready':
      return optionRegex.regex.test(name);
    default:
      return false;
  }
}

/**
 * Why a regex can't be used whatever the referenced variables select, or
 * undefined when it can. It's checked twice: with each reference as an empty
 * group, and with each `regex`-format reference as `.*`, how an empty value
 * renders. Every other rendering of the `regex` format is a single atom. Other
 * formats insert values unescaped, so only the dashboard can check those.
 */
export function getOptionRegexError(pattern: string): string | undefined {
  const parsed = parseOptionRegex(pattern);
  if ('error' in parsed) return parsed.error;
  const tokens = scanTemplateTokens(parsed.source, VARIABLE_MACRO_NAMES, {
    onMalformed: 'skip',
    skipSqlComments: false,
  });
  let atomProbe = '';
  let emptyProbe = '';
  for (const token of tokens) {
    if (token.kind === 'text') {
      atomProbe += token.text;
      emptyProbe += token.text;
      continue;
    }
    if (token.kind === 'macro') {
      atomProbe += token.raw;
      emptyProbe += token.raw;
      continue;
    }
    const format = token.kind === 'braced' ? token.format : undefined;
    if (format != null && !VARIABLE_FORMATS.some(known => known === format)) {
      return `${token.raw} uses an unknown format. Expected one of: ${VARIABLE_FORMATS.join(', ')}.`;
    }
    atomProbe += '(?:)';
    emptyProbe += (format ?? 'regex') === 'regex' ? '.*' : '(?:)';
  }
  for (const probe of [atomProbe, emptyProbe]) {
    const compiled = compileOptionRegex(probe);
    if ('error' in compiled) return compiled.error;
  }
  return undefined;
}

type ReferenceVariableEntry = {
  filter: DataSourceDashboardFilter | ConnectionDashboardFilter;
  name: string;
};

/**
 * The data source and connection variables whose selections decide which
 * options a variable offers: its connection variable, and those its regex
 * reads.
 */
function getReferenceVariableDependencies(
  filter: ReferenceVariableEntry['filter'],
  referenceNames: ReadonlySet<string>,
): string[] {
  const connection =
    filter.type === 'DATA_SOURCE'
      ? parseVariableReference(filter.connection)
      : undefined;
  return uniq([
    ...(connection != null ? [connection] : []),
    ...getOptionRegexVariables(filter.regex),
  ]).filter(name => referenceNames.has(name));
}

function getDependencyGraph(filters: DashboardFilter[] | undefined) {
  const entries: ReferenceVariableEntry[] =
    getReferenceVariableFilters(filters);
  const names = new Set(entries.map(({ name }) => name));
  const byName = new Map<string, ReferenceVariableEntry>();
  for (const entry of entries) {
    // The first definition of a name wins, as in the filter bar
    if (!byName.has(entry.name)) byName.set(entry.name, entry);
  }
  const dependencies = (entry: ReferenceVariableEntry) =>
    getReferenceVariableDependencies(entry.filter, names).flatMap(
      name => byName.get(name) ?? [],
    );
  return { entries, dependencies };
}

/**
 * The dashboard's data source and connection variables, each after the
 * variables it depends on (`getReferenceVariableDependencies`) and otherwise
 * in filter order. A dependency cycle is broken where it is first entered.
 */
export function sortReferenceVariableFilters(
  filters: DashboardFilter[] | undefined,
): ReferenceVariableEntry[] {
  const { entries, dependencies } = getDependencyGraph(filters);
  const visited = new Set<ReferenceVariableEntry>();
  const sorted: ReferenceVariableEntry[] = [];
  const visit = (entry: ReferenceVariableEntry) => {
    if (visited.has(entry)) return;
    visited.add(entry);
    dependencies(entry).forEach(visit);
    sorted.push(entry);
  };
  entries.forEach(visit);
  return sorted;
}

/**
 * The variables a filter's options depend on: for a data source or connection
 * variable, its connection and the variables its regex reads; for any other
 * filter, the variables its source and connection fields and its options query
 * reference.
 */
function getFilterVariableReads(filter: DashboardFilter): string[] {
  if (isReferenceVariableFilter(filter)) {
    const connection =
      filter.type === 'DATA_SOURCE'
        ? parseVariableReference(filter.connection)
        : undefined;
    return uniq([
      ...(connection != null ? [connection] : []),
      ...getOptionRegexVariables(filter.regex),
    ]);
  }
  const fieldReads = getFilterReferenceFields(filter)
    .flatMap(({ key }) => getReferenceFieldValues(filter, key))
    .map(parseVariableReference)
    .filter((name): name is string => name != null);
  const values = getFilterValuesTemplate(filter);
  const templateReads = values
    ? getReferencedVariableNames(values.template, values.language)
    : [];
  return uniq([...fieldReads, ...templateReads]);
}

/**
 * The data source and connection variables that depend on their own
 * selection, directly or through other variables, such as a regex reading a
 * SQL query variable whose query reads the data source variable back.
 */
export function getCyclicReferenceVariables(
  filters: DashboardFilter[] | undefined,
): ReferenceVariableEntry[] {
  const byName = new Map<string, DashboardFilter>();
  for (const filter of filters ?? []) {
    if (isAdhocFilter(filter) || !isFilterVariableEnabled(filter)) continue;
    const name = getFilterVariableName(filter);
    // The first definition of a name wins, as in the filter bar
    if (name && !byName.has(name)) byName.set(name, filter);
  }
  const dependencies = (filter: DashboardFilter) =>
    getFilterVariableReads(filter).flatMap(name => byName.get(name) ?? []);
  const reachesSelf = (start: DashboardFilter) => {
    const seen = new Set<DashboardFilter>();
    const stack = dependencies(start);
    while (stack.length > 0) {
      const filter = stack.pop();
      if (filter == null || seen.has(filter)) continue;
      if (filter === start) return true;
      seen.add(filter);
      stack.push(...dependencies(filter));
    }
    return false;
  };
  return getReferenceVariableFilters(filters).filter(({ filter }) =>
    reachesSelf(filter),
  );
}
