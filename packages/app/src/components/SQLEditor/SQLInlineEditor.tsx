import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import cx from 'classnames';
import { useController, UseControllerProps } from 'react-hook-form';
import { useHotkeys } from 'react-hotkeys-hook';
import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  Completion,
  completionStatus,
  selectedCompletionIndex,
  setSelectedCompletion,
  startCompletion,
} from '@codemirror/autocomplete';
import {
  Field,
  TableConnectionChoice,
} from '@hyperdx/common-utils/dist/core/metadata';
import {
  Flex,
  Paper,
  Text,
  Tooltip,
  useMantineColorScheme,
} from '@mantine/core';
import { IconInfoCircle } from '@tabler/icons-react';
import CodeMirror, {
  Compartment,
  EditorView,
  keymap,
  Prec,
  ReactCodeMirrorRef,
  tooltips,
} from '@uiw/react-codemirror';

import { EDITOR_INPUT_HEIGHTS } from '@/components/editorInputHeights';
import { useMultipleAllFields } from '@/hooks/useMetadata';
import { useStableCallback } from '@/hooks/useStableCallback';
import { useSource } from '@/source';
import { useQueryHistory } from '@/utils';
import { clickhouseSql } from '@/utils/codeMirror';

import { KEYWORDS_FOR_WHERE_OR_ORDER_BY } from './constants';
import type { ColumnValues } from './sqlCompletionSource';
import { valueAtCursor } from './sqlCursor';
import SqlValueCompletions from './SqlValueCompletions';
import {
  createCodeMirrorSqlDialect,
  createCodeMirrorStyleTheme,
  DEFAULT_CODE_MIRROR_BASIC_SETUP,
  fieldsToSqlIdentifiers,
} from './utils';
import { useSqlVariableCompletions } from './variableCompletions';
import {
  useVariableValidation,
  VariableIssueIndicator,
  variableValidationState,
} from './variableValidation';

import styles from './SQLInlineEditor.module.scss';

type SQLInlineEditorProps = {
  filterField?: (field: Field) => boolean;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  onSubmit?: () => void;
  error?: React.ReactNode;
  size?: string;
  label?: React.ReactNode;
  disableKeywordAutocomplete?: boolean;
  enableHotkey?: boolean;
  tooltipText?: string;
  additionalSuggestions?: string[];
  queryHistoryType?: string;
  parentRef?: HTMLElement | null;
  allowMultiline?: boolean;
  dateRange?: [Date, Date];
  sourceId?: string;
  // With multiple tableConnections, offer only fields present in ALL of them
  // (intersection) rather than the union — for an expression that must be valid
  // against every connection, e.g. a chart-level Group By over multiple series.
  intersectFields?: boolean;
  // Whether the dashboard variables in scope apply to this expression: offer
  // them as completions, and warn about the references that won't work.
  enableVariables?: boolean;
  // Suggest a column's values when it is compared (`ServiceName = '`), as the
  // Lucene search input does. Looks the values up, so only for filters.
  enableValueCompletion?: boolean;
};

const MAX_EDITOR_HEIGHT = '150px';

/** Accepts the picked suggestion, or the top one when none is picked. */
function acceptTopCompletion(view: EditorView) {
  if (
    completionStatus(view.state) === 'active' &&
    selectedCompletionIndex(view.state) == null
  ) {
    view.dispatch({ effects: setSelectedCompletion(0) });
  }
  return acceptCompletion(view);
}

