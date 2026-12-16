import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import HiddenSeriesIndicator from '@/components/charts/HiddenSeriesIndicator';

describe('HiddenSeriesIndicator', () => {
  it('renders nothing when no series are hidden', () => {
    renderWithMantine(
      <HiddenSeriesIndicator
        hiddenSeriesCount={0}
        renderedSeriesCount={100}
        onLoadAll={jest.fn()}
      />,
    );
    // No warning icon/button when nothing is hidden.
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('is a passive icon (not a button) without onLoadAll', () => {
    renderWithMantine(
      <HiddenSeriesIndicator
        hiddenSeriesCount={900}
        renderedSeriesCount={100}
      />,
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders a clickable load-all button and fires onLoadAll', async () => {
    const onLoadAll = jest.fn();
    renderWithMantine(
      <HiddenSeriesIndicator
        hiddenSeriesCount={900}
        renderedSeriesCount={100}
        onLoadAll={onLoadAll}
      />,
    );
    // aria-label reflects the total (rendered + hidden).
    const button = screen.getByRole('button', {
      name: /load all 1,000 series/i,
    });
    await userEvent.click(button);
    expect(onLoadAll).toHaveBeenCalledTimes(1);
  });

  it('offers to draw more instead of load all when everything is loaded', () => {
    renderWithMantine(
      <HiddenSeriesIndicator
        hiddenSeriesCount={0}
        renderedSeriesCount={122}
        undrawnSeriesCount={98}
        onLoadAll={jest.fn()}
        loadAllDrawCount={100}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Draw the top 100 series' }),
    ).toBeInTheDocument();
  });

  it('offers to draw all when every loaded series fits the draw limit', () => {
    renderWithMantine(
      <HiddenSeriesIndicator
        hiddenSeriesCount={0}
        renderedSeriesCount={80}
        undrawnSeriesCount={56}
        onLoadAll={jest.fn()}
        loadAllDrawCount={80}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Draw all 80 series' }),
    ).toBeInTheDocument();
  });

  describe('passive notice copy', () => {
    const hoverIcon = async (container: HTMLElement) => {
      const icon = container.querySelector('svg');
      expect(icon).not.toBeNull();
      await userEvent.hover(icon!);
    };

    it('gives SQL advice by default', async () => {
      const { container } = renderWithMantine(
        <HiddenSeriesIndicator
          hiddenSeriesCount={900}
          renderedSeriesCount={100}
        />,
      );
      await hoverIcon(container);
      expect(await screen.findByText(/stricter GROUP BY/i)).toBeInTheDocument();
    });

    it('counts series past the draw cap as hidden', async () => {
      const { container } = renderWithMantine(
        <HiddenSeriesIndicator
          hiddenSeriesCount={0}
          renderedSeriesCount={121}
          undrawnSeriesCount={21}
        />,
      );
      await hoverIcon(container);
      expect(
        await screen.findByText(
          /returned 121 series\. 21 low-value series were hidden .* showing the top 100 by peak value/,
        ),
      ).toBeInTheDocument();
    });

    it('uses reduceCardinalityHint in place of the SQL advice', async () => {
      const { container } = renderWithMantine(
        <HiddenSeriesIndicator
          hiddenSeriesCount={900}
          renderedSeriesCount={100}
          reduceCardinalityHint="Narrow the label matchers."
        />,
      );
      await hoverIcon(container);
      expect(
        await screen.findByText(/narrow the label matchers/i),
      ).toBeInTheDocument();
      expect(screen.queryByText(/stricter GROUP BY/i)).not.toBeInTheDocument();
    });
  });
});
