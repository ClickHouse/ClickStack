import React from 'react';

import LogLevel from '@/components/LogLevel';

describe('LogLevel', () => {
  it('renders the level when given no children', () => {
    const { container } = renderWithMantine(<LogLevel level="error" />);
    expect(container).toHaveTextContent('error');
  });

  it('renders children in place of the level', () => {
    const { container } = renderWithMantine(
      <LogLevel level="error">
        <mark>err</mark>or
      </LogLevel>,
    );
    expect(container).toHaveTextContent('error');
    expect(container.querySelector('mark')).toHaveTextContent('err');
  });
});
