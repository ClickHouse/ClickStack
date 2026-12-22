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
  DashboardFilterOptionsFilter,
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
   * Variables the regex reads are on "All" but their options can't be used,
   * e.g. their query failed or returned too many, so nothing is offered.
   */
  | { kind: 'unavailable'; variables: string[]; message: string }
  /**
   * Variables the regex reads are on "All" and their options haven't loaded.
   * Options aren't narrowed until they do, so a selection isn't dropped while
   * they load. Unlike `pending`, no one needs to act.
   */
  | { kind: 'loading'; variables: string[] }
  /** The substituted regex doesn't compile or isn't safe to run, so nothing is offered. */
  | { kind: 'invalid'; message: string };

const NO_OPTION_REGEX: ResolvedOptionRegex = { kind: 'none' };

/** Why an "All" selection's options aren't available yet, or at all. */
export type OptionRegexUnavailableVariable = {
  /** True while the options load; otherwise they can't be loaded. */
  isLoading: boolean;
  message: string;
};

const UNSAFE_REGEX_MESSAGE =
  'This regex could take too long to match. Avoid nested quantifiers such as (a+)+ and long runs of repeated parts.';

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

/** The regex a filter's options filter matches labels with, if it has one. */
export function getOptionRegexPattern(filter: {
  optionsFilter?: DashboardFilterOptionsFilter;
}): string | undefined {
  return filter.optionsFilter?.type === 'regex'
    ? filter.optionsFilter.pattern
    : undefined;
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
 * for its options: it waits while they load, offers nothing when they can't
 * be loaded, and once loaded renders like the same values picked by hand.
 */
function getWaitingVariables(
  pattern: string,
  variables: ChartVariable[],
  unavailableVariables: ReadonlyMap<string, OptionRegexUnavailableVariable>,
) {
  const byName = new Map(variables.map(variable => [variable.name, variable]));
  const pending: string[] = [];
  const loading: string[] = [];
  const failed: { name: string; message: string }[] = [];
  for (const reference of getRegexReferences(pattern)) {
    const variable = byName.get(reference.name);
    if (variable == null || hasSelection(variable)) continue;
    const unavailable = variable.all
      ? unavailableVariables.get(variable.name)
      : undefined;
    if (unavailable?.isLoading) {
      loading.push(variable.name);
    } else if (unavailable) {
      failed.push({ name: variable.name, message: unavailable.message });
    } else if (
      variable.reference != null ||
      (reference.format ?? 'regex') !== 'regex'
    ) {
      pending.push(variable.name);
    }
  }
  return { pending: uniq(pending), loading: uniq(loading), failed };
}

const NO_UNAVAILABLE_VARIABLES: ReadonlyMap<
  string,
  OptionRegexUnavailableVariable
> = new Map();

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
 * A regex as written, with the variables it references filled in: what the
 * editor shows. It means the same as what `resolveOptionRegex` matches with,
 * but only groups a reference a quantifier follows, so it reads like the
 * input. Undefined when substitution fails.
 */
export function substituteOptionRegex(
  pattern: string,
  variables: ChartVariable[],
): string | undefined {
  const delimited = DELIMITED_REGEX.exec(pattern);
  const source = delimited ? delimited[1] : pattern;
  try {
    const substituted = substituteVariables(
      groupRegexReferences(source, { onlyBeforeQuantifier: true }),
      { variables, inputLanguage: 'regex' },
    );
    return delimited ? `/${substituted}/${delimited[2]}` : substituted;
  } catch {
    return undefined;
  }
}

/**
 * Substitute `variables` into a variable's regex and compile it. "All" must
 * already be expanded to its options (`expandAllSelections`); those that
 * aren't are in `unavailableVariables`.
 */
export function resolveOptionRegex(
  pattern: string | undefined,
  variables: ChartVariable[],
  {
    unavailableVariables = NO_UNAVAILABLE_VARIABLES,
  }: {
    /** Variables on "All" whose options are loading or can't be loaded. */
    unavailableVariables?: ReadonlyMap<string, OptionRegexUnavailableVariable>;
  } = {},
): ResolvedOptionRegex {
  if (!pattern) return NO_OPTION_REGEX;
  const parsed = parseOptionRegex(pattern);
  if ('error' in parsed) return { kind: 'invalid', message: parsed.error };
  const unknown = getUnknownVariables(parsed.source, variables);
  if (unknown.length > 0) {
    return {
      kind: 'invalid',
      message: `${unknown.map(name => `$${name}`).join(', ')} isn't a variable on this dashboard.`,
    };
  }
  const { pending, loading, failed } = getWaitingVariables(
    parsed.source,
    variables,
    unavailableVariables,
  );
  if (pending.length > 0) return { kind: 'pending', variables: pending };
  if (failed.length > 0) {
    return {
      kind: 'unavailable',
      variables: failed.map(({ name }) => name),
      message: failed.map(({ message }) => message).join(' '),
    };
  }
  if (loading.length > 0) return { kind: 'loading', variables: loading };
  let substituted: string;
  try {
    substituted = substituteVariables(groupRegexReferences(parsed.source), {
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

const scanRegexTokens = (source: string) =>
  scanTemplateTokens(source, VARIABLE_MACRO_NAMES, {
    onMalformed: 'skip',
    skipSqlComments: false,
  });

/**
 * Wrap each `regex`-format reference in a group, so a quantifier after it
 * applies to the whole value: `$env?` makes all of `prod` optional, not `d`.
 */
function groupRegexReferences(
  source: string,
  { onlyBeforeQuantifier = false } = {},
): string {
  const tokens = scanRegexTokens(source);
  return tokens
    .map((token, i) => {
      if (token.kind === 'text') return token.text;
      if (token.kind === 'macro') return token.raw;
      const format = token.kind === 'braced' ? token.format : undefined;
      if ((format ?? 'regex') !== 'regex') return token.raw;
      const next = tokens.at(i + 1);
      const quantified = next?.kind === 'text' && /^[?*+{]/.test(next.text);
      return onlyBeforeQuantifier && !quantified
        ? token.raw
        : `(?:${token.raw})`;
    })
    .join('');
}

/** The variables a regex references that aren't in `variables`. */
function getUnknownVariables(
  source: string,
  variables: ChartVariable[],
): string[] {
  const names = new Set(variables.map(({ name }) => name));
  return getOptionRegexVariables(source).filter(name => !names.has(name));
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
 * group, and with each `regex`-format reference as `(?:.*)`, how an empty
 * value renders. `regex`-format references are always grouped
 * (`groupRegexReferences`). Other formats insert values unescaped, so only the
 * dashboard can check those.
 */
export function getOptionRegexError(pattern: string): string | undefined {
  const parsed = parseOptionRegex(pattern);
  if ('error' in parsed) return parsed.error;
  const tokens = scanRegexTokens(parsed.source);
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
    emptyProbe += (format ?? 'regex') === 'regex' ? '(?:.*)' : '(?:)';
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
    ...getOptionRegexVariables(getOptionRegexPattern(filter)),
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
      ...getOptionRegexVariables(getOptionRegexPattern(filter)),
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
