import { useMemo, useState } from 'react';
import {
  buildImportFile,
  buildPulumiImportFile,
  collectImportableResources,
  IAC_MANIFEST_LIMIT,
  type IacImportManifest,
  type IacResourceType,
  providerEndpoint,
} from '@hyperdx/common-utils/dist/iac';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Group,
  Stack,
  Text,
} from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';

import api from '@/api';
import { useIacImportManifest } from '@/components/Iac/useIacImportManifest';
import { BASE_PATH } from '@/config';
import { downloadTextFile } from '@/utils/downloadFile';

import {
  type ExportFormat,
  IacFormatPicker,
  IacImportInstructions,
  IMPORT_FILES,
} from './IacExportFormat';

// Keyed by IacResourceType rather than a plain array, so adding a seventh
// provider resource type fails to compile here instead of shipping a type that
// is silently unexportable from Team Settings.
export const RESOURCE_TYPE_OPTIONS: Record<
  IacResourceType,
  {
    label: string;
    // The listing keys only — `truncatedTypes` is metadata, not a resource array.
    key: Exclude<keyof IacImportManifest, 'truncatedTypes'>;
  }
> = {
  dashboard: { label: 'Dashboards', key: 'dashboards' },
  alert: { label: 'Alerts', key: 'alerts' },
  saved_search: { label: 'Saved searches', key: 'savedSearches' },
  source: { label: 'Sources', key: 'sources' },
  connection: { label: 'Connections', key: 'connections' },
  webhook: { label: 'Webhooks', key: 'webhooks' },
};

// Tests check this order for missing or duplicate types.
export const RESOURCE_TYPE_ORDER = [
  'dashboard',
  'alert',
  'saved_search',
  'source',
  'connection',
  'webhook',
] as const satisfies readonly IacResourceType[];

const truncatedLabels = (
  truncatedTypes: string[],
  selected: IacResourceType[],
) =>
  RESOURCE_TYPE_ORDER.filter(
    type =>
      selected.includes(type) &&
      truncatedTypes.includes(RESOURCE_TYPE_OPTIONS[type].key),
  ).map(type => RESOURCE_TYPE_OPTIONS[type].label.toLowerCase());

type SkipCounts = {
  skippedAlerts: number;
  skippedDashboards: number;
  skippedSources: number;
};

// One table, two renderings: the banner says "will be skipped", the header of
// the generated file does not. The reasons lived in both places and had to be
// hand-edited in both when tile alerts became eligible, which is how copy that
// is meant to agree stops agreeing.
const SKIP_RULES: readonly {
  key: string;
  noun: string;
  count: (counts: SkipCounts) => number;
  reason: string;
}[] = [
  {
    key: 'alerts',
    noun: 'alert',
    count: c => c.skippedAlerts,
    reason:
      'only saved-search alerts and alerts on uniquely named tiles in importable dashboards can be exported',
  },
  {
    key: 'dashboards',
    noun: 'dashboard',
    count: c => c.skippedDashboards,
    reason:
      'a tile on them cannot be represented by the provider, and importing one would delete that tile on the next apply',
  },
  {
    key: 'sources',
    noun: 'PromQL source',
    count: c => c.skippedSources,
    reason: 'only ClickHouse-backed sources are exported',
  },
];

function skippedRules(
  counts: SkipCounts,
  { willBeSkipped = false }: { willBeSkipped?: boolean } = {},
): { key: string; text: string }[] {
  return SKIP_RULES.map(rule => ({ rule, count: rule.count(counts) }))
    .filter(({ count }) => count > 0)
    .map(({ rule, count }) => ({
      key: rule.key,
      text: `${count} ${rule.noun}${count === 1 ? '' : 's'}${
        willBeSkipped ? ' will be skipped' : ''
      } — ${rule.reason}.`,
    }));
}