export default function SQLInlineEditor({
  tableConnection,
  tableConnections,
  filterField,
  onChange,
  placeholder,
  onSubmit,
  error,
  value,
  size,
  label,
  disableKeywordAutocomplete,
  enableHotkey,
  tooltipText,
  additionalSuggestions,
  queryHistoryType,
  parentRef,
  allowMultiline = true,
  dateRange,
  sourceId,
  intersectFields,
  enableVariables = false,
  enableValueCompletion = false,
}: SQLInlineEditorProps & TableConnectionChoice) {
  const { colorScheme } = useMantineColorScheme();
  const _tableConnections = tableConnection
    ? [tableConnection]
    : tableConnections;
  const { data: source } = useSource({ id: sourceId });
  const { data: fields, columnsByTableConnection } = useMultipleAllFields(
    _tableConnections ?? [],
    {
      dateRange,
      timestampValueExpression: source?.timestampValueExpression,
      intersect: intersectFields,
    },
  );
  const filteredFields = useMemo(() => {
    return filterField ? fields?.filter(filterField) : fields;
  }, [fields, filterField]);
  // Live Tail moves the time range every few seconds, refetching the fields
  // and emptying them until they arrive. Keep the last identifiers meanwhile,
  // and the same array while they're unchanged, so the editor isn't
  // reconfigured (closing or blanking an open list) on every tick.
  const loadedIdentifiers = useMemo(
    () =>
      filteredFields == null
        ? null
        : fieldsToSqlIdentifiers(filteredFields, columnsByTableConnection),
    [filteredFields, columnsByTableConnection],
  );
  const [fieldIdentifiers, setFieldIdentifiers] = useState<string[]>([]);
  if (
    loadedIdentifiers != null &&
    loadedIdentifiers !== fieldIdentifiers &&
    !(
      loadedIdentifiers.length === fieldIdentifiers.length &&
      loadedIdentifiers.every((id, i) => id === fieldIdentifiers[i])
    )
  ) {
    setFieldIdentifiers(loadedIdentifiers);
  }

  // query search history
  const [queryHistory, setQueryHistory] = useQueryHistory(queryHistoryType);

  // Stable: onSubmit changes on every Live Tail tick, and a new handler would
  // rebuild the completion config, dropping a suggestion picked meanwhile.
  const onSelectSearchHistory = useStableCallback(
    (view: EditorView, from: number, to: number, q: string) => {
      // update history into search bar
      view.dispatch({
        changes: { from, to, insert: q },
      });
      // close history bar;
      closeCompletion(view);
      // update history order
      setQueryHistory(q);
      // execute search
      if (onSubmit) onSubmit();
    },
  );

  const createHistoryList = useMemo(() => {
    return () => {
      return {
        from: 0,
        options: queryHistory.map(q => {
          return {
            label: q,
            section: 'Search History',
            type: 'keyword',
            apply: (
              view: EditorView,
              _completion: Completion,
              from: number,
              to: number,
            ) => {
              onSelectSearchHistory(view, from, to, q);
            },
          };
        }),
      };
    };
  }, [queryHistory, onSelectSearchHistory]);

  // Dashboard variables in scope, offered alongside the column identifiers,
  // and checked for the references that won't expand.
  const variableCompletions = useSqlVariableCompletions({
    enabled: enableVariables,
  });
  const variableIssues = useVariableValidation(value, {
    enabled: enableVariables,
    language: 'sql',
  });

  const [isFocused, setIsFocused] = useState(false);

  const ref = useRef<ReactCodeMirrorRef>(null);

  const compartmentRef = useRef<Compartment>(new Compartment());

  const hasNonEmptyValue = value.trim().length > 0;

  // The column compared at the cursor, and the values looked up for it.
  const [valueColumn, setValueColumn] = useState<string>();
  // Read by the completion source on each query, so a refetch doesn't
  // reconfigure the editor (which would leave an open list unacceptable).
  const columnValuesRef = useRef<ColumnValues | null>(null);
  const getColumnValues = useCallback(() => columnValuesRef.current, []);
  const onColumnValues = useCallback((values: ColumnValues | null) => {
    const previous = columnValuesRef.current;
    columnValuesRef.current = values;
    // Values arrive after the list opened without them. Opened once per
    // column: a refetch (every Live Tail tick) shouldn't reopen a list the
    // user closed, or move its selection.
    const view = ref.current?.view;
    if (
      values != null &&
      values.name !== previous?.name &&
      view?.hasFocus &&
      valueAtCursor(view.state, view.state.selection.main.head)?.name ===
        values.name
    ) {
      startCompletion(view);
    }
  }, []);
  const valueColumnTracker = useMemo(
    () =>
      enableValueCompletion
        ? [
            EditorView.updateListener.of(update => {
              if (!update.docChanged && !update.selectionSet) return;
              const { state } = update;
              setValueColumn(
                valueAtCursor(state, state.selection.main.head)?.name,
              );
            }),
          ]
        : [],
    [enableValueCompletion],
  );

  const updateAutocompleteColumns = useCallback(
    (viewRef: EditorView) => {
      const identifiers = [
        ...fieldIdentifiers,
        ...(additionalSuggestions ?? []),
      ];

      const auto = createCodeMirrorSqlDialect({
        identifiers,
        keywords: KEYWORDS_FOR_WHERE_OR_ORDER_BY,
        includeRegularFunctions: !disableKeywordAutocomplete,
        additionalCompletions: variableCompletions,
        values: getColumnValues,
        // Enter runs the query unless a suggestion was picked with the arrow
        // keys, as in the Lucene input; Tab takes the top one.
        selectOnOpen: false,
      });

      const queryHistoryList = autocompletion({
        compareCompletions: () => {
          return 0;
        }, // don't sort the history search
        override: [createHistoryList],
      });
      const wasOpen = completionStatus(viewRef.state) === 'active';
      viewRef.dispatch({
        effects: compartmentRef.current.reconfigure(
          hasNonEmptyValue ? auto : queryHistoryList,
        ),
      });
      // An open list can't be accepted from once its source is replaced, so
      // ask the new one.
      if (wasOpen && hasNonEmptyValue) startCompletion(viewRef);
    },
    [
      fieldIdentifiers,
      additionalSuggestions,
      variableCompletions,
      disableKeywordAutocomplete,
      createHistoryList,
      hasNonEmptyValue,
      getColumnValues,
    ],
  );

  useEffect(() => {
    if (ref.current != null && ref.current.view != null) {
      updateAutocompleteColumns(ref.current.view);
    }
    // Otherwise we'll update the columns in `onCreateEditor` hook
  }, [updateAutocompleteColumns]);

  useHotkeys(
    ['/', 's'],
    () => {
      if (enableHotkey) {
        ref.current?.view?.focus();
      }
    },
    {
      preventDefault: true,
      enableOnFormTags: false,
      enableOnContentEditable: false,
    },
    [enableHotkey],
  );

  /**
   * If the editor is inside a modal, we need to position the tooltip
   * relative to the modal. This ensures that the autocompletion results
   * are properly calculated off the correct element.
   */
  const tooltipExt = useMemo(() => {
    if (parentRef == null) {
      return [];
    }
    // A body-level parent is already outside every scroll container, so the
    // tooltip should be free to use the whole viewport — CodeMirror's default
    // space.
    if (parentRef === parentRef.ownerDocument.body) {
      return [tooltips({ parent: parentRef })];
    }
    return [
      tooltips({
        parent: parentRef,
        tooltipSpace: view => {
          const box = view.dom.getBoundingClientRect();
          const parentBox = parentRef.getBoundingClientRect();
          return {
            ...box,
            right: box.right ?? 0,
            left: parentBox.left ?? box.left,
            top: parentBox.top ?? box.top,
            bottom: parentBox.bottom ?? box.bottom,
          };
        },
      }),
    ];
  }, [parentRef]);

  // Stable so a new onSubmit identity (every live tail tick) doesn't reconfigure the editor.
  const submitFromEditor = useStableCallback(() => {
    if (onSubmit == null) {
      return false;
    }
    if (queryHistoryType && ref?.current?.view) {
      setQueryHistory(ref?.current?.view.state.doc.toString());
    }
    onSubmit();
    return true;
  });

  const cmExtensions = useMemo(
    () => [
      ...tooltipExt,
      ...valueColumnTracker,
      createCodeMirrorStyleTheme(MAX_EDITOR_HEIGHT),

      // Enable line wrapping when multiline is allowed (regardless of focus)
      ...(allowMultiline ? [EditorView.lineWrapping] : []),

      // eslint-disable-next-line react-hooks/refs
      compartmentRef.current.of(
        clickhouseSql({
          upperCaseKeywords: true,
        }),
      ),

      // Configure Enter key to submit search, and Shift + Enter to insert new line when multiline is allowed
      Prec.highest(
        keymap.of([
          {
            key: 'Enter',
            run: submitFromEditor,
          },
          ...(allowMultiline
            ? [
                {
                  key: 'Shift-Enter',
                  run: () => {
                    // Allow default behavior (insert new line)
                    return false;
                  },
                },
              ]
            : []),
        ]),
      ),
      keymap.of([
        {
          key: 'Tab',
          run: acceptTopCompletion,
        },
      ]),
    ],
    [allowMultiline, submitFromEditor, tooltipExt, valueColumnTracker],
  );

  const onClickCodeMirror = useCallback(() => {
    if (ref?.current?.view) {
      startCompletion(ref.current.view);
    }
  }, []);

  const validationState = variableValidationState(variableIssues, !!error);
  const baseHeight =
    size === 'xs' ? EDITOR_INPUT_HEIGHTS.xs : EDITOR_INPUT_HEIGHTS.sm;

  return (
    <div
      className={styles.wrapper}
      style={{ ['--editor-base-height' as string]: `${baseHeight}px` }}
      data-validation-state={validationState}
    >
      <Paper
        shadow="none"
        className={cx(
          styles.paper,
          validationState === 'error' ? styles.error : undefined,
          validationState === 'warning' ? styles.warning : undefined,
          !allowMultiline ? styles.clamped : undefined,
          isFocused ? styles.focused : undefined,
        )}
        ps="4px"
      >
        {label != null && (
          <Text
            mx="4px"
            size="xs"
            fw="bold"
            className={cx(
              styles.label,
              size === 'xs' ? styles.sizeXs : undefined,
            )}
            component="div"
          >
            <Tooltip label={tooltipText} disabled={!tooltipText}>
              <Flex align="center" gap={2}>
                {label}
                {tooltipText && <IconInfoCircle size={16} />}
              </Flex>
            </Tooltip>
          </Text>
        )}
        <div
          className={cx(
            styles.cmWrapper,
            size === 'xs' ? styles.sizeXs : undefined,
            allowMultiline ? 'cm-editor-multiline' : undefined,
          )}
        >
          <CodeMirror
            indentWithTab={false}
            ref={ref}
            value={value}
            onChange={onChange}
            theme={colorScheme === 'dark' ? 'dark' : 'light'}
            onFocus={useCallback(() => {
              setIsFocused(true);
            }, [setIsFocused])}
            onBlur={useCallback(() => {
              setIsFocused(false);
            }, [setIsFocused])}
            extensions={cmExtensions}
            onCreateEditor={updateAutocompleteColumns}
            basicSetup={DEFAULT_CODE_MIRROR_BASIC_SETUP}
            placeholder={placeholder}
            onClick={onClickCodeMirror}
          />
        </div>
        <VariableIssueIndicator issues={variableIssues} />
        {enableValueCompletion && (
          <SqlValueCompletions
            column={valueColumn}
            tableConnection={_tableConnections}
            sourceId={sourceId}
            dateRange={dateRange}
            onValues={onColumnValues}
          />
        )}
      </Paper>
    </div>
  );
}

function SQLInlineEditorControlledComponent({
  placeholder,
  filterField,
  additionalSuggestions,
  queryHistoryType,
  ...props
}: Omit<SQLInlineEditorProps, 'value' | 'onChange'> &
  UseControllerProps<any> &
  TableConnectionChoice) {
  const { field, fieldState } = useController(props);

  // Guard against wrongly typed values
  const value = field.value || props.defaultValue;

  let stringValue = '';
  if (typeof value === 'string') {
    stringValue = value;
  } else if (value !== undefined) {
    console.error('SQLInlineEditor: value is not a string', value);
  }

  return (
    <SQLInlineEditor
      filterField={filterField}
      onChange={field.onChange}
      placeholder={placeholder}
      value={stringValue}
      error={fieldState.error?.message}
      additionalSuggestions={additionalSuggestions}
      queryHistoryType={queryHistoryType}
      {...props}
    />
  );
}
export const SQLInlineEditorControlled = memo(
  SQLInlineEditorControlledComponent,
);
