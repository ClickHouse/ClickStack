import { useEffect, useRef } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { Flex, Stack, Switch } from '@mantine/core';
import { notifications } from '@mantine/notifications';

import { useBrandDisplayName } from '@/brand';
import { SourceSelectControlled } from '@/components/SourceSelect';
import { SQLInlineEditorControlled } from '@/components/SQLEditor/SQLInlineEditor';
import { useMetadataWithSettings } from '@/hooks/useMetadata';
import { isValidSessionsTable } from '@/source';

import { DEFAULT_DATABASE } from './constants';
import { FormRow } from './FormRow';
import { TableModelProps } from './types';

const SEEK_COMPATIBILITY_MODE_HELP_TEXT =
  "Turn this on if replays lose their styling after skipping forward. Skipped events are then applied directly to the page instead of through rrweb's virtual DOM, so long jumps may be slower.";

export function SessionTableModelForm({ control }: TableModelProps) {
  const brandName = useBrandDisplayName();
  const databaseName = useWatch({
    control,
    name: 'from.databaseName',
    defaultValue: DEFAULT_DATABASE,
  });
  const connectionId = useWatch({ control, name: 'connection' });
  const tableName = useWatch({ control, name: 'from.tableName' });
  const prevTableNameRef = useRef(tableName);
  const metadata = useMetadataWithSettings();

  useEffect(() => {
    (async () => {
      try {
        if (tableName && tableName !== prevTableNameRef.current) {
          prevTableNameRef.current = tableName;
          const isValid = await isValidSessionsTable({
            databaseName,
            tableName,
            connectionId,
            metadata,
          });

          if (!isValid) {
            notifications.show({
              color: 'red',
              message: `${tableName} is not a valid Sessions schema.`,
            });
          }
        }
      } catch (e) {
        console.error(e);
        notifications.show({
          color: 'red',
          message: e.message,
        });
      }
    })();
  }, [tableName, databaseName, connectionId, metadata]);

  return (
    <>
      <Stack gap="sm">
        <FormRow
          label={'Correlated Trace Source'}
          helpText={`${brandName} Source for traces associated with sessions. Required`}
        >
          <SourceSelectControlled control={control} name="traceSourceId" />
        </FormRow>
        <FormRow
          label={'Timestamp Column'}
          helpText="DateTime column or expression that is part of your table's primary key."
        >
          <SQLInlineEditorControlled
            tableConnection={{
              databaseName,
              tableName,
              connectionId,
            }}
            control={control}
            name="timestampValueExpression"
            disableKeywordAutocomplete
          />
        </FormRow>
        <FormRow label={'Resource Attributes Expression'}>
          <SQLInlineEditorControlled
            tableConnection={{
              databaseName,
              tableName,
              connectionId,
            }}
            control={control}
            name="resourceAttributesExpression"
            placeholder="ResourceAttributes"
          />
        </FormRow>
        <FormRow
          label="Compatibility mode for seeking"
          helpText={SEEK_COMPATIBILITY_MODE_HELP_TEXT}
        >
          <Flex h={36} align="center">
            <Controller
              control={control}
              name="disableReplayVirtualDom"
              render={({ field: { value, onChange } }) => (
                <Switch
                  size="sm"
                  checked={value ?? false}
                  onChange={event => onChange(event.currentTarget.checked)}
                  aria-label="Compatibility mode for seeking"
                />
              )}
            />
          </Flex>
        </FormRow>
      </Stack>
    </>
  );
}
