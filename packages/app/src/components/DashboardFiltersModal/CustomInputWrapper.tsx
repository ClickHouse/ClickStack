import { FieldError, Merge } from 'react-hook-form';
import { Label } from '@clickhouse/click-ui';
import { Input, Tooltip } from '@mantine/core';
import { IconInfoCircle } from '@tabler/icons-react';

interface CustomInputWrapperProps {
  children: React.ReactNode;
  label: string;
  tooltipText?: string;
  error?: FieldError | Merge<FieldError, (FieldError | undefined)[]>;
}

export const CustomInputWrapper = ({
  children,
  label,
  tooltipText,
  error,
}: CustomInputWrapperProps) => {
  const errorMessage =
    error &&
    (error.message ||
      (error?.type === 'required' ? 'This field is required' : 'Error'));

  return (
    <div>
      <Label>{label}</Label>
      {tooltipText && (
        <Tooltip label={tooltipText} multiline maw={400}>
          <IconInfoCircle size={14} className="ms-2" />
        </Tooltip>
      )}
      {errorMessage && (
        <Input.Error color="red" size="sm">
          {errorMessage}
        </Input.Error>
      )}
      <div className="mt-1">{children}</div>
    </div>
  );
};
