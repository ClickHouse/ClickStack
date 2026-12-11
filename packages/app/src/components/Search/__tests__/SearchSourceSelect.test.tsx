import React from 'react';
import { useForm } from 'react-hook-form';
import { SourceKind, type TSource } from '@hyperdx/common-utils/dist/types';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fromPartial } from '@total-typescript/shoehorn';

import { SearchSourceSelect } from '@/components/Search/SearchSourceSelect';

const newSource = fromPartial<TSource>({ id: 'new-source' });

jest.mock('@/components/SourceSelect', () => ({
  SourceSelectControlled: ({
    onCreate,
    onEdit,
    onManageSources,
    onSchemaPreview,
    isSchemaPreviewEnabled,
  }: {
    onCreate: () => void;
    onEdit: () => void;
    onManageSources?: () => void;
    onSchemaPreview: () => void;
    isSchemaPreviewEnabled: boolean;
  }) => (
    <div>
      <button onClick={onCreate}>Create source</button>
      <button onClick={onEdit}>Edit source</button>
      {onManageSources != null && <span>Manage sources</span>}
      {isSchemaPreviewEnabled && (
        <button onClick={onSchemaPreview}>Schema</button>
      )}
    </div>
  ),
}));
jest.mock('@/components/SourceSchemaPreview', () => ({
  __esModule: true,
  default: ({ open }: { open: boolean }) =>
    open ? <div data-testid="schema-preview" /> : null,
  isSourceSchemaPreviewEnabled: (source: unknown) => source != null,
}));
jest.mock('@/components/Sources/SourceForm', () => ({
  TableSourceForm: ({
    isNew,
    sourceId,
    onCreate,
  }: {
    isNew?: boolean;
    sourceId?: string;
    onCreate?: (source: unknown) => void;
  }) =>
    isNew ? (
      <button onClick={() => onCreate?.(newSource)}>Submit new source</button>
    ) : (
      <div data-testid="edit-source-form">{sourceId}</div>
    ),
}));
jest.mock('@/config', () => ({
  ...jest.requireActual('@/config'),
  IS_LOCAL_MODE: true,
}));

function Harness({
  onSourceCreated,
  source,
}: {
  onSourceCreated: (source: TSource) => void;
  source?: TSource;
}) {
  const { control } = useForm({ defaultValues: { source: 'log-source' } });
  return (
    <SearchSourceSelect
      control={control}
      name="source"
      savedSearchId={null}
      sourceId="log-source"
      source={source}
      isCompact={false}
      onSourceCreated={onSourceCreated}
    />
  );
}

const logSource = fromPartial<TSource>({
  id: 'log-source',
  kind: SourceKind.Log,
});

describe('SearchSourceSelect', () => {
  it('reports a created source and closes the dialog', async () => {
    const onSourceCreated = jest.fn();
    renderWithMantine(<Harness onSourceCreated={onSourceCreated} />);

    await userEvent.click(
      screen.getByRole('button', { name: 'Create source' }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Submit new source' }),
    );

    expect(onSourceCreated).toHaveBeenCalledWith(newSource);
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Submit new source' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('edits the picked source in a dialog in local mode', async () => {
    renderWithMantine(<Harness onSourceCreated={jest.fn()} />);

    expect(screen.queryByText('Manage sources')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit source' }));

    expect(await screen.findByTestId('edit-source-form')).toHaveTextContent(
      'log-source',
    );
  });

  it('opens the schema preview for a source that supports it', async () => {
    renderWithMantine(
      <Harness onSourceCreated={jest.fn()} source={logSource} />,
    );

    expect(screen.queryByTestId('schema-preview')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Schema' }));

    expect(screen.getByTestId('schema-preview')).toBeInTheDocument();
  });

  it('offers no schema preview without a source', () => {
    renderWithMantine(<Harness onSourceCreated={jest.fn()} />);

    expect(
      screen.queryByRole('button', { name: 'Schema' }),
    ).not.toBeInTheDocument();
  });
});
