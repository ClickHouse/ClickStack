import { useState } from 'react';
import { Control, useWatch } from 'react-hook-form';
import { SourceKind } from '@hyperdx/common-utils/dist/types';
import { Group, Tooltip } from '@mantine/core';
import { IconHelpCircle } from '@tabler/icons-react';

import { ChartEditorFormState } from '@/components/ChartEditor/types';
import { ConnectionSelectControlled } from '@/components/ConnectionSelect';
import SourceSchemaPreview, {
  isSourceSchemaPreviewEnabled,
} from '@/components/SourceSchemaPreview';
import { SourceSelectControlled } from '@/components/SourceSelect';
import { useResolvedReference } from '@/components/sourceSelectUtils';
import { useSources } from '@/source';

/** The connection and optional source a raw SQL chart queries. */
export function ChartRawSqlSource({
  control,
  allowedSourceKinds,
  isDashboardForm,
}: {
  control: Control<ChartEditorFormState>;
  allowedSourceKinds: SourceKind[];
  isDashboardForm: boolean;
}) {
  const { data: sources } = useSources();
  // A variable reference resolves to the connection and source it selects.
  const storedConnection = useWatch({ control, name: 'connection' });
  const connection = useResolvedReference(storedConnection);
  const source = useResolvedReference(useWatch({ control, name: 'source' }));
  const sourceObject = sources?.find(s => s.id === source);
  const [isSourceSchemaPreviewOpen, setIsSourceSchemaPreviewOpen] =
    useState(false);

  return (
    <Group gap="xs" wrap="nowrap">
      <ConnectionSelectControlled
        control={control}
        name="connection"
        size="xs"
        aria-label="Connection"
        allowConnectionVariables
        data-testid="connection-selector"
      />
      <SourceSelectControlled
        control={control}
        name="source"
        size="xs"
        aria-label="Source"
        data-testid="source-selector"
        allowedSourceKinds={allowedSourceKinds}
        allowSourceVariables
        connectionId={connection}
        variableConnection={storedConnection}
        clearable
        placeholder="None"
        onSchemaPreview={() => setIsSourceSchemaPreviewOpen(true)}
        isSchemaPreviewEnabled={isSourceSchemaPreviewEnabled(sourceObject)}
      />
      {isDashboardForm && (
        <Tooltip label="Optional. Required to apply dashboard filters to this chart.">
          <IconHelpCircle size={14} className="cursor-pointer" />
        </Tooltip>
      )}
      <SourceSchemaPreview
        source={sourceObject}
        controlled
        open={isSourceSchemaPreviewOpen}
        onClose={() => setIsSourceSchemaPreviewOpen(false)}
      />
    </Group>
  );
}
