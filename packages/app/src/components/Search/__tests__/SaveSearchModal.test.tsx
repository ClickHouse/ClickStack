import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SaveSearchModal } from '@/components/Search/SaveSearchModal';
import type { SearchConfig } from '@/types';

const mockCreateSavedSearch = jest.fn();
const mockUpdateSavedSearch = jest.fn();
let mockSavedSearch: Record<string, unknown> | undefined;

jest.mock('@/savedSearch', () => ({
  useCreateSavedSearch: () => ({
    mutateAsync: (...args: unknown[]) => mockCreateSavedSearch(...args),
    isPending: false,
  }),
  useSavedSearch: () => ({ data: mockSavedSearch }),
  useUpdateSavedSearch: () => ({
    mutate: (...args: unknown[]) => mockUpdateSavedSearch(...args),
    isPending: false,
  }),
}));

jest.mock('@/source', () => ({
  useSource: () => ({
    data: { id: 'log-source', defaultTableSelectExpression: 'Timestamp, Body' },
  }),
}));

jest.mock('@/components/Search/useSearchedConfigToChartConfig', () => ({
  useSearchedConfigToChartConfig: () => ({
    data: {
      select: 'Timestamp, Body',
      from: { databaseName: 'db', tableName: 'logs' },
      where: 'level:error',
      orderBy: 'Timestamp DESC',
    },
  }),
}));

jest.mock('@/components/SearchInput/SearchWhereInput', () => ({
  getStoredLanguage: () => 'lucene',
}));

jest.mock('@/components/Tags', () => ({
  Tags: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const searchedConfig: SearchConfig = {
  source: 'log-source',
  where: 'level:error',
  whereLanguage: 'lucene',
  select: 'Body',
  orderBy: 'Body DESC',
  filters: [],
};

function renderModal(
  overrides: Partial<React.ComponentProps<typeof SaveSearchModal>> = {},
) {
  const onClose = jest.fn();
  const onCreate = jest.fn().mockResolvedValue(undefined);
  renderWithMantine(
    <SaveSearchModal
      searchedConfig={searchedConfig}
      opened
      onClose={onClose}
      onCreate={onCreate}
      isUpdate={false}
      savedSearchId={null}
      isLive
      liveIntervalMs={15 * 60 * 1000}
      searchedTimeRange={[new Date(0), new Date(1)]}
      windowPreset={null}
      openedAtMs={0}
      {...overrides}
    />,
  );
  return { onClose, onCreate };
}

describe('SaveSearchModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSavedSearch = undefined;
    mockCreateSavedSearch.mockResolvedValue({ id: 'new-id' });
  });

  it('keeps Save disabled until the name is not blank', async () => {
    renderModal();

    const submit = screen.getByTestId('save-search-submit-button');
    expect(submit).toBeDisabled();

    await userEvent.type(screen.getByTestId('save-search-name-input'), '   ');
    expect(submit).toBeDisabled();

    await userEvent.type(
      screen.getByTestId('save-search-name-input'),
      'Errors',
    );
    await waitFor(() => expect(submit).toBeEnabled());
  });

  it('creates a saved search from the searched config', async () => {
    const { onClose, onCreate } = renderModal();

    await userEvent.type(
      screen.getByTestId('save-search-name-input'),
      'Errors',
    );
    await userEvent.click(screen.getByTestId('save-search-submit-button'));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockCreateSavedSearch).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Errors',
        source: 'log-source',
        select: 'Body',
        orderBy: 'Body DESC',
        where: 'level:error',
        whereLanguage: 'lucene',
        filters: [],
        tags: [],
      }),
    );
    expect(onCreate).toHaveBeenCalledWith('new-id');
  });

  it('saves the source default SELECT when the searched SELECT is empty', async () => {
    renderModal({
      searchedConfig: { ...searchedConfig, select: '', orderBy: '' },
    });

    await userEvent.type(
      screen.getByTestId('save-search-name-input'),
      'Errors',
    );
    await userEvent.click(screen.getByTestId('save-search-submit-button'));

    await waitFor(() => expect(mockCreateSavedSearch).toHaveBeenCalled());
    expect(mockCreateSavedSearch).toHaveBeenCalledWith(
      expect.objectContaining({ select: 'Timestamp, Body', orderBy: '' }),
    );
  });

  it('updates the loaded saved search and keeps its name and tags', async () => {
    mockSavedSearch = { id: 'saved-1', name: 'Errors', tags: ['prod'] };
    const { onCreate } = renderModal({
      isUpdate: true,
      savedSearchId: 'saved-1',
    });

    const submit = screen.getByTestId('save-search-submit-button');
    expect(submit).toHaveTextContent('Update');
    await waitFor(() => expect(submit).toBeEnabled());
    await userEvent.click(submit);

    await waitFor(() => expect(mockUpdateSavedSearch).toHaveBeenCalled());
    expect(mockUpdateSavedSearch).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'saved-1',
        name: 'Errors',
        select: 'Body',
        orderBy: 'Body DESC',
        tags: ['prod'],
      }),
      expect.anything(),
    );
    expect(mockCreateSavedSearch).not.toHaveBeenCalled();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('lists the searched filters in the preview', () => {
    renderModal({
      searchedConfig: {
        ...searchedConfig,
        filters: [
          {
            type: 'sql_ast',
            operator: '=',
            left: 'ServiceName',
            right: "'api'",
          },
          { type: 'sql', condition: 'Duration > 100' },
        ],
      },
    });

    const modal = screen.getByTestId('save-search-modal');
    expect(modal).toHaveTextContent("ServiceName = 'api'");
    expect(modal).toHaveTextContent('Duration > 100');
  });
});
