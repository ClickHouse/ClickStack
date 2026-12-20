import { useFormState } from 'react-hook-form';
import { OptionRegexUnavailableVariable } from '@hyperdx/common-utils/dist/referenceVariableRegex';
import {
  ChartVariable,
  DashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import {
  ActionIcon,
  Code,
  Popover,
  Stack,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { IconHelpCircle } from '@tabler/icons-react';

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
  { regex: '^prod', meaning: 'Start with "prod", in any case' },
  { regex: 'logs$', meaning: 'End with "logs"' },
  { regex: 'prod|staging', meaning: 'Contain "prod" or "staging"' },
  { regex: '^$env', meaning: 'Start with the value selected in $env' },
  { regex: '/^Prod/', meaning: 'Start with "Prod", matching case' },
];

/** The case note and examples, behind a help button inside the input. */
function OptionRegexExamples() {
  return (
    <Popover position="bottom-end" shadow="md" withArrow>
      <Popover.Target>
        <ActionIcon
          variant="subtle"
          size="sm"
          aria-label="Regex examples"
          data-testid="filter-option-regex-examples-button"
        >
          <IconHelpCircle size={16} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs" data-testid="filter-option-regex-examples">
          <Table
            fz="xs"
            verticalSpacing={4}
            horizontalSpacing="xs"
            withRowBorders={false}
          >
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Regex</Table.Th>
                <Table.Th>Matches names that</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {EXAMPLES.map(({ regex, meaning }) => (
                <Table.Tr key={regex}>
                  <Table.Td style={{ whiteSpace: 'nowrap' }}>
                    <Code>{regex}</Code>
                  </Table.Td>
                  <Table.Td>{meaning}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
          <Text size="xs" c="dimmed">
            Matching ignores case. Wrap the regex in slashes to match case.
          </Text>
        </Stack>
      </Popover.Dropdown>
    </Popover>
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
      <Stack gap={4}>
        <TextInput
          rightSection={<OptionRegexExamples />}
          // Mantine passes clicks in the right section to the input by default
          rightSectionPointerEvents="all"
          placeholder={`Regex on ${target === 'sources' ? 'source' : 'connection'} names, e.g. ^prod`}
          data-testid="filter-option-regex-input"
          {...control.register('regex', {
            validate: (value, values) =>
              validateOptionRegex(value, values, { otherFilters, variables }),
          })}
        />
        {/* The field's error above already says why it can't be used */}
        {!errors.regex && (
          <OptionRegexMatches
            control={control}
            target={target}
            variables={variables}
            unavailableVariables={unavailableVariables}
          />
        )}
      </Stack>
    </CustomInputWrapper>
  );
};