export default function IacMigrationSection({
  active = true,
}: {
  /** False while the containing tab is not the visible one — see the hook. */
  active?: boolean;
}) {
  const {
    data: manifest,
    isLoading,
    isError,
    isRefetching,
    refetch,
  } = useIacImportManifest({ enabled: active });
  const teamId = api.useMe().data?.team.id;
  const [format, setFormat] = useState<ExportFormat>('Terraform');
  const pulumi = format === 'Pulumi';
  const [selected, setSelected] = useState<IacResourceType[]>([
    'dashboard',
    'alert',
    'saved_search',
  ]);

  const selection = useMemo(
    () => manifest && collectImportableResources(manifest, selected),
    [manifest, selected],
  );
  const count = selection
    ? selection.resources.length +
      (pulumi ? 0 : selection.connectionLocals.length)
    : 0;
  const truncatedSelected = truncatedLabels(
    manifest?.truncatedTypes ?? [],
    selected,
  );
  const skipNotices = selection
    ? skippedRules(selection, { willBeSkipped: true })
    : [];
  const [downloadError, setDownloadError] = useState(false);

  const onDownload = async () => {
    setDownloadError(false);
    try {
      // One stale ID can fail the whole import. A failed refetch still has
      // cached data, so check isSuccess before using it.
      const result = await refetch();
      if (!result.isSuccess || !result.data || !teamId) return;
      const freshSelection = collectImportableResources(result.data, selected);
      const { resources, connectionLocals } = freshSelection;
      if (!resources.length && (pulumi || !connectionLocals.length)) return;
      if (pulumi) {
        downloadTextFile(
          buildPulumiImportFile({ teamId, resources }),
          IMPORT_FILES.Pulumi,
          'application/json',
        );
        return;
      }

      downloadTextFile(
        buildImportFile({
          endpoint: providerEndpoint(window.location.origin, BASE_PATH),
          teamId,
          resources,
          connectionLocals,
          truncatedTypes: truncatedLabels(result.data.truncatedTypes, selected),
          skipNotices: skippedRules(freshSelection).map(n => n.text),
        }),
        IMPORT_FILES.Terraform,
      );
    } catch (e) {
      console.error(`Failed to build the ${format} import file`, e);
      setDownloadError(true);
    }
  };

  return (
    <Stack id="iac_migration" data-testid="iac-migration-section">
      <IacFormatPicker
        format={format}
        onChange={setFormat}
        disabled={isRefetching}
      />
      <Card>
        <Group justify="space-between" mb="sm">
          <Text fw={600}>Resources</Text>
          <Text size="xs" c="var(--color-text-muted)" aria-live="polite">
            {isLoading ? 'Loading…' : !isError && `${count} selected`}
          </Text>
        </Group>
        <Stack gap="xs" mb="md">
          {RESOURCE_TYPE_ORDER.map(type => {
            const opt = RESOURCE_TYPE_OPTIONS[type];
            const total = manifest?.[opt.key].length ?? 0;
            const available =
              pulumi && type === 'connection'
                ? (manifest?.connections.filter(
                    c => c.platformProvisioned === false,
                  ).length ?? 0)
                : total;
            return (
              <Checkbox
                key={type}
                label={`${opt.label} (${total})`}
                description={
                  type === 'connection'
                    ? pulumi
                      ? `Only self-managed connections can be imported (${available} of ${total}). Passwords are not included.`
                      : 'Connections not marked as self-managed are exported as references only.'
                    : undefined
                }
                disabled={!available || isRefetching}
                checked={available > 0 && selected.includes(type)}
                onChange={e => {
                  const checked = e.currentTarget.checked;
                  setSelected(s =>
                    checked ? [...s, type] : s.filter(t => t !== type),
                  );
                }}
              />
            );
          })}
        </Stack>
        {isError && (
          <Alert variant="danger" title="Couldn't load resources" mb="sm">
            The list of exportable resources failed to load, so the counts above
            are not accurate. Reload the page to try again.
          </Alert>
        )}
        {truncatedSelected.length > 0 && (
          <Alert variant="warning" title="Not everything is listed" mb="sm">
            This team has more than {IAC_MANIFEST_LIMIT.toLocaleString()} of
            each of: {truncatedSelected.join(', ')}. Only the first{' '}
            {IAC_MANIFEST_LIMIT.toLocaleString()} of each are in this file.
          </Alert>
        )}
        {downloadError && (
          <Alert variant="danger" title="Couldn't build the file" mb="sm">
            Something went wrong generating the import file. Nothing was
            downloaded. Reload the page and try again.
          </Alert>
        )}
        {skipNotices.map(({ key, text }) => (
          <Text
            key={key}
            size="xs"
            style={{ color: 'var(--color-text-muted)' }}
            mb="sm"
          >
            {text}
          </Text>
        ))}
        <Button
          variant="primary"
          leftSection={<IconDownload size={16} />}
          onClick={onDownload}
          loading={isRefetching}
          disabled={isLoading || isError || !teamId || count === 0}
          data-testid="iac-download-button"
        >
          {count
            ? `Download ${IMPORT_FILES[format]}`
            : 'Select resources to download'}
        </Button>
      </Card>
      <IacImportInstructions
        format={format}
        tileAlerts={selection?.resources.some(r => r.tileAlert) ?? false}
      />
    </Stack>
  );
}
