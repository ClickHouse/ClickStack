import { Button, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconBell } from '@tabler/icons-react';

import { useAlertPanel } from '@/components/AlertPanel';

/**
 * Opens the chart editor's alert panel, adding a draft alert first when the
 * chart has none. Reads "Edit alert" once the chart has a confirmed alert.
 */
export function AlertPanelButton({
  hasAlert,
  onAddAlert,
  error,
  warning,
  disabledReason,
}: {
  hasAlert: boolean;
  onAddAlert: () => void;
  /** Why the chart can't have an alert; disables the button and explains it. */
  disabledReason?: string;
  /**
   * The alert's error and warning. Their badges render in the panel, which an
   * existing alert opens closed, so the button carries them while it is.
   */
  error?: string;
  warning?: string;
}) {
  const alertPanel = useAlertPanel();
  const isConfirmed = hasAlert && !alertPanel?.isDraft;
  const issue =
    hasAlert && !alertPanel?.opened ? (error ?? warning) : undefined;
  const isDisabled = disabledReason != null;
  const tooltip = disabledReason ?? issue;

  return (
    <Tooltip
      label={tooltip}
      disabled={tooltip == null}
      withArrow
      multiline
      maw={400}
    >
      <Button
        variant="subtle"
        size="sm"
        // Not `disabled`: a disabled button gets no hover, so no tooltip
        data-disabled={isDisabled || undefined}
        aria-disabled={isDisabled || undefined}
        onClick={() => {
          if (isDisabled) return;
          if (hasAlert) {
            // Only opens: closing from here would cancel the panel's changes
            // without the user asking to.
            alertPanel?.open();
            return;
          }
          onAddAlert();
          alertPanel?.openDraft();
        }}
        aria-expanded={hasAlert ? alertPanel?.opened : undefined}
        data-testid="alert-button"
      >
        {issue != null ? (
          <IconAlertTriangle
            size={14}
            className="me-2"
            color={
              error != null
                ? 'var(--color-text-danger)'
                : 'var(--color-text-warning)'
            }
            data-testid="alert-button-issue-icon"
          />
        ) : (
          <IconBell size={14} className="me-2" />
        )}
        {isConfirmed ? 'Edit alert' : 'Add alert'}
      </Button>
    </Tooltip>
  );
}
