import {
  ChangeEventHandler,
  KeyboardEventHandler,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Button,
  CheckIcon,
  CloseButton,
  Combobox,
  Group,
  Pill,
  PillsInput,
  ScrollArea,
  Text,
  useCombobox,
} from '@mantine/core';
import { useVirtualizer } from '@tanstack/react-virtual';

// Mirrors ad hoc filters: collapse past the first few selected values so a
// filter with many selections doesn't grow the filter bar tall.
const MAX_COLLAPSED_PILLS = 3;

type VirtualMultiSelectProps = {
  data: string[];
  disabled?: boolean;
  /** Show a "Loading…" empty state while values are being fetched. */
  loading?: boolean;
  placeholder?: string;
  /** Whether to sort options before rendering. True by default */
  sort?: boolean;
  isMultiSelect?: boolean;
  values: string[];
  onChange: (values: string[]) => void;
  'data-testid'?: string;
};

export function VirtualMultiSelect({
  data,
  disabled,
  loading,
  placeholder,
  sort = true,
  isMultiSelect = true,
  values,
  onChange,
  'data-testid': dataTestId,
}: VirtualMultiSelectProps) {
  const viewportRef = useRef<HTMLDivElement>(null);

  const [search, setSearch] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);

  const hiddenCount = isExpanded
    ? 0
    : Math.max(0, values.length - MAX_COLLAPSED_PILLS);
  const visibleValues = values.slice(0, values.length - hiddenCount);

  const sorted = useMemo(() => {
    return sort ? data.toSorted((a, b) => a.localeCompare(b)) : data;
  }, [data, sort]);

  const options = useMemo(() => {
    const searchLowerCase = search.trim().toLowerCase();
    return sorted.filter(
      item =>
        item.toLowerCase().includes(searchLowerCase) && item.trim().length > 0,
    );
  }, [sorted, search]);

  const virtualizer = useVirtualizer({
    count: options.length,
    getScrollElement: () => viewportRef.current,
    estimateSize: () => 36,
    overscan: 5,
  });

  const combobox = useCombobox({
    onDropdownClose: () => combobox.resetSelectedOption(),
    onDropdownOpen: () => {
      combobox.updateSelectedOptionIndex('active');
      virtualizer.measure();
    },
  });

  const handleRemoveValue = (val: string) =>
    onChange(values.filter(v => v !== val));

  const handleRemoveAllValues = () => onChange([]);

  const handleAddValue = (val: string) => {
    if (!values.includes(val)) {
      onChange(isMultiSelect ? [...values, val] : [val]);
    }
  };

  const handleSelectValue = (val: string) => {
    if (values.includes(val)) {
      handleRemoveValue(val);
    } else {
      handleAddValue(val);
    }
    setSearch('');
    if (!isMultiSelect) combobox.closeDropdown();
  };

  const handleKeyDown: KeyboardEventHandler<HTMLInputElement> = event => {
    if (event.key === 'Backspace' && search.length === 0 && values.length > 0) {
      event.preventDefault();
      handleRemoveValue(values[values.length - 1]);
      return;
    }

    if (event.key === 'Enter') {
      const trimmed = search.trim();
      // When the user has explicitly highlighted a dropdown option with the
      // arrow keys, defer to the combobox's default behavior of selecting it.
      // Otherwise, treat Enter as "add the typed value" so arbitrary values can
      // be entered without picking a specific dropdown option.
      if (trimmed.length > 0 && combobox.getSelectedOptionIndex() === -1) {
        event.preventDefault();
        handleAddValue(trimmed);
        setSearch('');
      }
    }
  };

  const handleChange: ChangeEventHandler<HTMLInputElement> = event => {
    combobox.updateSelectedOptionIndex();
    setSearch(event.currentTarget.value);
  };

  // Hide the input field (cursor) for single selects with existing values,
  // otherwise the user is visually encouraged to add another value.
  const isInputFieldLocked = !isMultiSelect && values.length > 0;

  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();

  return (
    <Combobox
      store={combobox}
      onOptionSubmit={handleSelectValue}
      disabled={disabled}
    >
      <Combobox.DropdownTarget>
        <PillsInput
          onClick={() => combobox.openDropdown()}
          disabled={disabled}
          size="xs"
          data-testid={dataTestId}
          {...(values.length
            ? {
                rightSection: (
                  <CloseButton
                    disabled={disabled}
                    size="xs"
                    variant="transparent"
                    onClick={handleRemoveAllValues}
                  />
                ),
                rightSectionPointerEvents: disabled ? 'none' : 'auto',
              }
            : {
                rightSection: <Combobox.Chevron />,
                rightSectionPointerEvents: 'none',
              })}
        >
          <Pill.Group>
            {visibleValues.map(item => (
              <Pill
                key={item}
                withRemoveButton
                onRemove={() => handleRemoveValue(item)}
                // manually disabling instead of using `disabled` prop
                // `disabled` prop hides remove button which can cause layout to jump
                aria-disabled={disabled}
                styles={{ root: { pointerEvents: disabled ? 'none' : 'auto' } }}
              >
                {item}
              </Pill>
            ))}

            {values.length > MAX_COLLAPSED_PILLS && (
              <Button
                variant="subtle"
                size="compact-xs"
                disabled={disabled}
                onClick={event => {
                  // Keep the toggle from opening the dropdown or stealing focus
                  // into the search field.
                  event.stopPropagation();
                  setIsExpanded(expanded => !expanded);
                }}
                data-testid={
                  dataTestId ? `${dataTestId}-toggle-more` : undefined
                }
              >
                {isExpanded ? 'Show less' : `+${hiddenCount} more`}
              </Button>
            )}

            <Combobox.EventsTarget>
              <PillsInput.Field
                onFocus={() => combobox.openDropdown()}
                onBlur={() => combobox.closeDropdown()}
                type={isInputFieldLocked ? 'hidden' : 'visible'}
                readOnly={isInputFieldLocked}
                value={search}
                placeholder={placeholder}
                onChange={handleChange}
                onKeyDown={handleKeyDown}
              />
            </Combobox.EventsTarget>
          </Pill.Group>
        </PillsInput>
      </Combobox.DropdownTarget>

      <Combobox.Dropdown>
        <Combobox.Options>
          {options.length > 0 ? (
            <ScrollArea.Autosize
              type="scroll"
              mah={300}
              viewportRef={viewportRef}
            >
              <div
                style={{
                  height: `${totalSize}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
                {virtualItems.map(virtualItem => {
                  const item = options[virtualItem.index];

                  return (
                    <div
                      key={virtualItem.key}
                      data-index={virtualItem.index}
                      ref={virtualizer.measureElement}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${virtualItem.start}px)`,
                      }}
                    >
                      <Combobox.Option
                        value={item}
                        active={values.includes(item)}
                      >
                        <Group gap="xs">
                          {values.includes(item) && <CheckIcon size={10} />}
                          <Text size="xs">{item}</Text>
                        </Group>
                      </Combobox.Option>
                    </div>
                  );
                })}
              </div>
            </ScrollArea.Autosize>
          ) : (
            <Combobox.Empty>
              {loading ? 'Loading…' : 'Nothing found...'}
            </Combobox.Empty>
          )}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
