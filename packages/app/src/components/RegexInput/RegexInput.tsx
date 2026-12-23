import {
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import cx from 'classnames';
import {
  acceptCompletion,
  autocompletion,
  Completion,
} from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { Box, Paper, useMantineColorScheme } from '@mantine/core';
import CodeMirror, {
  EditorView,
  keymap,
  Prec,
  ReactCodeMirrorRef,
  tooltips,
} from '@uiw/react-codemirror';

import { EDITOR_INPUT_HEIGHTS } from '@/components/editorInputHeights';
import { createVariableCompletionSource } from '@/components/PromQLEditor/variableCompletionSource';
import {
  createCodeMirrorStyleTheme,
  DEFAULT_CODE_MIRROR_BASIC_SETUP,
} from '@/components/SQLEditor/utils';

import styles from '@/components/SQLEditor/SQLInlineEditor.module.scss';

type RegexInputProps = {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  /** Variable references to suggest after a `$`. */
  completions: Completion[];
  /** Shown at the input's right edge, e.g. a help button. */
  rightSection?: React.ReactNode;
  /** Outline the input as invalid. */
  error?: boolean;
  /**
   * Where to render the completion popup. Set it to `document.body` inside a
   * modal, which would otherwise clip the popup.
   */
  parentRef?: HTMLElement | null;
  /** Lets a form focus the editor, e.g. on a validation error. */
  ref?: React.Ref<{ focus: () => void }>;
  'data-testid'?: string;
};

// A regex is one line: Enter accepts an open suggestion and never inserts a
// newline. It accepts itself rather than relying on the completion keymap
// being registered first.
const acceptOrIgnore = (view: EditorView) => {
  acceptCompletion(view);
  return true;
};
const singleLineKeymap = Prec.highest(
  keymap.of([
    { key: 'Enter', run: acceptOrIgnore },
    { key: 'Shift-Enter', run: acceptOrIgnore },
  ]),
);

// Pasted or dropped text can carry line breaks, which a regex can't use
const stripNewlines = EditorState.transactionFilter.of(tr => {
  if (!tr.docChanged || tr.newDoc.lines === 1) return tr;
  const text = tr.newDoc.toString();
  return [
    tr,
    {
      changes: { from: 0, to: text.length, insert: text.replace(/\r?\n/g, '') },
      sequential: true,
    },
  ];
});

const acceptWithTab = keymap.of([{ key: 'Tab', run: acceptCompletion }]);

/**
 * A single-line regex input that suggests dashboard variable references as
 * you type `$`. Plain text otherwise: no regex highlighting or linting.
 */
export default function RegexInput({
  value,
  onChange,
  onBlur,
  placeholder,
  completions,
  rightSection,
  error,
  parentRef,
  ref,
  'data-testid': dataTestId,
}: RegexInputProps) {
  const { colorScheme } = useMantineColorScheme();
  const editorRef = useRef<ReactCodeMirrorRef>(null);
  useImperativeHandle(
    ref,
    () => ({ focus: () => editorRef.current?.view?.focus() }),
    [],
  );
  const [isFocused, setIsFocused] = useState(false);

  const extensions = useMemo(
    () => [
      ...(parentRef ? [tooltips({ parent: parentRef })] : []),
      createCodeMirrorStyleTheme(),
      EditorView.lineWrapping,
      autocompletion({
        override:
          completions.length > 0
            ? [createVariableCompletionSource(completions)]
            : [],
      }),
      singleLineKeymap,
      stripNewlines,
      acceptWithTab,
    ],
    [completions, parentRef],
  );

  const handleBlur = useCallback(() => {
    setIsFocused(false);
    onBlur?.();
  }, [onBlur]);

  return (
    <div
      className={styles.wrapper}
      style={{
        ['--editor-base-height' as string]: `${EDITOR_INPUT_HEIGHTS.sm}px`,
      }}
      data-testid={dataTestId}
    >
      <Paper
        shadow="none"
        className={cx(
          styles.paper,
          error ? styles.error : undefined,
          isFocused ? styles.focused : undefined,
        )}
        ps="4px"
      >
        <div className={styles.cmWrapper}>
          <CodeMirror
            indentWithTab={false}
            ref={editorRef}
            value={value}
            onChange={onChange}
            theme={colorScheme === 'dark' ? 'dark' : 'light'}
            onFocus={useCallback(() => setIsFocused(true), [])}
            onBlur={handleBlur}
            extensions={extensions}
            basicSetup={DEFAULT_CODE_MIRROR_BASIC_SETUP}
            placeholder={placeholder}
          />
        </div>
        {rightSection && (
          <Box style={{ alignSelf: 'center' }} pe={4}>
            {rightSection}
          </Box>
        )}
      </Paper>
    </div>
  );
}
