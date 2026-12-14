import { useForm, useWatch } from 'react-hook-form';
import { SourceKind, TSource } from '@hyperdx/common-utils/dist/types';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SessionTableModelForm } from '@/components/Sources/SourceForm/SessionTableModelForm';

jest.mock('@/brand', () => ({
  useBrandDisplayName: () => 'ClickStack',
}));

jest.mock('@/hooks/useMetadata', () => ({
  useMetadataWithSettings: () => ({}),
}));

jest.mock('@/source', () => ({
  isValidSessionsTable: jest.fn(() => Promise.resolve(true)),
}));

jest.mock('@/components/SourceSelect', () => ({
  SourceSelectControlled: () => <div />,
}));

jest.mock('@/components/SQLEditor/SQLInlineEditor', () => ({
  SQLInlineEditorControlled: () => <div />,
}));

function Harness({
  disableReplayVirtualDom,
}: {
  disableReplayVirtualDom?: boolean;
}) {
  const { control, setValue } = useForm<TSource>({
    defaultValues: {
      kind: SourceKind.Session,
      name: 'Sessions',
      connection: 'conn-1',
      from: { databaseName: 'default', tableName: 'hyperdx_sessions' },
      timestampValueExpression: 'TimestampTime',
      traceSourceId: 'trace-source-1',
      disableReplayVirtualDom,
    },
  });
  const value = useWatch({ control, name: 'disableReplayVirtualDom' });
  return (
    <>
      <SessionTableModelForm control={control} setValue={setValue} />
      <div data-testid="form-value">{String(value)}</div>
    </>
  );
}

const compatibilityModeSwitch = () =>
  screen.getByRole('switch', { name: 'Compatibility mode for seeking' });

describe('SessionTableModelForm', () => {
  it('leaves compatibility mode off for a source without the setting', () => {
    renderWithMantine(<Harness />);

    expect(compatibilityModeSwitch()).not.toBeChecked();
    expect(screen.getByTestId('form-value')).toHaveTextContent('undefined');
  });

  it('shows the setting a source has saved', () => {
    renderWithMantine(<Harness disableReplayVirtualDom />);

    expect(compatibilityModeSwitch()).toBeChecked();
  });

  it('toggles disableReplayVirtualDom', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness />);

    await user.click(compatibilityModeSwitch());
    expect(screen.getByTestId('form-value')).toHaveTextContent('true');

    await user.click(compatibilityModeSwitch());
    expect(screen.getByTestId('form-value')).toHaveTextContent('false');
  });
});
