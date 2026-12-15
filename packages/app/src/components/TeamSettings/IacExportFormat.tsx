import {
  type IacImportManifest,
  isImportableConnection,
  providerEndpoint,
  PULUMI_PACKAGE_ADD,
} from '@hyperdx/common-utils/dist/iac';
import { Code, Group, SegmentedControl, Stack, Text } from '@mantine/core';
import { IconBrandTerraform } from '@tabler/icons-react';

import { CopySnippet } from '@/components/ClickStackOnboarding/CopySnippet';
import { BASE_PATH } from '@/config';

export const IMPORT_FILES = {
  Terraform: 'hyperdx-import.tf',
  Pulumi: 'clickstack-import.json',
};
export type ExportFormat = keyof typeof IMPORT_FILES;

function connectionDescription(
  format: ExportFormat,
  available: number,
  total: number,
) {
  if (format === 'Terraform') {
    return 'Connections not marked as self-managed are exported as references only.';
  }
  if (!available) {
    return 'This deployment hasn’t marked any connections for export. Exported sources still reference them by ID.';
  }
  if (available < total) {
    return `You can export ${available} of ${total} connections. Exported sources still reference the others by ID. Passwords are not included.`;
  }
  return 'Connection passwords are not included in the export.';
}

export function connectionOptions(
  format: ExportFormat,
  connections: IacImportManifest['connections'] = [],
) {
  if (!connections.length) return;
  const total = connections.length;
  const available =
    format === 'Pulumi'
      ? connections.filter(isImportableConnection).length
      : total;
  return {
    available,
    description: (
      <span id="iac-connections">
        {connectionDescription(format, available, total)}
      </span>
    ),
  };
}

export function IacFormatPicker({
  format,
  onChange,
  disabled,
}: {
  format: ExportFormat;
  onChange: (format: ExportFormat) => void;
  disabled: boolean;
}) {
  return (
    <SegmentedControl<ExportFormat>
      style={{ alignSelf: 'flex-start' }}
      aria-label="Import format"
      value={format}
      onChange={onChange}
      disabled={disabled}
      data={[
        {
          value: 'Terraform',
          label: (
            <Group gap="xs" justify="center" wrap="nowrap">
              <IconBrandTerraform size={16} aria-hidden />
              Terraform
            </Group>
          ),
        },
        {
          value: 'Pulumi',
          label: (
            <Group gap="xs" justify="center" wrap="nowrap">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden
              >
                {[0, 120, 240].map(angle => (
                  <g key={angle} transform={`rotate(${angle} 12 12)`}>
                    <ellipse cx="12" cy="1.9" rx="3.2" ry="1.85" />
                    <ellipse cx="6" cy="5.4" rx="3.2" ry="1.85" />
                    <ellipse cx="18" cy="5.4" rx="3.2" ry="1.85" />
                    <ellipse cx="12" cy="8.9" rx="3.2" ry="1.85" />
                  </g>
                ))}
              </svg>
              Pulumi
            </Group>
          ),
        },
      ]}
    />
  );
}

export function IacImportInstructions({
  format,
  tileAlerts,
}: {
  format: ExportFormat;
  tileAlerts: boolean;
}) {
  if (format === 'Terraform') {
    return (
      <CopySnippet
        label="Save the file in your Terraform project and set CLICKSTACK_API_KEY to your personal API access key. Then run:"
        snippet={
          'terraform init\nterraform plan -generate-config-out=generated.tf'
        }
      />
    );
  }

  // Pulumi is only selected by a user interaction, after hydration.
  const endpoint = providerEndpoint(window.location.origin, BASE_PATH);
  return (
    <Stack gap="xs">
      <Text size="sm">
        Save the file in your Pulumi project. Set{' '}
        <Code>CLICKSTACK_ENDPOINT</Code> to <Code>{endpoint}</Code> and{' '}
        <Code>CLICKSTACK_API_KEY</Code> to your personal API access key, then
        run with Pulumi 3.251 or later:
      </Text>
      <CopySnippet
        snippet={`${PULUMI_PACKAGE_ADD}\npulumi import --file ${IMPORT_FILES.Pulumi}`}
      />
      <Text size="xs" c="var(--color-text-muted)">
        Import adds resources to the selected stack. Review the generated code
        and add it to your project before running Pulumi again.
        {tileAlerts &&
          ' Replace literal dashboard and tile IDs in alerts with references to the dashboard and its tile IDs before applying changes.'}
      </Text>
    </Stack>
  );
}
