import { useMemo, useRef, useState } from 'react';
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
  connectionOptions,
  type ExportFormat,
  IacFormatPicker,
  IacImportInstructions,
  IMPORT_FILES,
  PulumiExportLimitations,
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

// Display order. `satisfies` rejects an entry that is not a resource type, but
// nothing in the type system catches the two failures that matter here — a type
// missing from the list, or one listed twice (which would render duplicate
// checkboxes and emit the same import address twice, and Terraform rejects a
// duplicate address for the whole plan). Both are covered by a test that
// compares this against RESOURCE_TYPE_OPTIONS' keys, which is why both are
// exported.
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

function skippedRules(counts: SkipCounts, target: 'banner' | 'file') {
  return SKIP_RULES.map(rule => ({ rule, count: rule.count(counts) }))
    .filter(({ count }) => count > 0)
    .map(({ rule, count }) => ({
      key: rule.key,
      text: `${count} ${rule.noun}${count === 1 ? '' : 's'}${
        target === 'banner' ? ' will be skipped' : ''
      } — ${rule.reason}.`,
    }));
}

/**
 * Renders the "Export resources" section on the Team Settings page.
 * Downloads a Terraform or Pulumi import file for the selected
 * resource types, built entirely client-side from the lean id+name manifest
 * served by `GET /iac/import-manifest`.
 */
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
  // Prefixes every import id — see buildImportBlock. Same team the manifest is
  // scoped to; both come from the session.
  const teamId = api.useMe().data?.team.id;
  const [format, setFormat] = useState<ExportFormat>('Terraform');
  const pulumi = format === 'Pulumi';
  const [requested, setRequested] = useState<IacResourceType[]>([
    'dashboard',
    'alert',
    'saved_search',
  ]);

  // Keep choices across formats, but don't let a refresh add unchecked types.
  const connections = connectionOptions(format, manifest?.connections);
  const { available, selected } = useMemo(() => {
    const available = RESOURCE_TYPE_ORDER.filter(type =>
      type === 'connection'
        ? connections?.available
        : manifest?.[RESOURCE_TYPE_OPTIONS[type].key].length,
    );
    return {
      available,
      selected: requested.filter(type => available.includes(type)),
    };
  }, [manifest, connections?.available, requested]);
  const selection = useMemo(
    () => manifest && collectImportableResources(manifest, selected),
    [manifest, selected],
  );
  const count = selection
    ? selection.resources.length +
      (pulumi ? 0 : selection.connectionLocals.length)
    : 0;
  // Banner copy, from the cached manifest. The downloaded file gets its own
  // check off the refetched payload — see onDownload.
  const truncatedSelected = truncatedLabels(
    manifest?.truncatedTypes ?? [],
    selected,
  );
  const skipNotices = selection ? skippedRules(selection, 'banner') : [];
  const [downloadError, setDownloadError] = useState<'empty' | 'failed'>();
  const downloadingRef = useRef(false);

  const onDownload = async () => {
    if (downloadingRef.current) return;
    downloadingRef.current = true;
    // The whole body is guarded: this is an async click handler, so anything
    // that throws past it becomes an unhandled rejection the user never sees —
    // they click Download and nothing happens. buildImportFile in particular
    // throws by design on a non-ObjectId id.
    setDownloadError(undefined);
    try {
      // Built from a refetch, not from the 60s-stale cache. A resource deleted
      // inside that window would be written out as a dangling id, and
      // `terraform plan -generate-config-out` then fails for every block in the
      // file, not just the stale one.
      //
      // Branches on isSuccess, not on `data`: once the query has succeeded once,
      // a failed refetch resolves with the PREVIOUS payload still in `data`, so
      // a truthiness check would write exactly the stale file this refetch
      // exists to avoid. The failure surfaces through the isError banner below.
      const result = await refetch();
      if (!result.isSuccess || !result.data || !teamId) return;
      const freshSelection = collectImportableResources(result.data, selected);
      const { resources, connectionLocals } = freshSelection;
      if (!resources.length && (pulumi || !connectionLocals.length)) {
        setDownloadError('empty');
        return;
      }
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
          // From the refetched payload, not the banner's cached one: a listing
          // that only became truncated on this refetch would otherwise save a
          // partial file carrying no indication that it is partial.
          truncatedTypes: truncatedLabels(result.data.truncatedTypes, selected),
          // Recomputed from the refetched payload, like truncatedTypes: the
          // banner above is cached-manifest state, the file must describe what
          // was actually written.
          skipNotices: skippedRules(freshSelection, 'file').map(n => n.text),
        }),
        IMPORT_FILES.Terraform,
      );
    } catch (e) {
      console.error(`Failed to build the ${format} export file`, e);
      setDownloadError('failed');
    } finally {
      downloadingRef.current = false;
    }
  };

  return (
    <Stack id="iac_migration" data-testid="iac-migration-section">
      <IacFormatPicker
        format={format}
        onChange={value => {
          setDownloadError(undefined);
          setFormat(value);
        }}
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
            const connection = type === 'connection' ? connections : undefined;
            return (
              <Checkbox
                key={type}
                label={`${opt.label} (${total})`}
                aria-describedby={connection && 'iac-connections'}
                description={connection?.description}
                disabled={!available.includes(type) || isRefetching}
                checked={selected.includes(type)}
                onChange={e => {
                  setDownloadError(undefined);
                  const checked = e.currentTarget.checked;
                  setRequested(s =>
                    checked ? [...s, type] : s.filter(t => t !== type),
                  );
                }}
              />
            );
          })}
        </Stack>
        {/* Without this, a failed fetch is indistinguishable from a team that
            genuinely has nothing to export — every count reads "(0)". */}
        {isError && (
          <Alert variant="danger" title="Couldn't load resources" mb="sm">
            The list of exportable resources failed to load, so the counts above
            are not accurate. Reload the page to try again.
          </Alert>
        )}
        {/* The endpoint caps each listing, so a very large team gets a partial
            file. Only warn about types the user actually ticked — a capped
            listing they did not select does not affect their download. The
            copy deliberately does not offer a way to get the rest: the
            manifest has no paging, so a second export returns the same page.
            */}
        {truncatedSelected.length > 0 && (
          <Alert variant="warning" title="Not everything is listed" mb="sm">
            This team has more than {IAC_MANIFEST_LIMIT.toLocaleString()} of
            each of: {truncatedSelected.join(', ')}. Only the first{' '}
            {IAC_MANIFEST_LIMIT.toLocaleString()} of each are in this file.
          </Alert>
        )}
        {downloadError === 'empty' && (
          <Alert variant="info" title="No resources left to export" mb="sm">
            The selected resources are no longer available. Nothing was
            downloaded.
          </Alert>
        )}
        {downloadError === 'failed' && (
          <Alert variant="danger" title="Couldn't build the file" mb="sm">
            Something went wrong generating the export file. Nothing was
            downloaded. Reload the page and try again.
          </Alert>
        )}
        {/* Surfaced rather than silently dropped: a user who expects 12
            dashboards and gets 10 needs to know why. */}
        {skipNotices.map(({ key, text }) => (
          <Text key={key} size="xs" c="var(--color-text-muted)" mb="sm">
            {text}
          </Text>
        ))}
        {pulumi && <PulumiExportLimitations />}
        <Button
          variant="primary"
          leftSection={<IconDownload size={16} />}
          onClick={onDownload}
          loading={isRefetching}
          disabled={isLoading || isError || !teamId || count === 0}
          data-testid="iac-download-button"
        >
          Download {IMPORT_FILES[format]}
        </Button>
      </Card>
      <IacImportInstructions format={format} />
    </Stack>
  );
}
