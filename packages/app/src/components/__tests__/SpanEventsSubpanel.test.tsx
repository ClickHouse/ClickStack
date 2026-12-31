import React from 'react';
import { fireEvent, screen, within } from '@testing-library/react';

import { RowSidePanelContext } from '@/components/DBRowSidePanel';
import { SpanEventsSubpanel } from '@/components/SpanEventsSubpanel';

jest.mock('next/router', () => ({
  __esModule: true,
  default: { push: jest.fn() },
}));

jest.mock('@/useFormatTime', () => ({
  useFormatTime: () => (time: unknown) => String(time),
  FormatTime: () => null,
}));

describe('SpanEventsSubpanel', () => {
  it('offers no chart actions on event attributes, which are not columns', () => {
    renderWithMantine(
      <RowSidePanelContext
        value={{
          generateSearchUrl: jest.fn(() => '/search?mock'),
          generateChartUrl: jest.fn(async () => '/chart?mock'),
        }}
      >
        <SpanEventsSubpanel
          spanEvents={[
            {
              Timestamp: '2026-12-16T12:00:00.000Z',
              Name: 'exception',
              Attributes: { 'exception.code': '500' },
            },
          ]}
        />
      </RowSidePanelContext>,
    );

    const line = screen
      .getByText('exception.code')
      .closest<HTMLElement>('.line')!;
    fireEvent.mouseEnter(line);

    expect(
      within(line).getByRole('button', { name: 'Search for this value only' }),
    ).toBeInTheDocument();
    expect(within(line).queryByRole('button', { name: /^Chart / })).toBeNull();
  });
});
