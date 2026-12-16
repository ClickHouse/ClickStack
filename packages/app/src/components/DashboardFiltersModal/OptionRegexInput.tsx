import { useFormState } from 'react-hook-form';
import { OptionRegexUnavailableVariable } from '@hyperdx/common-utils/dist/referenceVariableRegex';
import {
  ChartVariable,
  DashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import { Code, Stack, Text, TextInput } from '@mantine/core';

import { CustomInputWrapper } from './CustomInputWrapper';
import { FilterFormControl } from './filterFormState';
import { OptionRegexMatches, OptionRegexTarget } from './OptionRegexMatches';
import { validateOptionRegex } from './optionRegexValidation';

interface OptionRegexInputProps {
  control: FilterFormControl;
  /** Filters other than the one being edited, to detect dependency cycles. */
  otherFilters: DashboardFilter[];
  /** What the variable offers. */
  target: OptionRegexTarget;
  /** The dashboard's other variables, with their current selections, for the preview. */
  variables?: ChartVariable[];
  /** Variables on "All" whose options are loading or can't be loaded. */
  unavailableVariables?: ReadonlyMap<string, OptionRegexUnavailableVariable>;
}

const EXAMPLES = [
  { regex: '^prod', meaning: 'starts with "prod", "Prod" or "PROD"' },
  { regex: 'logs$', meaning: 'ends with "logs"' },
  { regex: 'prod|staging', meaning: 'contains "prod" or "staging"' },
  { regex: '^$env', meaning: 'starts with the value selected in $env' },
  { regex: '/^Prod/', meaning: 'starts with "Prod", matching case' },
];

function OptionRegexExamples() {
  return (
    <Stack gap={2} data-testid="filter-option-regex-examples">
      <Text size="xs" c="dimmed">
        Matching ignores case. Wrap the regex in slashes to match case.
      </Text>
      <Text size="xs" c="dimmed">
        Regex examples, matching names that:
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
  unavailableVariables,
}: OptionRegexInputProps) => {
  const { errors } = useFormState({ control });

  return (
    <CustomInputWrapper
      label="Dropdown values filter"
      tooltipText={`Optional regex. The dropdown only offers ${target} whose name matches. May reference the dashboard's other variables as $name or \${name.field}; their values are matched literally, or as regex with \${name:csv}.`}
      error={errors.regex}
    >
      <Stack gap="xs">
        <TextInput
          placeholder={`Regex on ${target === 'sources' ? 'source' : 'connection'} names, e.g. ^prod`}
          data-testid="filter-option-regex-input"
          {...control.register('regex', {
            validate: (value, values) =>
              validateOptionRegex(value, values, { otherFilters, variables }),
          })}
        />
        <OptionRegexMatches
          control={control}
          target={target}
          variables={variables}
          unavailableVariables={unavailableVariables}
        />
        <OptionRegexExamples />
      </Stack>
    </CustomInputWrapper>
  );
};
