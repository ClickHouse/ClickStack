import React from 'react';
import type { SavedSearchListApiResponse } from '@hyperdx/common-utils/dist/types';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fromPartial } from '@total-typescript/shoehorn';

import { SavedSearchHeader } from '@/components/Search/SavedSearchHeader';
import type { SearchConfig } from '@/types';

const mockUpdateSavedSearch = jest.fn();
const mockDeleteSavedSearch = jest.fn();
const mockRouterPush = jest.fn();

jest.mock('next/router', () => ({
  __esModule: true,
  default: { push: (...args: unknown[]) => mockRouterPush(...args) },
}));

jest.mock('@/savedSearch', () => ({
  useUpdateSavedSearch: () => ({
    mutate: (...args: unknown[]) => mockUpdateSavedSearch(...args),
  }),
  useDeleteSavedSearch: () => ({
    mutate: (...args: unknown[]) => mockDeleteSavedSearch(...args),
  }),
}));

jest.mock('@/components/SearchInput/SearchWhereInput', () => ({
  getStoredLanguage: () => 'lucene',
}));
jest.mock('@/components/FavoriteButton', () => ({
  FavoriteButton: () => <div />,
}));
jest.mock('@/components/Iac/ResourceTerraformPopover', () => ({
  __esModule: true,
  default: () => <div />,
}));
jest.mock('@/components/Tags', () => ({
  Tags: ({
    children,
    values,
    onChange,
  }: {
    children: React.ReactNode;
    values: string[];
    onChange: (values: string[]) => void;
  }) => (
    <div>
      {children}
      <button onClick={() => onChange([...values, 'new-tag'])}>Add tag</button>
    </div>
  ),
}));
jest.mock('@/components/SearchPageActionBar', () => ({
  __esModule: true,
  default: ({
    onClickDeleteSavedSearch,
    onClickSaveAsNew,
  }: {
    onClickDeleteSavedSearch: () => void;
    onClickSaveAsNew: () => void;
  }) => (
    <div>
      <button onClick={onClickDeleteSavedSearch}>Delete</button>
      <button onClick={onClickSaveAsNew}>Save as new</button>
    </div>
  ),
}));

const savedSearch = fromPartial<SavedSearchListApiResponse>({
  id: 'saved-1',
  name: 'Errors',
  source: 'log-source',
  select: 'Timestamp, Body',
  where: 'level:error',
  whereLanguage: 'lucene',
  orderBy: 'Body DESC',
  filters: [],
  tags: ['prod'],
});

const searchedConfig: SearchConfig = {
  source: 'log-source',
  select: 'Body',
  where: 'level:warn',
  whereLanguage: 'lucene',
  orderBy: 'Timestamp DESC',
  filters: [],
};

function renderHeader(
  overrides: Partial<React.ComponentProps<typeof SavedSearchHeader>> = {},
) {
  const onSaveAsNew = jest.fn();
  renderWithMantine(
    <SavedSearchHeader
      savedSearch={savedSearch}
      searchedConfig={searchedConfig}
      onSaveAsNew={onSaveAsNew}
      {...overrides}
    />,
  );
  return { onSaveAsNew };
}

describe('SavedSearchHeader', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows the saved search name and tag count', () => {
    renderHeader();

    expect(screen.getByDisplayValue('Errors')).toBeInTheDocument();
    expect(screen.getByTestId('tags-button')).toHaveTextContent('1');
  });

  // A tag edit saves the whole search, so it writes what is in the URL.
  it('saves the searched config along with the new tags', async () => {
    renderHeader();

    await userEvent.click(screen.getByRole('button', { name: 'Add tag' }));

    expect(mockUpdateSavedSearch).toHaveBeenCalledWith(
      {
        id: 'saved-1',
        name: 'Errors',
        source: 'log-source',
        select: 'Body',
        where: 'level:warn',
        whereLanguage: 'lucene',
        orderBy: 'Timestamp DESC',
        filters: [],
        tags: ['prod', 'new-tag'],
      },
      expect.anything(),
    );
  });

  it('fills in empty values for a searched config with nothing set', async () => {
    renderHeader({ searchedConfig: { source: 'trace-source' } });

    await userEvent.click(screen.getByRole('button', { name: 'Add tag' }));

    expect(mockUpdateSavedSearch).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'trace-source',
        select: '',
        where: '',
        whereLanguage: 'lucene',
        orderBy: '',
        filters: [],
      }),
      expect.anything(),
    );
  });

  it('deletes the saved search and goes back to the list', async () => {
    mockDeleteSavedSearch.mockImplementation(
      (_id: string, options: { onSuccess: () => void }) => options.onSuccess(),
    );
    renderHeader();

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(mockDeleteSavedSearch).toHaveBeenCalledWith(
      'saved-1',
      expect.anything(),
    );
    expect(mockRouterPush).toHaveBeenCalledWith('/search/list');
  });

  it('asks the page to save a copy', async () => {
    const { onSaveAsNew } = renderHeader();

    await userEvent.click(screen.getByRole('button', { name: 'Save as new' }));

    expect(onSaveAsNew).toHaveBeenCalledTimes(1);
  });
});
