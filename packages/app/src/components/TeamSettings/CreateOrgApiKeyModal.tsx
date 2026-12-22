import { useState } from 'react';
import {
  type OrgApiKeyExpiry,
  OrgApiKeyExpirySchema,
  type OrgApiKeySurface,
  OrgApiKeySurfaceSchema,
} from '@hyperdx/common-utils/dist/types';
import {
  Button,
  Checkbox,
  Group,
  Modal,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';

import api from '@/api';
import { RevealSnippet } from '@/components/RevealSnippet/RevealSnippet';

const EXPIRY_OPTIONS = [
  { value: '30d', label: '30 days' },
  { value: '1y', label: '1 year' },
  { value: 'never', label: 'Never' },
];

const SURFACE_LABELS: Record<OrgApiKeySurface, string> = {
  mcp: 'MCP server',
  api: 'External API',
};

// Derived from the schema so a new surface cannot be missing from the picker.
const SURFACE_OPTIONS = OrgApiKeySurfaceSchema.options.map(value => ({
  value,
  label: SURFACE_LABELS[value],
}));

const ALL_SURFACES: OrgApiKeySurface[] = [...OrgApiKeySurfaceSchema.options];

export default function CreateOrgApiKeyModal({
  opened,
  onClose,
}: {
  opened: boolean;
  onClose: () => void;
}) {
  const createKey = api.useCreateOrgApiKey();
  const [description, setDescription] = useState('');
  const [expiry, setExpiry] = useState<OrgApiKeyExpiry>('30d');
  const [restrictSurfaces, setRestrictSurfaces] = useState(false);
  const [surfaces, setSurfaces] = useState<OrgApiKeySurface[]>(ALL_SURFACES);
  const [createdKey, setCreatedKey] = useState<string | null>(null);

  // Closing mid-request would let the late response reopen on the old key.
  const close = () => {
    if (createKey.isPending) {
      return;
    }
    setDescription('');
    setExpiry('30d');
    setRestrictSurfaces(false);
    setSurfaces(ALL_SURFACES);
    setCreatedKey(null);
    onClose();
  };

  const onCreate = () => {
    createKey.mutate(
      {
        description: description.trim(),
        expiry,
        ...(restrictSurfaces ? { allowedSurfaces: surfaces } : {}),
      },
      {
        onSuccess: data => setCreatedKey(data.key),
        onError: e => {
          notifications.show({
            color: 'red',
            message: e.message,
            autoClose: 5000,
          });
        },
      },
    );
  };

  return (
    <Modal
      opened={opened}
      onClose={close}
      title="Create API key"
      centered
      // The key is shown once, so only Done may dismiss it.
      closeOnClickOutside={createdKey == null}
      closeOnEscape={createdKey == null}
      withCloseButton={createdKey == null}
    >
      {createdKey != null ? (
        <Stack>
          <Text size="sm">
            Copy this key now. You won&apos;t be able to see it again.
          </Text>
          <RevealSnippet value={createdKey} secrets={[createdKey]}>
            <RevealSnippet.Input
              aria-label="New API key"
              revealLabel="Reveal key"
              copyLabel="Copy key"
            />
          </RevealSnippet>
          <Group justify="flex-end">
            <Button variant="primary" onClick={close}>
              Done
            </Button>
          </Group>
        </Stack>
      ) : (
        <Stack>
          <TextInput
            label="Description"
            value={description}
            maxLength={100}
            onChange={e => setDescription(e.currentTarget.value)}
            data-autofocus
          />
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              Expires
            </Text>
            <SegmentedControl
              aria-label="Expires"
              data={EXPIRY_OPTIONS}
              value={expiry}
              onChange={value => setExpiry(OrgApiKeyExpirySchema.parse(value))}
            />
          </Stack>
          <Checkbox
            label="Restrict where this key can be used"
            checked={restrictSurfaces}
            onChange={e => setRestrictSurfaces(e.currentTarget.checked)}
          />
          {restrictSurfaces && (
            <Checkbox.Group
              aria-label="Allowed surfaces"
              value={surfaces}
              onChange={next => {
                const parsed = next.flatMap(value => {
                  const surface = OrgApiKeySurfaceSchema.safeParse(value);
                  return surface.success ? [surface.data] : [];
                });
                // At least one must stay selected.
                if (parsed.length > 0) {
                  setSurfaces(parsed);
                }
              }}
            >
              <Stack gap="xs" pl="lg">
                {SURFACE_OPTIONS.map(option => (
                  <Checkbox
                    key={option.value}
                    value={option.value}
                    label={option.label}
                  />
                ))}
              </Stack>
            </Checkbox.Group>
          )}
          <Group justify="flex-end">
            <Button
              variant="secondary"
              onClick={close}
              disabled={createKey.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={onCreate}
              disabled={description.trim() === ''}
              loading={createKey.isPending}
            >
              Create
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
