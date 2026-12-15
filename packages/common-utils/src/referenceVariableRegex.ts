import { uniq } from 'lodash';
import isSafeRegex from 'safe-regex';

import {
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
  /**
   * Variables the regex reads have no selection yet, or "All" whose options
   * haven't loaded, so nothing is offered.
   */
  | { kind: 'pending'; variables: string[] }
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
 * The variables a regex needs a selection from before it can apply. A value
 * variable in the default `regex` format renders `.*` while empty, so it never
 * waits. A data source or connection variable renders nothing until selected,
 * and "All" stands for its options, so it waits for them to load.
 */
function getPendingVariables(
  pattern: string,
  variables: ChartVariable[],
): string[] {
  const byName = new Map(variables.map(variable => [variable.name, variable]));
  return uniq(
    getRegexReferences(pattern)
      .filter(reference => {
        const variable = byName.get(reference.name);
        if (variable == null || hasSelection(variable)) return false;
        return (
          variable.all === true ||
          variable.reference != null ||
          (reference.format ?? 'regex') !== 'regex'
        );
      })
      .map(reference => reference.name),
  );
}

/**
 * Substitute `variables` into a variable's regex and compile it. "All" must
 * already be expanded to its options (`expandAllSelections`); until then it
 * leaves the regex pending. Matching ignores case unless `caseSensitive`.
 */
export function resolveOptionRegex(
  pattern: string | undefined,
  variables: ChartVariable[],
  { caseSensitive = false }: { caseSensitive?: boolean } = {},
): ResolvedOptionRegex {
  if (!pattern) return NO_OPTION_REGEX;
  const pending = getPendingVariables(pattern, variables);
  if (pending.length > 0) return { kind: 'pending', variables: pending };
  let substituted: string;
  try {
    substituted = substituteVariables(pattern, {
      variables,
      inputLanguage: 'regex',
    });
  } catch (error) {
    return { kind: 'invalid', message: getErrorMessage(error) };
  }
  const compiled = compileOptionRegex(substituted, caseSensitive ? '' : 'i');
  return 'regex' in compiled
    ? { kind: 'ready', regex: compiled.regex }
    : { kind: 'invalid', message: compiled.error };
}

/** Whether a variable's resolved regex offers the option named `name`. */
export function isOfferedByOptionRegex(
  name: string,
  optionRegex: ResolvedOptionRegex | undefined,
): boolean {
  if (optionRegex == null || optionRegex.kind === 'none') return true;
  return optionRegex.kind === 'ready' && optionRegex.regex.test(name);
}

/**
 * Why a regex can't be used whatever the referenced variables select, or
 * undefined when it can. It's checked twice: with each reference as an empty
 * group, and with each `regex`-format reference as `.*`, how an empty value
 * renders. Every other rendering of the `regex` format is a single atom. Other
 * formats insert values unescaped, so only the dashboard can check those.
 */
export function getOptionRegexError(pattern: string): string | undefined {
  const tokens = scanTemplateTokens(pattern, VARIABLE_MACRO_NAMES, {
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

/** The data source and connection variables that depend on themselves, directly or not. */
export function getCyclicReferenceVariables(
  filters: DashboardFilter[] | undefined,
): ReferenceVariableEntry[] {
  const { entries, dependencies } = getDependencyGraph(filters);
  const reachesSelf = (start: ReferenceVariableEntry) => {
    const seen = new Set<ReferenceVariableEntry>();
    const stack = dependencies(start);
    while (stack.length > 0) {
      const entry = stack.pop();
      if (entry == null || seen.has(entry)) continue;
      if (entry === start) return true;
      seen.add(entry);
      stack.push(...dependencies(entry));
    }
    return false;
  };
  return entries.filter(reachesSelf);
}
