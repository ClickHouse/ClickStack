import React from 'react';
import { useForm } from 'react-hook-form';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { SearchConfigFromSchema } from '@/components/Search/searchConfigSchema';
import { SearchForm } from '@/components/Search/SearchForm';

jest.mock('@/components/Search/SearchSourceSelect', () => ({
  SearchSourceSelect: () => <div data-testid="source-select" />,
}));
jest.mock('@/components/SearchInput/SearchWhereInput', () => ({
  __esModule: true,
  default: () => <div data-testid="where-input" />,
}));
jest.mock('@/components/TimePicker', () => ({
  TimePicker: ({
    inputValue,
    showLive,
  }: {
    inputValue: string;
    showLive: boolean;
  }) => (
    <div data-testid="time-picker" data-show-live={String(showLive)}>
      {inputValue}
    </div>
  ),
}));
jest.mock('@/components/AlertStatusIcon', () => ({
  AlertStatusIcon: () => null,
}));

type Props = Omit<React.ComponentProps<typeof SearchForm>, 'control'>;

function Harness(props: Props) {
  const { control } = useForm<SearchConfigFromSchema>({
    defaultValues: {
      select: '',
      source: 'logs',
      where: '',
      whereLanguage: 'lucene',
      orderBy: '',
      filters: [],
    },
  });
  return <SearchForm control={control} {...props} />;
}

function renderForm(overrides: Partial<Props> = {}) {
  const callbacks = {
    onSubmit: jest.fn(),
    onSaveSearch: jest.fn(),
    onUpdateSearch: jest.fn(),
    onOpenAlerts: jest.fn(),
    setRefreshFrequency: jest.fn(),
  };
  renderWithMantine(
    <Harness
      isDirty={false}
      isCompact={false}
      savedSearchId={null}
      sourceId="logs"
      source={undefined}
      tableConnection={undefined}
      onSourceCreated={jest.fn()}
      alerts={undefined}
      searchedTimeRange={[new Date(1000), new Date(2000)]}
      timeInputValue="Live Tail"
      setTimeInputValue={jest.fn()}
      onTimePickerSearch={jest.fn()}
      onTimePickerRelativeSearch={jest.fn()}
      showLive
      isLive
      liveInterval={15 * 60 * 1000}
      refreshFrequency={10000}
      {...callbacks}
      {...overrides}
    >
      <div data-testid="filter-pills" />
    </Harness>,
  );
  return callbacks;
}

describe('SearchForm', () => {
  it('lays out the source, where clause, time picker, and its children', () => {
    renderForm();

    expect(screen.getByTestId('source-select')).toBeInTheDocument();
    expect(screen.getByTestId('where-input')).toBeInTheDocument();
    expect(screen.getByTestId('time-picker')).toHaveTextContent('Live Tail');
    expect(screen.getByTestId('filter-pills')).toBeInTheDocument();
  });

  it('runs the search on submit', () => {
    const { onSubmit } = renderForm();

    fireEvent.submit(screen.getByTestId('search-form'));

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('offers Save for an ad-hoc search', async () => {
    const { onSaveSearch } = renderForm();

    expect(
      screen.queryByTestId('update-search-button'),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('save-search-button'));

    expect(onSaveSearch).toHaveBeenCalledTimes(1);
  });

  it('offers Update on a saved search', async () => {
    const { onUpdateSearch } = renderForm({ savedSearchId: 'saved-1' });

    expect(screen.queryByTestId('save-search-button')).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('update-search-button'));

    expect(onUpdateSearch).toHaveBeenCalledTimes(1);
  });

  it('opens alerts from the Alerts button', async () => {
    const { onOpenAlerts } = renderForm();

    await userEvent.click(screen.getByTestId('alerts-button'));

    expect(onOpenAlerts).toHaveBeenCalledTimes(1);
  });

  it('shows the refresh interval only in live tail', () => {
    renderForm({ isLive: false });

    expect(screen.queryByDisplayValue('10s')).not.toBeInTheDocument();
  });

  it('shows the current refresh interval in live tail', () => {
    renderForm({ refreshFrequency: 4000 });

    expect(screen.getByDisplayValue('4s')).toBeInTheDocument();
  });

  it('marks Run as primary once the form has unsaved edits', () => {
    renderForm({ isDirty: true });

    expect(screen.getByTestId('search-submit-button')).toHaveAttribute(
      'data-variant',
      'primary',
    );
  });
});
