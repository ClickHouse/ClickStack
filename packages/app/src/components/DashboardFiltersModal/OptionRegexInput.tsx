import { useFormState } from 'react-hook-form';
import {
  getCyclicReferenceVariables,
  getOptionRegexError,
} from '@hyperdx/common-utils/dist/referenceVariableRegex';
import {
  ChartVariable,
  DashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import { Checkbox, Code, Group, Stack, Text, TextInput } from '@mantine/core';

import { CustomInputWrapper } from './CustomInputWrapper';
import {
  FilterFormControl,
  FilterFormValues,
  toSavedFilter,
} from './filterFormState';
import { OptionRegexMatches, OptionRegexTarget } from './OptionRegexMatches';

interface OptionRegexInputProps {
  control: FilterFormControl;
  /** Filters other than the one being edited, to detect dependency cycles. */
  otherFilters: DashboardFilter[];
  /** What the variable offers. */
  target: OptionRegexTarget;
  /** The dashboard's other variables, with their current selections, for the preview. */
  variables?: ChartVariable[];
}

const EXAMPLES = [
  { regex: '^prod', meaning: 'starts with "prod"' },
  { regex: 'logs$', meaning: 'ends with "logs"' },
  { regex: 'prod|staging', meaning: 'contains "prod" or "staging"' },
  { regex: '^$env-', meaning: 'starts with the value selected in $env' },
];

const toCandidateFilter = (values: FilterFormValues) => {
  try {
    return toSavedFilter(values);
  } catch {
    // The rest of the form is mid-edit; its own fields report why
    return undefined;
  }
};

function OptionRegexExamples() {
  return (
    <Stack gap={2} data-testid="filter-option-regex-examples">
      <Text size="xs" c="dimmed">
        Examples, matching names that:
      </Text>
      {EXAMPLES.map(({ regex, meaning }) => (
        <Text key={regex} size="xs" c="dimmed">
          <Code>{regex}</Code> {meaning}
        </Text>
      ))}
    </Stack>
  );
}

/** A data source or connection variable's regex over its options' names. */
export const OptionRegexInput = ({
  control,
  otherFilters,
  target,
  variables,
}: OptionRegexInputProps) => {
  const { errors } = useFormState({ control });

  return (
    <CustomInputWrapper
      label="Name regex"
      tooltipText={`Only offers ${target} whose name matches. Reference other variables as $name or \${name.field}. Values are matched literally; use \${name:csv} to insert one as regex.`}
      error={errors.regex}
    >
      <Stack gap="xs">
        <Group gap="sm" wrap="nowrap">
          <TextInput
            flex={1}
            placeholder="Leave empty to offer them all"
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
                  getCyclicReferenceVariables([
                    ...otherFilters,
                    candidate,
                  ]).some(({ filter }) => filter.id === candidate.id);
                return isCyclic
                  ? 'This variable would depend on its own selection'
                  : true;
              },
            })}
          />
          <Checkbox
            size="xs"
            label="Match case"
            data-testid="filter-option-regex-case-input"
            {...control.register('isRegexCaseSensitive')}
          />
        </Group>
        <OptionRegexMatches
          control={control}
          target={target}
          variables={variables}
        />
        <OptionRegexExamples />
      </Stack>
    </CustomInputWrapper>
  );
};
