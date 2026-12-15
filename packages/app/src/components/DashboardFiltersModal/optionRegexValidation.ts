import {
  getCyclicReferenceVariables,
  getOptionRegexError,
} from '@hyperdx/common-utils/dist/referenceVariableRegex';
import {
  ChartVariable,
  DashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import { validateVariableReferencesInTemplate } from '@hyperdx/common-utils/dist/variables';

import { FilterFormValues, toSavedFilter } from './filterFormState';

const toCandidateFilter = (values: FilterFormValues) => {
  try {
    return toSavedFilter(values);
  } catch {
    // The rest of the form is mid-edit; its own fields report why
    return undefined;
  }
};

/**
 * The field that would make the variable being edited depend on its own
 * selection: its connection when that alone closes the loop, else its regex.
 * Undefined when there's no loop.
 */
export function getCycleField(
  values: FilterFormValues,
  otherFilters: DashboardFilter[],
): 'regex' | 'connection' | undefined {
  const isCyclic = (filter: DashboardFilter | undefined) =>
    filter != null &&
    getCyclicReferenceVariables([...otherFilters, filter]).some(
      entry => entry.filter.id === filter.id,
    );
  if (!isCyclic(toCandidateFilter(values))) return undefined;
  return isCyclic(toCandidateFilter({ ...values, regex: '' }))
    ? 'connection'
    : 'regex';
}

export const CYCLE_MESSAGE = 'This variable would depend on its own selection';

/** Why the regex field can't be saved, or true when it can. */
export function validateOptionRegex(
  value: string | undefined,
  values: FilterFormValues,
  {
    otherFilters,
    variables,
  }: { otherFilters: DashboardFilter[]; variables?: ChartVariable[] },
): string | true {
  const regex = value?.trim();
  if (!regex) return true;
  const error = getOptionRegexError(regex);
  if (error != null) return `Invalid regex: ${error}`;
  if (variables != null) {
    const { errors, warnings } = validateVariableReferencesInTemplate(
      regex,
      variables,
      { subject: 'The regex', language: 'regex' },
    );
    const [problem] = [...errors, ...warnings];
    if (problem) return problem;
  }
  return getCycleField(values, otherFilters) === 'regex' ? CYCLE_MESSAGE : true;
}
