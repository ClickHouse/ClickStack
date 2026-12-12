import { useEffect, useRef, useState } from 'react';
import classNames from 'classnames';

import styles from './PageHeader.module.scss';

/**
 * Name row (`title`, `badge`, parent `breadcrumbs`, `actions`) plus an
 * optional `toolbar` row for query controls. `children` is the escape
 * hatch when that split does not fit (`SessionsPage`, `TeamPage`).
 */
export type PageHeaderProps = {
  /**
   * Page name. A string renders as the shared heading. Pass a node for an
   * editable name (`InlineNameInput`, `EditablePageName`).
   */
  title?: React.ReactNode;
  /** Applied to the heading when `title` is a string. */
  titleTestId?: string;
  /** Sits immediately after the name. Beta badges go here. */
  badge?: React.ReactNode;
  /** Extra identity content after the badge (a link, a status). */
  leading?: React.ReactNode;
  /** Page actions on the right of the name row. Query controls go in `toolbar`. */
  actions?: React.ReactNode;
  /**
   * Parent crumbs only, on the name row before the title. The current page
   * is `title`, not the last crumb.
   */
  breadcrumbs?: React.ReactNode;
  /** Query controls (source, filters, time range, Run) on a second row. */
  toolbar?: React.ReactNode;
  /**
   * Escape hatch when the name row and toolbar do not fit (Sessions'
   * full-width query row, Team's editable name). Prefer the slots above.
   */
  children?: React.ReactNode;
  className?: string;
  'data-testid'?: string;
  /**
   * Single-row content that should be the only sticky element on the
   * page. When provided, the rest of the header (`breadcrumbs`,
   * `title` / `leading` / `actions`, `children`) becomes non-sticky
   * chrome that scrolls away, and this row is pinned to the top of the
   * scroll container instead.
   *
   * Use this for pages that have a tall header (e.g. dashboards with
   * a name row plus a query toolbar) where only a specific row — typically
   * the controls users keep reaching for while scrolling — should remain
   * visible.
   *
   * When omitted, the header behaves as a single sticky block.
   */
  stickyRow?: React.ReactNode;
  /**
   * Add block padding that only shows once the toolbar outgrows `min-height`.
   * Use for a header that can grow (Sessions' multi-line search); omit on
   * title-only pages so they keep a flush 40px bar.
   */
  growing?: boolean;
};

export function PageHeader({
  title,
  titleTestId,
  badge,
  leading,
  actions,
  breadcrumbs,
  toolbar,
  children,
  className,
  'data-testid': testId,
  stickyRow,
  growing = false,
}: PageHeaderProps) {
  const titleNode =
    typeof title === 'string' ? (
      <h1 className={styles.title} data-testid={titleTestId}>
        {title}
      </h1>
    ) : title != null ? (
      <div className={styles.titleSlot}>{title}</div>
    ) : null;

  const hasNameRow =
    title != null ||
    badge != null ||
    leading != null ||
    actions != null ||
    breadcrumbs != null;
  const hasToolbarRow = toolbar != null;

  const nameRow = hasNameRow ? (
    <div className={styles.nameRow}>
      <div className={styles.identity}>
        {breadcrumbs != null && (
          <div className={styles.breadcrumbs}>{breadcrumbs}</div>
        )}
        {breadcrumbs != null && title != null && (
          <span className={styles.crumbSep} aria-hidden="true">
            /
          </span>
        )}
        {titleNode}
        {badge}
        {leading}
      </div>
      {actions != null && <div className={styles.actions}>{actions}</div>}
    </div>
  ) : null;

  const hasStickyRow = stickyRow != null;

  // Detect when the sticky row reaches `top: 0` of the scroll container.
  // `IntersectionObserver` with `rootMargin: -1px` at the top fires the
  // moment the row's top edge is clipped by the viewport (i.e. it has
  // become stuck). We use this to swap the row's `padding-top` between
  // "attached to chrome" (no top padding, tight at rest) and "stuck"
  // (standard top padding so the toolbar isn't flush with the edge).
  const stickyRowRef = useRef<HTMLDivElement>(null);
  const [isStuck, setIsStuck] = useState(false);
  useEffect(() => {
    const node = stickyRowRef.current;
    if (!node || !hasStickyRow) return;
    const observer = new IntersectionObserver(
      ([entry]) => setIsStuck(entry.intersectionRatio < 1),
      { threshold: [1], rootMargin: '-1px 0px 0px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasStickyRow]);

  // When a `stickyRow` is provided, the chrome above it scrolls with the
  // page. The chrome and the sticky row render as siblings (Fragment) so
  // the sticky row's containing block is the page layout root rather
  // than the chrome `<header>`, which lets it stay pinned for the full
  // length of the page rather than only the height of the header.
  const chromeStickyClass = hasStickyRow ? styles.notSticky : undefined;
  const chromeClassName = classNames(
    styles.header,
    growing && styles.growing,
    (hasToolbarRow || (nameRow != null && children != null)) &&
      styles.headerStacked,
    chromeStickyClass,
    className,
  );

  const chrome =
    nameRow == null && !hasToolbarRow && children == null ? null : (
      <header className={chromeClassName} data-testid={testId}>
        {nameRow}
        {hasToolbarRow && <div className={styles.toolbarRow}>{toolbar}</div>}
        {children}
      </header>
    );

  if (!hasStickyRow) return chrome;

  return (
    <>
      {chrome}
      <div
        ref={stickyRowRef}
        className={classNames(
          styles.stickyRow,
          // While the row is in its at-rest position directly under
          // chrome, drop its `padding-top` so the chrome's bottom edge
          // and the toolbar read as one continuous block. Once stuck,
          // the standard padding kicks back in so the toolbar isn't
          // flush against the viewport edge.
          chrome != null && !isStuck && styles.stickyRowAttached,
        )}
        data-stuck={isStuck ? 'true' : undefined}
        data-testid="page-header-sticky-row"
      >
        {stickyRow}
      </div>
    </>
  );
}
