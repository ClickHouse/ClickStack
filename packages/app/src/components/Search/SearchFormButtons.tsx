import { Button } from '@mantine/core';
import { IconBolt, IconPlayerPlay } from '@tabler/icons-react';

type ResumeLiveTailButtonProps = {
  handleResumeLiveTail: () => void;
};

export function ResumeLiveTailButton({
  handleResumeLiveTail,
}: ResumeLiveTailButtonProps) {
  return (
    <Button
      size="compact-xs"
      variant="secondary"
      onClick={handleResumeLiveTail}
      leftSection={<IconBolt size={14} />}
    >
      Resume live tail
    </Button>
  );
}

type SearchSubmitButtonProps = {
  isFormStateDirty: boolean;
};

export function SearchSubmitButton({
  isFormStateDirty,
}: SearchSubmitButtonProps) {
  return (
    <Button
      data-testid="search-submit-button"
      variant={isFormStateDirty ? 'primary' : 'secondary'}
      type="submit"
      leftSection={<IconPlayerPlay size={16} />}
      style={{ flexShrink: 0 }}
      size="xs"
    >
      Run
    </Button>
  );
}
