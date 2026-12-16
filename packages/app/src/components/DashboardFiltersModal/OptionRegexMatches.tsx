import { useMemo } from 'react';
import { useWatch } from 'react-hook-form';
import {
  isOfferedByOptionRegex,
  OptionRegexUnavailableVariable,
  ResolvedOptionRegex,
  resolveOptionRegex,
} from '@hyperdx/common-utils/dist/referenceVariableRegex';
import {
  isSourceOfferedByVariable,
  parseVariableReference,
  toVariableReference,
} from '@hyperdx/common-utils/dist/referenceVariables';
import { ChartVariable } from '@hyperdx/common-utils/dist/types';
import { Text } from '@mantine/core';

import { useConnections } from '@/connection';
import { useSources } from '@/source';

import { FilterFormControl } from './filterFormState';

/** What a data source or connection variable offers. */
export type OptionRegexTarget = 'sources' | 'connections';

const MAX_LISTED_NAMES = 5;

/** The ID a data source or connection variable currently selects. */
function getSelectedId(
  variables: ChartVariable[] | undefined,
  name: string,
): string | undefined {
  const id = variables?.find(variable => variable.name === name)?.reference
    ?.fields.id;
  return id?.type === 'text' ? id.text : undefined;
}

type Preview =
  | { kind: 'pending'; variables: string[] }
  | { kind: 'loading'; variables: string[] }
  | { kind: 'unavailable'; variables: string[]; message: string }
  | { kind: 'invalid'; message: string }
  | { kind: 'ready'; matched: string[]; total: number };

/**
 * Which of `names` the regex offers given the dashboard's current
 * selections, or why that can't be told yet.
 */
function getOptionRegexPreview(
  names: string[],
  optionRegex: ResolvedOptionRegex,
): Preview {
  if (
    optionRegex.kind === 'pending' ||
    optionRegex.kind === 'loading' ||
    optionRegex.kind === 'unavailable' ||
    optionRegex.kind === 'invalid'
  ) {
    return optionRegex;
  }
  return {
    kind: 'ready',
    matched: names
      .filter(name => isOfferedByOptionRegex(name, optionRegex))
      .sort((a, b) => a.localeCompare(b)),
    total: names.length,
  };
}

function formatNames(names: string[]): string {
  const listed = names.slice(0, MAX_LISTED_NAMES).join(', ');
  const rest = names.length - MAX_LISTED_NAMES;
  return rest > 0 ? `${listed} and ${rest} more` : listed;
}

function PreviewText({
  preview,
  target,
}: {
  preview: Preview;
  target: string;
}) {
  const testId = 'filter-option-regex-preview';
  if (preview.kind === 'pending') {
    return (
      <Text size="xs" c="dimmed" data-testid={testId}>
        Select {preview.variables.map(toVariableReference).join(', ')} on the
        dashboard to preview which {target} match.
      </Text>
    );
  }
  if (preview.kind === 'loading') {
    return (
      <Text size="xs" c="dimmed" data-testid={testId}>
        Loading the options of{' '}
        {preview.variables.map(toVariableReference).join(', ')} to preview which{' '}
        {target} match.
      </Text>
    );
  }
  if (preview.kind === 'unavailable') {
    return (
      <Text size="xs" variant="danger" data-testid={testId}>
        {preview.message}
      </Text>
    );
  }
  if (preview.kind === 'invalid') {
    return (
      <Text size="xs" variant="danger" data-testid={testId}>
        Invalid regex: {preview.message}
      </Text>
    );
  }
  if (preview.total === 0) {
    return (
      <Text size="xs" c="dimmed" data-testid={testId}>
        No {target} fit the settings above, so there is nothing to match.
      </Text>
    );
  }
  if (preview.matched.length === 0) {
    return (
      <Text size="xs" variant="warning" data-testid={testId}>
        None of the {preview.total} {target} match.
      </Text>
    );
  }
  return (
    <Text size="xs" c="dimmed" data-testid={testId}>
      Matches {preview.matched.length} of {preview.total} {target}:{' '}
      {formatNames(preview.matched)}
    </Text>
  );
}

/** The names the variable's other settings offer, before the regex narrows them. */
function useOfferedNames(
  control: FilterFormControl,
  target: OptionRegexTarget,
  variables: ChartVariable[] | undefined,
): string[] | { pendingVariable: string } {
  const [allowedSourceKinds, connection] = useWatch({
    control,
    name: ['allowedSourceKinds', 'connection'],
  });
  const { data: sources } = useSources();
  const { data: connections } = useConnections();

  return useMemo(() => {
    if (target === 'connections') {
      return (connections ?? []).map(({ name }) => name);
    }
    const connectionVariable = parseVariableReference(connection);
    const connectionId =
      connectionVariable == null
        ? connection || undefined
        : getSelectedId(variables, connectionVariable);
    if (connectionVariable != null && connectionId == null) {
      return { pendingVariable: connectionVariable };
    }
    return (sources ?? [])
      .filter(source =>
        isSourceOfferedByVariable(source, {
          allowedSourceKinds: allowedSourceKinds ?? [],
          connection: connectionId,
        }),
      )
      .map(({ name }) => name);
  }, [target, sources, connections, allowedSourceKinds, connection, variables]);
}

/**
 * A live check of what the regex being typed offers, using the dashboard's
 * current variable selections.
 */
export function OptionRegexMatches({
  control,
  target,
  variables,
  unavailableVariables,
}: {
  control: FilterFormControl;
  target: OptionRegexTarget;
  /** The dashboard's other variables, with their current selections. */
  variables: ChartVariable[] | undefined;
  /** Variables on "All" whose options are loading or can't be loaded. */
  unavailableVariables?: ReadonlyMap<string, OptionRegexUnavailableVariable>;
}) {
  const regex = useWatch({ control, name: 'regex' });
  const offered = useOfferedNames(control, target, variables);
  const preview = useMemo((): Preview | undefined => {
    // Spaces can be part of the pattern, so only a blank regex is skipped
    if (!regex?.trim()) return undefined;
    const pattern = regex;
    if (!Array.isArray(offered)) {
      return { kind: 'pending', variables: [offered.pendingVariable] };
    }
    return getOptionRegexPreview(
      offered,
      resolveOptionRegex(pattern, variables ?? [], { unavailableVariables }),
    );
  }, [regex, offered, variables, unavailableVariables]);

  return preview ? <PreviewText preview={preview} target={target} /> : null;
}
