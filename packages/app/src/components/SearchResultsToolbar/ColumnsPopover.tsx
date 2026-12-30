import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  type DragEndEvent,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { TableConnection } from '@hyperdx/common-utils/dist/core/metadata';
import { splitAndTrimWithBracket } from '@hyperdx/common-utils/dist/core/utils';
import {
  Autocomplete,
  Box,
  Button,
  Code,
  Group,
  Stack,
  Text,
} from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';

import EmptyState from '@/components/EmptyState';
import { fieldListSummary } from '@/components/SplitValueButton/SplitValueButton';
import SQLInlineEditor from '@/components/SQLEditor/SQLInlineEditor';
import { isColumnInSelect, withMapKeyAlias } from '@/utils';

import {
  clauseApplyDisabled,
  clauseDirty,
  ClausePopover,
  clauseResetDisabled,
} from './ClausePopover';
import { SortableColumn } from './SortableColumn';

import styles from './ColumnsPopover.module.scss';

const columnId = (item: string, index: number) => `${index}:${item}`;

export function ColumnsPopover({
  value,
  defaultValue,
  dimmed,
  fieldOptions,
  knownColumns,
  onApply,
  tableConnection,
  sourceId,
  dateRange,
}: {
  /** The SELECT in effect. */
  value: string;
  /** The SELECT that "Reset to default" restores. */
  defaultValue: string;
  /** Mute the button: the search has no SELECT of its own. */
  dimmed?: boolean;
  fieldOptions: string[];
  knownColumns: Set<string>;
  /** Called with the SELECT the user applied. */
  onApply: (select: string) => void;
  tableConnection: TableConnection | undefined;
  sourceId?: string;
  dateRange?: [Date, Date];
}) {
  const [draft, setDraft] = useState(value);
  const [search, setSearch] = useState('');
  // The row being edited in place. Kept here so the popover can see it as an
  // unsaved change before a click outside reads `dirty`.
  const [edit, setEdit] = useState<{ index: number; text: string } | null>(
    null,
  );
  // Autocomplete writes the chosen option back into the input after
  // onOptionSubmit. Ignore that write so the field clears.
  const ignoreNextChangeRef = useRef(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusRowAfterRemoveRef = useRef<number | null>(null);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const keepSuggestionsClosedRef = useRef(false);

  const shown = useMemo(() => splitAndTrimWithBracket(value), [value]);
  const items = useMemo(() => splitAndTrimWithBracket(draft), [draft]);

  const options = useMemo(
    () => fieldOptions.filter(option => !isColumnInSelect(items, option)),
    [fieldOptions, items],
  );

  const sqlPlaceholder = useMemo(() => {
    const defaultCols = splitAndTrimWithBracket(defaultValue);
    const sample = (defaultCols.length > 0 ? defaultCols : fieldOptions).slice(
      0,
      3,
    );
    return sample.length > 0
      ? sample.join(', ')
      : 'Timestamp, ServiceName, Body';
  }, [defaultValue, fieldOptions]);

  const addColumn = (column: string) => {
    const trimmed = column.trim();
    if (trimmed && !isColumnInSelect(items, trimmed)) {
      setDraft(
        [...items, withMapKeyAlias(trimmed, items, knownColumns)].join(', '),
      );
    }
    setSearch('');
  };

  // Focus normally opens the suggestions, which would cover the empty state
  // with the columns that were just removed.
  const focusSearchWithoutSuggestions = () => {
    keepSuggestionsClosedRef.current = true;
    searchInputRef.current?.focus();
    keepSuggestionsClosedRef.current = false;
  };

  const removeColumn = (index: number) => {
    const next = items.filter((_, i) => i !== index);
    setDraft(next.join(', '));
    if (next.length === 0) focusSearchWithoutSuggestions();
    else focusRowAfterRemoveRef.current = Math.min(index, next.length - 1);
  };

  // Row keys include the index, so removing a row unmounts the button that had
  // focus, and focus would fall to the page. Once the list has rendered, move it
  // to the row that took the removed one's place.
  useLayoutEffect(() => {
    const row = focusRowAfterRemoveRef.current;
    if (row == null) return;
    focusRowAfterRemoveRef.current = null;
    listRef.current
      ?.querySelectorAll<HTMLElement>('[data-remove-column]')
      [row]?.focus();
  }, [draft]);

  const clearColumns = () => {
    setEdit(null);
    setDraft('');
    setSearch('');
    focusSearchWithoutSuggestions();
  };

  const finishEdit = (index: number, next: string | null) => {
    setEdit(null);
    const trimmed = next?.trim() ?? '';
    // An empty value reverts, so a column is not removed by accident.
    if (trimmed && trimmed !== items[index]) {
      setDraft(
        items.map((item, i) => (i === index ? trimmed : item)).join(', '),
      );
    }
  };

  const pendingEdit =
    edit != null &&
    edit.text.trim() !== '' &&
    edit.text.trim() !== items[edit.index];

  const columnIds = items.map(columnId);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 5 },
    }),
  );

  const reorderColumns = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = columnIds.indexOf(String(active.id));
    const to = columnIds.indexOf(String(over.id));
    if (from === -1 || to === -1) return;
    setDraft(arrayMove(items, from, to).join(', '));
  };

  return (
    <ClausePopover
      name="Columns"
      summary={fieldListSummary(shown)}
      count={shown.length}
      dimmed={dimmed}
      title={value}
      initialMode="pick"
      onOpen={() => {
        setEdit(null);
        setDraft(value);
        setSearch('');
        setSuggestionsOpen(false);
      }}
      onReset={() => {
        setEdit(null);
        setDraft(defaultValue);
        setSearch('');
      }}
      resetDisabled={clauseResetDisabled(draft, defaultValue)}
      applyDisabled={clauseApplyDisabled(draft)}
      // A column edit or search text not yet added is unsaved too. A click
      // outside reads `dirty` before the edit's blur has committed it.
      dirty={clauseDirty(draft, value) || pendingEdit || search.trim() !== ''}
      onApply={() => onApply(draft)}
      data-testid="search-columns-button"
      renderPick={() => (
        <Stack gap="xs">
          <Group gap="xs" wrap="nowrap" align="center">
            <Autocomplete
              ref={searchInputRef}
              size="xs"
              leftSection={<IconSearch size={14} />}
              placeholder="Search columns"
              value={search}
              onChange={next => {
                if (ignoreNextChangeRef.current) {
                  ignoreNextChangeRef.current = false;
                  return;
                }
                setSearch(next);
              }}
              onOptionSubmit={option => {
                ignoreNextChangeRef.current = true;
                addColumn(option);
              }}
              data={options}
              limit={50}
              dropdownOpened={suggestionsOpen}
              onDropdownOpen={() => {
                if (!keepSuggestionsClosedRef.current) setSuggestionsOpen(true);
              }}
              onDropdownClose={() => setSuggestionsOpen(false)}
              comboboxProps={{
                position: 'bottom-start',
                withinPortal: false,
                // Wider than the input so long names fit, but inside the popover.
                width: 'min(400px, calc(100vw - 48px))',
              }}
              styles={{
                // Column names differ at the end, so clipping hides the part
                // that tells them apart.
                option: {
                  whiteSpace: 'normal',
                  overflowWrap: 'anywhere',
                  lineHeight: 1.4,
                },
              }}
              style={{ flex: 1 }}
              data-testid="search-columns-add-input"
            />
            <Button
              variant="secondary"
              size="xs"
              disabled={!search.trim()}
              onClick={() => addColumn(search)}
              data-testid="search-columns-add-button"
            >
              Add
            </Button>
          </Group>
          <Text size="xs" c="dimmed">
            Pick a column, or add an expression like{' '}
            <Code>upper(Body) as message</Code>. Then click Apply.
          </Text>
          {items.length === 0 ? (
            <EmptyState description="No columns selected. Add at least one to apply." />
          ) : (
            <>
              <Group justify="space-between" gap="xs" wrap="nowrap" mt={4}>
                <Text size="xs" c="dimmed" data-testid="search-columns-count">
                  {items.length} selected
                </Text>
                <Button
                  variant="link"
                  size="compact-xs"
                  onClick={clearColumns}
                  data-testid="search-columns-clear-all"
                >
                  Clear all
                </Button>
              </Group>
              <Box ref={listRef} className={styles.list}>
                <DndContext sensors={sensors} onDragEnd={reorderColumns}>
                  <SortableContext
                    items={columnIds}
                    strategy={verticalListSortingStrategy}
                  >
                    <Stack gap={0} data-testid="search-columns-list">
                      {items.map((item, index) => (
                        <SortableColumn
                          key={columnId(item, index)}
                          id={columnId(item, index)}
                          label={item}
                          onRemove={() => removeColumn(index)}
                          editText={edit?.index === index ? edit.text : null}
                          onStartEdit={() => setEdit({ index, text: item })}
                          onChangeEdit={text => setEdit({ index, text })}
                          onFinishEdit={next => finishEdit(index, next)}
                        />
                      ))}
                    </Stack>
                  </SortableContext>
                </DndContext>
              </Box>
            </>
          )}
        </Stack>
      )}
      renderSql={apply => (
        <div data-testid="search-select-input">
          <SQLInlineEditor
            tableConnection={tableConnection}
            value={draft}
            onChange={setDraft}
            placeholder={sqlPlaceholder}
            onSubmit={apply}
            label="SELECT"
            size="xs"
            allowMultiline
            dateRange={dateRange}
            sourceId={sourceId}
          />
        </div>
      )}
    />
  );
}
