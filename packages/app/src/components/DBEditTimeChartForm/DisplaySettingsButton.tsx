import { Button } from '@mantine/core';
import { IconAdjustmentsHorizontal } from '@tabler/icons-react';

export function DisplaySettingsButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="subtle"
      size="sm"
      color="gray"
      onClick={onClick}
      data-testid="display-settings-button"
    >
      <IconAdjustmentsHorizontal size={14} className="me-2" />
      Display Settings
    </Button>
  );
}
