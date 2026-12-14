import { useFormState } from 'react-hook-form';
import {
  getCyclicReferenceVariables,
  getOptionRegexError,
} from '@hyperdx/common-utils/dist/referenceVariableRegex';
import { DashboardFilter } from '@hyperdx/common-utils/dist/types';
import { TextInput } from '@mantine/core';

import { CustomInputWrapper } from './CustomInputWrapper';
import {
  FilterFormControl,
  FilterFormValues,
  toSavedFilter,
} from './filterFormState';

interface OptionRegexInputProps {
  control: FilterFormControl;
  /** Filters other than the one being edited, to detect dependency cycles. */
  otherFilters: DashboardFilter[];
  /** What the variable offers, e.g. "sources". */
  noun: string;
}

const toCandidateFilter = (values: FilterFormValues) => {
  try {
    return toSavedFilter(values);
  } catch {
    // The rest of the form is mid-edit; its own fields report why
    return undefined;
  }
};

/** A data source or connection variable's regex over its options' names. */
export const OptionRegexInput = ({
  control,
  otherFilters,
  noun,
}: OptionRegexInputProps) => {
  const { errors } = useFormState({ control });

  return (
    <CustomInputWrapper
      label="Name regex"
      tooltipText={`Only offers ${noun} whose name matches. Reference other variables as $name or \${name.field}. Values are matched literally; use \${name:csv} to insert one as regex.`}
      error={errors.regex}
    >
      <TextInput
        placeholder="e.g. ^$env-"
        data-testid="filter-option-regex-input"
        {...control.register('regex', {
          validate: (value, values) => {
            const regex = value?.trim();
            if (!regex) return true;
            const error = getOptionRegexError(regex);
            if (error != null) return `Invalid regex: ${error}`;
            const candidate = toCandidateFilter(values);
            const isCyclic =
              candidate != null &&
              getCyclicReferenceVariables([...otherFilters, candidate]).some(
                ({ filter }) => filter.id === candidate.id,
              );
            return isCyclic
              ? 'This variable would depend on its own selection'
              : true;
          },
        })}
      />
    </CustomInputWrapper>
  );
};
