import { FormEventHandler, ReactNode } from 'react';
import { Control, useFormState } from 'react-hook-form';
import { TableConnection } from '@hyperdx/common-utils/dist/core/metadata';
import { TSource } from '@hyperdx/common-utils/dist/types';
import { Box, Button, Flex, Group, Select, Tooltip } from '@mantine/core';

import { AlertStatusIcon } from '@/components/AlertStatusIcon';
import SearchWhereInput from '@/components/SearchInput/SearchWhereInput';
import { TimePicker } from '@/components/TimePicker';
import { LIVE_TAIL_DURATION_MS } from '@/components/TimePicker/utils';
import { IS_LOCAL_MODE } from '@/config';
import { QUERY_LOCAL_STORAGE } from '@/utils';

import { SearchConfigFromSchema } from './searchConfigSchema';
import { SearchSubmitButton } from './SearchFormButtons';
import { SearchSourceSelect } from './SearchSourceSelect';

import searchPageStyles from '@styles/SearchPage.module.scss';

const LIVE_TAIL_REFRESH_FREQUENCY_OPTIONS = [
  { value: '1000', label: '1s' },
  { value: '2000', label: '2s' },
  { value: '4000', label: '4s' },
  { value: '10000', label: '10s' },
  { value: '30000', label: '30s' },
];

type SearchFormProps = {
  control: Control<SearchConfigFromSchema>;
  isDirty: boolean;
  /** Run the search with the form's values. */
  onSubmit: () => void;
  isCompact: boolean;

  savedSearchId: string | null;
  /** The source picked in the form. */
  sourceId: string | undefined;
  source: TSource | undefined;
  tableConnection: TableConnection | undefined;
  onSourceCreated: (source: TSource) => void;

  /** The loaded saved search's alerts, for the Alerts button's status dot. */
  alerts: React.ComponentProps<typeof AlertStatusIcon>['alerts'];
  onSaveSearch: () => void;
  onUpdateSearch: () => void;
  onOpenAlerts: () => void;

  searchedTimeRange: [Date, Date];
  timeInputValue: string;
  setTimeInputValue: (value: string) => void;
  onTimePickerSearch: (range: string) => void;
  onTimePickerRelativeSearch: (rangeMs: number) => void;
  /** Offer Live Tail in the time picker. */
  showLive: boolean;
  isLive: boolean;
  /** How far back live tail looks, in ms. */
  liveInterval: number;
  refreshFrequency: number;
  setRefreshFrequency: (frequency: number | null) => void;

  /** Rendered below the inputs, e.g. the active filter pills. */
  children?: ReactNode;
};

/** The search page's query form: source, where clause, and time range. */
export function SearchForm({
  control,
  isDirty,
  onSubmit,
  isCompact,
  savedSearchId,
  sourceId,
  source,
  tableConnection,
  onSourceCreated,
  alerts,
  onSaveSearch,
  onUpdateSearch,
  onOpenAlerts,
  searchedTimeRange,
  timeInputValue,
  setTimeInputValue,
  onTimePickerSearch,
  onTimePickerRelativeSearch,
  showLive,
  isLive,
  liveInterval,
  refreshFrequency,
  setRefreshFrequency,
  children,
}: SearchFormProps) {
  const { isSubmitting, isSubmitSuccessful } = useFormState({ control });
  const onFormSubmit: FormEventHandler<HTMLFormElement> = e => {
    e.preventDefault();
    onSubmit();
    return false;
  };

  return (
    <form
      data-testid="search-form"
      aria-busy={isSubmitting}
      data-submit-success={isSubmitSuccessful}
      onSubmit={onFormSubmit}
      className={searchPageStyles.searchForm}
    >
      <Flex
        gap={isCompact ? 'xs' : 'sm'}
        px="sm"
        pt={isCompact ? 4 : 'sm'}
        wrap={isCompact ? 'wrap' : 'nowrap'}
        justify="space-between"
        align="center"
      >
        <SearchSourceSelect
          control={control}
          name="source"
          savedSearchId={savedSearchId}
          sourceId={sourceId}
          source={source}
          isCompact={isCompact}
          onSourceCreated={onSourceCreated}
        />
        <Group gap="sm" wrap="nowrap" style={{ flexShrink: 0 }}>
          {!savedSearchId ? (
            <Button
              data-testid="save-search-button"
              variant="secondary"
              size="xs"
              onClick={onSaveSearch}
            >
              Save
            </Button>
          ) : (
            <Button
              data-testid="update-search-button"
              variant="secondary"
              size="xs"
              onClick={onUpdateSearch}
            >
              Update
            </Button>
          )}
          {!IS_LOCAL_MODE && (
            <Button
              data-testid="alerts-button"
              variant="secondary"
              size="xs"
              onClick={onOpenAlerts}
            >
              <Group gap={4}>
                Alerts
                <AlertStatusIcon alerts={alerts} />
              </Group>
            </Button>
          )}
        </Group>
      </Flex>
      <Flex
        className={searchPageStyles.whereRow}
        gap={isCompact ? 'xs' : 'sm'}
        mt={isCompact ? 4 : 'sm'}
        px="sm"
      >
        <Box className={searchPageStyles.whereField}>
          <SearchWhereInput
            tableConnection={tableConnection}
            control={control}
            name="where"
            onSubmit={onSubmit}
            sqlQueryHistoryType={QUERY_LOCAL_STORAGE.SEARCH_SQL}
            luceneQueryHistoryType={QUERY_LOCAL_STORAGE.SEARCH_LUCENE}
            enableHotkey
            data-testid="search-input"
            minWidth="100%"
            dateRange={searchedTimeRange}
            sourceId={sourceId}
            size="xs"
          />
        </Box>
        <Flex
          className={searchPageStyles.timeControls}
          gap="sm"
          wrap="wrap"
          align="flex-start"
        >
          <Box className={searchPageStyles.timePicker}>
            <TimePicker
              data-testid="time-picker"
              width="100%"
              inputValue={timeInputValue}
              setInputValue={setTimeInputValue}
              onSearch={onTimePickerSearch}
              onRelativeSearch={onTimePickerRelativeSearch}
              showLive={showLive}
              isLiveMode={isLive}
              // Default to relative time mode if the user has made changes to interval and reloaded.
              defaultRelativeTimeMode={
                isLive && liveInterval !== LIVE_TAIL_DURATION_MS
              }
              size="xs"
            />
          </Box>
          {isLive && (
            <Tooltip label="Live tail refresh interval">
              <Box style={{ width: 80, minWidth: 80, flexShrink: 0 }}>
                <Select
                  size="xs"
                  w="100%"
                  data={LIVE_TAIL_REFRESH_FREQUENCY_OPTIONS}
                  value={String(refreshFrequency)}
                  onChange={value =>
                    setRefreshFrequency(value ? parseInt(value, 10) : null)
                  }
                  allowDeselect={false}
                  comboboxProps={{
                    withinPortal: true,
                    zIndex: 1000,
                  }}
                />
              </Box>
            </Tooltip>
          )}
          <SearchSubmitButton isFormStateDirty={isDirty} />
        </Flex>
      </Flex>
      {children}
    </form>
  );
}
