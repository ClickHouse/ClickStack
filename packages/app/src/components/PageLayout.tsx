import classNames from 'classnames';

import { PageHeader, type PageHeaderProps } from './PageHeader';

import styles from './PageLayout.module.scss';

/**
 * Forwards the `PageHeader` slots. Pass `header` only when those slots
 * do not fit (see `SessionsPage`).
 */
export type PageLayoutProps = Pick<
  PageHeaderProps,
  | 'title'
  | 'badge'
  | 'leading'
  | 'actions'
  | 'breadcrumbs'
  | 'toolbar'
  | 'children'
> & {
  /** Page content below the header. */
  content: React.ReactNode;
  /**
   * Escape hatch for pages whose header doesn't fit the structured
   * `title` / `leading` / `actions` / `breadcrumbs` slots. Pass a
   * fully-formed `<PageHeader>{...}>` (or any node) here; the
   * structured-slot props above are ignored when `header` is set.
   * Prefer the structured slots when the layout fits.
   */
  header?: React.ReactNode;
  className?: string;
  contentClassName?: string;
  'data-testid'?: string;
  fillViewport?: boolean;
  /** Apply standard page body padding (`var(--mantine-spacing-sm)`). */
  padded?: boolean;
};

export function PageLayout({
  title,
  badge,
  leading,
  actions,
  breadcrumbs,
  toolbar,
  children: headerChildren,
  header,
  content,
  className,
  contentClassName,
  'data-testid': testId,
  fillViewport = false,
  padded = false,
}: PageLayoutProps) {
  const headerNode =
    header ??
    (title != null ||
    badge != null ||
    leading != null ||
    actions != null ||
    breadcrumbs != null ||
    toolbar != null ||
    headerChildren ? (
      <PageHeader
        title={title}
        badge={badge}
        leading={leading}
        actions={actions}
        breadcrumbs={breadcrumbs}
        toolbar={toolbar}
      >
        {headerChildren}
      </PageHeader>
    ) : null);

  return (
    <div
      className={classNames(
        styles.root,
        fillViewport && styles.fillViewport,
        className,
      )}
      data-testid={testId}
    >
      {headerNode}
      <div
        className={classNames(
          styles.content,
          padded && styles.padded,
          contentClassName,
        )}
      >
        {content}
      </div>
    </div>
  );
}
