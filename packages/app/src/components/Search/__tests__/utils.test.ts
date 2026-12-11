import {
  formatDroppedFiltersMessage,
  formatDroppedGroupByMessage,
} from '@/components/Search/utils';

describe('formatDroppedFiltersMessage', () => {
  it('agrees in number with the count', () => {
    expect(formatDroppedFiltersMessage(1)).toBe(
      "1 filter didn't apply to this source and was removed.",
    );
    expect(formatDroppedFiltersMessage(3)).toBe(
      "3 filters didn't apply to this source and were removed.",
    );
  });
});

describe('formatDroppedGroupByMessage', () => {
  it('names the dropped expressions', () => {
    expect(formatDroppedGroupByMessage(['ServiceName'])).toBe(
      "Group by ServiceName didn't apply to this source and was removed.",
    );
    expect(formatDroppedGroupByMessage(['ServiceName', 'SpanName'])).toBe(
      "Group by ServiceName, SpanName didn't apply to this source and were removed.",
    );
  });
});
