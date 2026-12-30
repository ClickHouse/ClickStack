import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import cx from 'classnames';
import { Loader, Popover, Textarea, UnstyledButton } from '@mantine/core';

import { EDITOR_INPUT_HEIGHTS } from '@/components/editorInputHeights';
import type { VariableValidationState } from '@/components/SQLEditor/variableValidation';
import { useStableCallback } from '@/hooks/useStableCallback';
import { useQueryHistory } from '@/utils';

import { parseSuggestions, suggestAtCursor } from './luceneSuggest';
import {
  applySuggestion,
  type FieldAtCursor,
  splitFieldValue,
} from './luceneTerm';

import styles from './AutocompleteInput.module.scss';

export default function AutocompleteInput({
  inputRef,
  value,
  onChange,
  placeholder = 'Search your events for anything...',
  autocompleteOptions,
  variableOptions,
  isLoadingValues,
  size = 'sm',
  aboveSuggestions,
  belowSuggestions,
  rightAdornment,
  validationState,
  showSuggestionsOnEmpty,
  suggestionsHeader = 'Properties',
  zIndex = 999,
  onSubmit,
  queryHistoryType,
  allowMultiline = true,
  onFieldAtCursorChange,
  'data-testid': dataTestId,
}: {
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  value?: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  size?: 'xs' | 'sm' | 'lg';
  autocompleteOptions?: { value: string; label: string }[];
  variableOptions?: { value: string; label: string; description: string }[];
  isLoadingValues?: boolean;
  aboveSuggestions?: React.ReactNode;
  belowSuggestions?: React.ReactNode;
  /** Rendered at the right edge of the input. */
  rightAdornment?: React.ReactNode;
  validationState?: VariableValidationState;
  showSuggestionsOnEmpty?: boolean;
  suggestionsHeader?: string;
  zIndex?: number;
  queryHistoryType?: string;
  allowMultiline?: boolean;
  /** The field at the cursor, so the caller can fetch its values. */
  onFieldAtCursorChange?: (field: FieldAtCursor) => void;
  'data-testid'?: string;
}) {
  const suggestionsLimit = 10;
  // Rows the query is shown across before the textarea starts scrolling.
  const maxVisibleRows = 4;

  const [isSearchInputFocused, setIsSearchInputFocused] = useState(false);
  const [isInputDropdownOpen, setIsInputDropdownOpen] = useState(false);
  const updateSearchInputFocus = useCallback(
    (state: boolean) => {
      setIsSearchInputFocused(state);
      setIsInputDropdownOpen(state);
    },
    [setIsSearchInputFocused],
  );
  const [rightSectionWidth, setRightSectionWidth] = useState<number | 'auto'>(
    'auto',
  );
  const [inputWidth, setInputWidth] = useState<number>(720);

  const [selectedAutocompleteIndex, setSelectedAutocompleteIndex] =
    useState(-1);
  // Enter accepts only a suggestion picked with the arrow keys: a row under a
  // resting pointer gets hovered without the user choosing it, and Enter
  // would then search for it instead of what was typed.
  const [pickedWithKeyboard, setPickedWithKeyboard] = useState(false);

  const [selectedQueryHistoryIndex, setSelectedQueryHistoryIndex] =
    useState(-1);
  // query search history
  const [queryHistory, setQueryHistory] = useQueryHistory(queryHistoryType);
  const queryHistoryList = useMemo(() => {
    if (!queryHistoryType || !queryHistory) return [];
    return queryHistory.map(q => {
      return {
        value: q,
        label: q,
      };
    });
  }, [queryHistory, queryHistoryType]);

  const showSearchHistory =
    value != null &&
    value.length === 0 &&
    queryHistoryList.length > 0 &&
    queryHistoryType;

  // Tracked in state, not read from the ref, so moving the cursor without
  // typing re-renders with the term under it. Kept with the value it was read
  // from: when the query is set from outside (an example, the history), the
  // browser puts the cursor at the end.
  const [cursor, setCursor] = useState<{ pos: number; value: string } | null>(
    null,
  );
  const updateCursor = (next: { pos: number; value: string }) => {
    if (next.pos === cursor?.pos && next.value === cursor?.value) return;
    // A highlighted suggestion belongs to the term it was picked in.
    setSelectedAutocompleteIndex(-1);
    setCursor(next);
  };
  const syncCursor = (el: HTMLTextAreaElement) =>
    updateCursor({ pos: el.selectionStart, value: el.value });

  const text = value ?? '';
  const cursorPos = cursor?.value === text ? cursor.pos : text.length;

  const parsedOptions = useMemo(
    () => parseSuggestions(autocompleteOptions ?? []),
    [autocompleteOptions],
  );

  // One more than shown, to tell whether there are more.
  const {
    term,
    suggestions: suggestedProperties,
    field,
  } = useMemo(
    () =>
      suggestAtCursor(text, cursorPos, parsedOptions, {
        showAllOnEmpty: showSuggestionsOnEmpty,
        limit: suggestionsLimit + 1,
      }),
    [text, cursorPos, parsedOptions, showSuggestionsOnEmpty],
  );

  // Reported when the field changes, not on every keystroke.
  const { name: fieldName, typedColon } = field;
  const reportField = useStableCallback((f: FieldAtCursor) =>
    onFieldAtCursorChange?.(f),
  );
  useEffect(() => {
    reportField({ name: fieldName, typedColon });
  }, [fieldName, typedColon, reportField]);

  /**
   * The `$var` fragment just before the cursor, if any (not an escaped `\$`).
   * A variable reference is completed within its term rather than replacing
   * it, so `ServiceName:$sv` can become `ServiceName:$svc` instead of `$svc`.
   */
  const variableRange = useMemo(() => {
    const before = text.slice(term.from, Math.max(term.from, cursorPos));
    const match = before.match(/(\\*)(\$[A-Za-z0-9_]*)$/);
    if (match == null || match[1].length % 2 === 1) return null;
    const rest = text.slice(cursorPos).match(/^[A-Za-z0-9_]*/)?.[0] ?? '';
    return {
      fragment: match[2],
      from: cursorPos - match[2].length,
      to: cursorPos + rest.length,
    };
  }, [text, term, cursorPos]);
  const variableFragment = variableRange?.fragment;

  const suggestedVariables = useMemo(() => {
    if (variableFragment == null || !variableOptions?.length) return [];
    return variableOptions.filter(option =>
      option.value.startsWith(variableFragment),
    );
  }, [variableFragment, variableOptions]);

  // While a `$var` fragment is being typed, variables are the only useful
  // suggestions, since no property name can match a token ending in `$…`.
  const suggestions: {
    value: string;
    label: string;
    description?: string;
    isVariable?: boolean;
  }[] =
    suggestedVariables.length > 0
      ? suggestedVariables.map(option => ({ ...option, isVariable: true }))
      : suggestedProperties;

  // A highlight follows its suggestion when the list changes under it (values
  // arriving, Live Tail refetching them in a new order), and is dropped when
  // that suggestion is gone, rather than left on another row.
  const shownValues = suggestions.slice(0, suggestionsLimit).map(s => s.value);
  const suggestionsKey = shownValues.join('\n');
  const [highlightedList, setHighlightedList] = useState(suggestionsKey);
  if (highlightedList !== suggestionsKey) {
    const highlighted =
      selectedAutocompleteIndex >= 0
        ? highlightedList.split('\n')[selectedAutocompleteIndex]
        : undefined;
    setHighlightedList(suggestionsKey);
    setSelectedAutocompleteIndex(
      highlighted == null ? -1 : shownValues.indexOf(highlighted),
    );
  }

  const onSelectSearchHistory = (query: string) => {
    setSelectedQueryHistoryIndex(-1);
    onChange(query); // update inputText bar
    setQueryHistory(query); // update history order
    setIsInputDropdownOpen(false); // close dropdown since we execute search
    onSubmit?.(); // search
  };

  const onAcceptSuggestion = (suggestion: string, isVariable = false) => {
    // Replace the term at the cursor — except for a variable, which replaces
    // only the `$var` fragment so anything the reference is scoped to
    // (`ServiceName:`) survives.
    const range = isVariable && variableRange != null ? variableRange : term;
    // A field is accepted with its `:`, so its values are suggested next
    // rather than the field again; one already there (renaming a field in
    // front of its value) isn't doubled.
    const isField =
      !isVariable &&
      splitFieldValue(suggestion) == null &&
      (value ?? '')[range.to] !== ':';
    const { value: newValue, cursor: newCursorPos } = applySuggestion(
      value ?? '',
      range,
      isField ? `${suggestion}:` : suggestion,
    );

    onChange(newValue);
    updateCursor({ pos: newCursorPos, value: newValue });

    requestAnimationFrame(() => {
      inputRef.current?.setSelectionRange(newCursorPos, newCursorPos);
      inputRef.current?.focus();
    });
  };
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) {
      setRightSectionWidth(ref.current.clientWidth);
    }
    if (inputRef.current) {
      setInputWidth(inputRef.current.clientWidth);
    }
  }, [rightAdornment, inputRef]);

  const baseHeight = EDITOR_INPUT_HEIGHTS[size];

  return (
    <div
      className={styles.root}
      style={{ ['--editor-base-height' as string]: `${baseHeight}px` }}
      data-empty={value ? undefined : 'true'}
      data-single-line={allowMultiline ? undefined : 'true'}
      data-validation-state={validationState}
    >
      <Popover
        opened={isInputDropdownOpen}
        onChange={setIsInputDropdownOpen}
        position="bottom-start"
        offset={8}
        width="target"
        withinPortal
        closeOnClickOutside
        closeOnEscape
        styles={{
          dropdown: {
            maxWidth: inputWidth > 300 ? inputWidth : 720,
            width: '100%',
            zIndex,
          },
        }}
      >
        <Popover.Target>
          <Textarea
            ref={inputRef}
            placeholder={placeholder}
            className={cx(
              styles.textarea,
              isSearchInputFocused && styles.focused,
            )}
            value={value}
            size={size}
            autosize
            minRows={1}
            maxRows={allowMultiline ? maxVisibleRows : 1}
            data-testid={dataTestId}
            onChange={e => {
              syncCursor(e.target);
              onChange(e.target.value);
            }}
            onSelect={e => syncCursor(e.currentTarget)}
            onFocus={() => {
              setSelectedAutocompleteIndex(-1);
              setSelectedQueryHistoryIndex(-1);
              updateSearchInputFocus(true);
            }}
            onBlur={() => {
              setSelectedAutocompleteIndex(-1);
              setSelectedQueryHistoryIndex(-1);
              updateSearchInputFocus(false);
            }}
            onKeyDown={e => {
              if (
                e.key === 'Escape' &&
                e.target instanceof HTMLTextAreaElement
              ) {
                e.preventDefault();
                setIsInputDropdownOpen(false);
                e.target.blur();
              }

              // Autocomplete Navigation/Acceptance Keys
              // Tab takes the picked suggestion, or the top one, as in the SQL
              // input.
              if (e.key === 'Tab' && e.target instanceof HTMLTextAreaElement) {
                if (suggestions.length > 0 && isInputDropdownOpen) {
                  e.preventDefault();
                  const selected =
                    suggestions[
                      selectedAutocompleteIndex >= 0 &&
                      selectedAutocompleteIndex < suggestions.length
                        ? selectedAutocompleteIndex
                        : 0
                    ];
                  onAcceptSuggestion(selected.value, selected.isVariable);
                }
              }
              if (
                e.key === 'Enter' &&
                e.target instanceof HTMLTextAreaElement
              ) {
                if (
                  pickedWithKeyboard &&
                  suggestions.length > 0 &&
                  selectedAutocompleteIndex < suggestions.length &&
                  selectedAutocompleteIndex >= 0
                ) {
                  e.preventDefault();
                  const selected = suggestions[selectedAutocompleteIndex];
                  onAcceptSuggestion(selected.value, selected.isVariable);
                } else if (!e.shiftKey) {
                  e.preventDefault();
                  if (queryHistoryType && value) {
                    setQueryHistory(value);
                  }
                  onSubmit?.();
                } else if (!allowMultiline) {
                  e.preventDefault();
                }
              }
              if (
                e.key === 'ArrowDown' &&
                e.target instanceof HTMLTextAreaElement
              ) {
                if (suggestions.length > 0) {
                  e.preventDefault();
                  setPickedWithKeyboard(true);
                  setSelectedAutocompleteIndex(
                    Math.min(
                      selectedAutocompleteIndex + 1,
                      suggestions.length - 1,
                      suggestionsLimit - 1,
                    ),
                  );
                }
              }
              if (
                e.key === 'ArrowUp' &&
                e.target instanceof HTMLTextAreaElement
              ) {
                if (suggestions.length > 0) {
                  e.preventDefault();
                  setPickedWithKeyboard(true);
                  setSelectedAutocompleteIndex(
                    Math.max(selectedAutocompleteIndex - 1, 0),
                  );
                }
              }
            }}
            rightSectionWidth={rightSectionWidth}
            rightSection={
              rightAdornment != null ? (
                <div ref={ref} className={styles.rightSection}>
                  {rightAdornment}
                </div>
              ) : undefined
            }
          />
        </Popover.Target>
        <Popover.Dropdown className={styles.dropdown}>
          {aboveSuggestions != null && (
            <div className={styles.aboveSuggestions}>{aboveSuggestions}</div>
          )}
          <div>
            {suggestions.length > 0 && (
              <div className={styles.suggestionsSection}>
                <div className={styles.suggestionsHeaderRow}>
                  <div className={styles.suggestionsHeader}>
                    {suggestedVariables.length > 0
                      ? 'Dashboard variables'
                      : suggestionsHeader}
                    {isLoadingValues && (
                      <Loader size={12} ml={6} color="var(--color-text)" />
                    )}
                  </div>
                  {suggestions.length > suggestionsLimit && (
                    <div className={styles.suggestionsLimit}>
                      (Showing Top {suggestionsLimit})
                    </div>
                  )}
                </div>
                {suggestions
                  .slice(0, suggestionsLimit)
                  .map(({ value, label, description, isVariable }, i) => (
                    <div
                      className={cx(
                        styles.suggestionItem,
                        selectedAutocompleteIndex === i && styles.selected,
                      )}
                      role="button"
                      data-testid="autocomplete-suggestion"
                      key={value}
                      onMouseOver={() => {
                        setPickedWithKeyboard(false);
                        setSelectedAutocompleteIndex(i);
                      }}
                      onClick={() => {
                        onAcceptSuggestion(value, isVariable);
                      }}
                    >
                      <span className={styles.suggestionLabel}>{label}</span>
                      {description != null && (
                        <div className={styles.suggestionDescription}>
                          {description}
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
          {belowSuggestions != null && (
            <div className={styles.belowSuggestions}>{belowSuggestions}</div>
          )}
          <div>
            {showSearchHistory && (
              <div className={styles.historySection}>
                <div className={styles.historyTitle}>Search History:</div>
                {queryHistoryList.map(({ value, label }, i) => {
                  return (
                    <UnstyledButton
                      className={cx(
                        styles.historyItem,
                        selectedQueryHistoryIndex === i && styles.selected,
                      )}
                      key={value}
                      onMouseOver={() => setSelectedQueryHistoryIndex(i)}
                      onClick={() => onSelectSearchHistory(value)}
                    >
                      <span className={styles.historyItemLabel}>{label}</span>
                    </UnstyledButton>
                  );
                })}
              </div>
            )}
          </div>
        </Popover.Dropdown>
      </Popover>
    </div>
  );
}
