import { useState } from 'react';
import { sample, times } from 'lodash';
import {
  isAllSelection,
  VariableSelection,
} from '@hyperdx/common-utils/dist/variableSelection';
import { Box } from '@mantine/core';
import { Meta, StoryObj } from '@storybook/nextjs';

import { VirtualMultiSelect } from './VirtualMultiSelect';

const regions = [
  'eu-central',
  'eu-central-eu-central',
  'eu-north',
  'eu-west',
  'eu-west',
];
const data = times(10_000, i => `${sample(regions)}-${i}`);

const meta: Meta<typeof VirtualMultiSelect> = {
  title: 'Components/VirtualMultiSelect',

  component: VirtualMultiSelect,

  parameters: {
    layout: 'centered',
  },

  args: {
    placeholder: 'regions',
    disabled: false,
  },

  argTypes: {
    data: { table: { disable: true } },
    values: { table: { disable: true } },
    isAllOptionSelected: { table: { disable: true } },
    onChange: { table: { disable: true } },
  },

  decorators: [
    (Story, ctx) => {
      const [selection, setSelection] = useState<VariableSelection>([]);
      const isAllOptionSelected = isAllSelection(selection);
      return (
        <Box maw={128}>
          <Story
            args={{
              ...ctx.args,
              data,
              values: isAllOptionSelected ? [] : selection,
              isAllOptionSelected,
              onChange: setSelection,
            }}
          />
        </Box>
      );
    },
  ],
};

export default meta;
type Story = StoryObj<typeof VirtualMultiSelect>;

export const Primary: Story = {};

/** Many selected values collapse behind a "+N more" toggle. */
export const Overflow: Story = {
  decorators: [
    (Story, ctx) => {
      const [values, setValues] = useState<string[]>(data.slice(0, 6));
      return (
        <Box maw={256}>
          <Story
            args={{
              ...ctx.args,
              data,
              values,
              onChange: next => setValues(isAllSelection(next) ? [] : next),
            }}
          />
        </Box>
      );
    },
  ],
};

export const WithAllOption: Story = { args: { enableAllOption: true } };
