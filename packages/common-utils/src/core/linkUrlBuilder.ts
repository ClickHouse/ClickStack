import {
  filterSelectionKey,
  parseDashboardFilterValues,
  serializeDashboardFilterValues,
  VariableEntryValue,
} from '@/dashboardFilterValues';
import { FilterState, filtersToQuery, getFilterExpression } from '@/filters';
import type {
  DashboardFilter,
  DashboardFilterValue,
  Filter,
  OnClick,
  OnClickDashboard,
  OnClickDashboardFilterTemplate,
  OnClickExternal,
  OnClickFilterTemplate,
  OnClickSearch,
} from '@/types';

import { validateTemplate } from './handlebarsEnv';
import {
  LinkTemplateError,
  MissingTemplateVariableError,
  renderLinkTemplate,
  renderUrlTemplate,
} from './linkTemplate';

export type LinkBuildResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

/** Page state that link templates can read through the globals below. */
export type LinkContext = {
  dateRange: [Date, Date];
  /** IANA time zone, exposed as `__timezone`. */
  timeZone?: string;
  /** The current dashboard's `filters=` entries. */
  currentFilters?: DashboardFilterValue[];
};

export type LinkTemplateGlobals = {
  /** Plain values, URL-encoded when interpolated into a URL. */
  values: { __from: number; __to: number; __timezone: string };
  /** Ready-made query string fragments, never re-encoded. */
  fragments: { __url_time_range: string; __all_variables: string };
};

/** Encoded the way the dashboard page reads its own `filters=` param. */
const filtersParam = (filters: DashboardFilterValue[]) =>
  encodeURIComponent(JSON.stringify(filters));

/**
 * Grafana-style global variables, available to every link template next to
 * the row's columns: `__from` / `__to` (epoch ms), `__timezone`,
 * `__url_time_range` (`from=…&to=…`) and `__all_variables` (`filters=…`
 * carrying the current dashboard's filter selections, or empty).
 */
export function getLinkTemplateGlobals({
  dateRange,
  timeZone,
  currentFilters,
}: LinkContext): LinkTemplateGlobals {
  const from = dateRange[0].getTime();
  const to = dateRange[1].getTime();
  return {
    values: { __from: from, __to: to, __timezone: timeZone ?? '' },
    fragments: {
      __url_time_range: `from=${from}&to=${to}`,
      __all_variables: currentFilters?.length
        ? new URLSearchParams({
            filters: filtersParam(currentFilters),
          }).toString()
        : '',
    },
  };
}

type TemplateInput = {
  row: Record<string, unknown>;
  globals?: LinkTemplateGlobals;
};

function renderOrError(
  template: string,
  { row, globals }: TemplateInput,
  options?: { encodeValues?: boolean },
): { ok: true; value: string } | { ok: false; error: string } {
  try {
    const values = { ...row, ...globals?.values };
    const value = options?.encodeValues
      ? renderUrlTemplate(template, values, globals?.fragments)
      : renderLinkTemplate(template, { ...values, ...globals?.fragments });
    return { ok: true, value };
  } catch (err) {
    const message =
      err instanceof MissingTemplateVariableError
        ? `Row has no column '${err.variable}'`
        : err instanceof LinkTemplateError
          ? err.message
          : String(err);
    return {
      ok: false,
      error: message,
    };
  }
}

/**
 * Render the filter entries into `{expression} IN (v1, v2, ...)` SQL
 * conditions. Entries that share the same `filter` expression are merged
 * into a single IN clause so the destination sees all requested values.
 * Expressions appear in the URL in order of first occurrence; values within
 * a group retain their input order.
 */
function renderFilterTemplates(
  templates: OnClickFilterTemplate[] | undefined,
  input: TemplateInput,
): { ok: true; filters: Filter[] } | { ok: false; error: string } {
  if (!templates || templates.length === 0) return { ok: true, filters: [] };

  const state: FilterState = {};
  for (const template of templates) {
    const rendered = renderOrError(template.template, input);
    if (!rendered.ok) return rendered;

    if (state[template.expression]) {
      state[template.expression].included.add(rendered.value);
    } else {
      state[template.expression] = {
        included: new Set([rendered.value]),
        excluded: new Set(),
      };
    }
  }

  return { ok: true, filters: filtersToQuery(state) };
}

/**
 * Render a dashboard link's filter templates into `filters=` entries, on top
 * of `baseFilters` (the current dashboard's selections, when carried over).
 * A key the templates set replaces its base selection; templates sharing a
 * key merge into one selection. `targetFilters` (the destination's filter
 * definitions) lets an expression template also replace a base selection the
 * destination stores under a variable name, which it would otherwise prefer.
 */
function renderDashboardFilterTemplates(
  templates: OnClickDashboardFilterTemplate[] | undefined,
  input: TemplateInput,
  baseFilters: DashboardFilterValue[] | undefined,
  targetFilters: DashboardFilter[] | undefined,
):
  | { ok: true; filters: DashboardFilterValue[] }
  | { ok: false; error: string } {
  const parsed = parseDashboardFilterValues(baseFilters);
  const byVariable = new Map<string, VariableEntryValue>(parsed.byVariable);
  const rendered = {
    expressions: new Map<string, Set<string>>(),
    variables: new Map<string, Set<string>>(),
  };

  for (const template of templates ?? []) {
    const result = renderOrError(template.template, input);
    if (!result.ok) return result;

    const [values, key] =
      template.kind === 'variableTemplate'
        ? [rendered.variables, template.variableName]
        : [rendered.expressions, template.expression];
    const set = values.get(key) ?? new Set<string>();
    values.set(key, set.add(result.value));
  }

  const byExpression: FilterState = {
    ...parsed.byExpression,
    ...Object.fromEntries(
      Array.from(rendered.expressions, ([expression, included]) => [
        expression,
        { included, excluded: new Set<string>() },
      ]),
    ),
  };
  for (const expression of rendered.expressions.keys()) {
    for (const filter of targetFilters ?? []) {
      const key = filterSelectionKey(filter);
      if (
        key.kind === 'variable' &&
        getFilterExpression(filter) === expression
      ) {
        byVariable.delete(key.name);
      }
    }
  }
  for (const [name, values] of rendered.variables) {
    byVariable.set(name, { type: 'variable', values: Array.from(values) });
  }

  return {
    ok: true,
    filters: serializeDashboardFilterValues({
      byExpression,
      byVariable,
      passthrough: parsed.passthrough,
    }),
  };
}

/**
 * Render an OnClickSearch to a URL.
 */
export function renderOnClickSearch({
  onClick,
  row,
  sourceIds,
  sourceIdsByName,
  ...linkContext
}: {
  onClick: OnClickSearch;
  row: Record<string, unknown>;
  sourceIds: Set<string>;
  sourceIdsByName: Map<string, string[]>;
} & LinkContext): LinkBuildResult {
  const { dateRange } = linkContext;
  const input = { row, globals: getLinkTemplateGlobals(linkContext) };

  let sourceId;
  if (onClick.target.mode === 'id') {
    if (!sourceIds.has(onClick.target.id)) {
      return {
        ok: false,
        error: `Could not find source with ID '${onClick.target.id}'`,
      };
    }
    sourceId = onClick.target.id;
  } else {
    // Render the source name template
    const sourceNameRenderResult = renderOrError(
      onClick.target.template,
      input,
    );
    if (!sourceNameRenderResult.ok) return sourceNameRenderResult;

    // Find the matching source's ID
    const sourceName = sourceNameRenderResult.value.trim();
    if (sourceName === '') {
      return {
        ok: false,
        error: 'Source name is empty',
      };
    }

    const matchedSourceIds = sourceIdsByName.get(sourceName) ?? [];
    if (matchedSourceIds.length === 0) {
      return {
        ok: false,
        error: `Could not find source '${sourceName}'`,
      };
    }
    if (matchedSourceIds.length > 1) {
      return {
        ok: false,
        error: `Multiple sources named '${sourceName}' — source names must be unique to use them in a link`,
      };
    }
    sourceId = matchedSourceIds[0];
  }

  let where = '';
  if (onClick.whereTemplate) {
    const whereResult = renderOrError(onClick.whereTemplate, input);
    if (!whereResult.ok) return whereResult;
    where = whereResult.value;
  }

  const params = new URLSearchParams({
    source: sourceId,
    where: encodeURIComponent(where),
    whereLanguage: onClick.whereLanguage ?? 'lucene',
    isLive: 'false',
    from: String(dateRange[0].getTime()),
    to: String(dateRange[1].getTime()),
  });

  const filterRenderResult = renderFilterTemplates(onClick.filters, input);
  if (!filterRenderResult.ok) return filterRenderResult;

  if (filterRenderResult.filters.length > 0) {
    params.set(
      'filters',
      encodeURIComponent(JSON.stringify(filterRenderResult.filters)),
    );
  }

  return { ok: true, url: `/search?${params.toString()}` };
}

/**
 * Render an OnClickDashboard to a /dashboards URL, or returns an error if rendering fails.
 */
export function renderOnClickDashboard({
  onClick,
  row,
  dashboardIds,
  dashboardIdsByName,
  dashboardFiltersById,
  ...linkContext
}: {
  onClick: OnClickDashboard;
  row: Record<string, unknown>;
  dashboardIds: Set<string>;
  dashboardIdsByName: Map<string, string[]>;
  /** Each dashboard's filter definitions, to key carried-over filters the way the destination reads them. */
  dashboardFiltersById?: Map<string, DashboardFilter[]>;
} & LinkContext): LinkBuildResult {
  const { dateRange, currentFilters } = linkContext;
  const input = { row, globals: getLinkTemplateGlobals(linkContext) };

  let dashboardId;
  if (onClick.target.mode === 'id') {
    if (!dashboardIds.has(onClick.target.id)) {
      return {
        ok: false,
        error: `Could not find dashboard with ID '${onClick.target.id}'`,
      };
    }
    dashboardId = onClick.target.id;
  } else {
    // Render the dashboard name template
    const dashboardNameRenderResult = renderOrError(
      onClick.target.template,
      input,
    );
    if (!dashboardNameRenderResult.ok) return dashboardNameRenderResult;

    // Find the matching dashboard's ID
    const dashboardName = dashboardNameRenderResult.value.trim();
    if (dashboardName === '') {
      return {
        ok: false,
        error: 'Dashboard name is empty',
      };
    }

    const matchedDashboardIds = dashboardIdsByName.get(dashboardName) ?? [];
    if (matchedDashboardIds.length === 0) {
      return {
        ok: false,
        error: `Could not find dashboard '${dashboardName}'`,
      };
    }
    if (matchedDashboardIds.length > 1) {
      return {
        ok: false,
        error: `Multiple dashboards named '${dashboardName}' — dashboard names must be unique to use them in a link`,
      };
    }
    dashboardId = matchedDashboardIds[0];
  }

  // Render the dashboard's global WHERE condition, if any
  let where = '';
  if (onClick.whereTemplate) {
    const whereResult = renderOrError(onClick.whereTemplate, input);
    if (!whereResult.ok) return whereResult;
    where = whereResult.value;
  }

  const params = new URLSearchParams({
    where: encodeURIComponent(where),
    whereLanguage: onClick.whereLanguage ?? 'lucene',
    from: String(dateRange[0].getTime()),
    to: String(dateRange[1].getTime()),
  });

  // shortcut: carried-over selections the destination doesn't declare trigger
  // its "ignored filters" banner; drop them here if that gets noisy.
  const filterRenderResult = renderDashboardFilterTemplates(
    onClick.filters,
    input,
    onClick.includeCurrentFilters ? currentFilters : undefined,
    dashboardFiltersById?.get(dashboardId),
  );
  if (!filterRenderResult.ok) return filterRenderResult;

  if (filterRenderResult.filters.length > 0) {
    params.set('filters', filtersParam(filterRenderResult.filters));
  }

  return { ok: true, url: `/dashboards/${dashboardId}?${params.toString()}` };
}

/**
 * Only absolute http(s) URLs are allowed for external link-outs. This blocks
 * dangerous schemes (e.g. `javascript:`, `data:`, `vbscript:`) that could
 * execute when rendered into an anchor's `href`, and rejects relative URLs
 * that would resolve against the HyperDX origin (those should use the search /
 * dashboard variants instead).
 */
function isAllowedExternalUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return parsed.protocol === 'http:' || parsed.protocol === 'https:';
}

/**
 * Render an OnClickExternal to an absolute external URL, or return an error if
 * rendering fails or the rendered value is not a safe http(s) URL.
 */
export function renderOnClickExternal({
  onClick,
  row,
  ...linkContext
}: {
  onClick: OnClickExternal;
  row: Record<string, unknown>;
} & Partial<LinkContext>): LinkBuildResult {
  const globals = linkContext.dateRange
    ? getLinkTemplateGlobals({
        ...linkContext,
        dateRange: linkContext.dateRange,
      })
    : undefined;
  const rendered = renderOrError(
    onClick.urlTemplate,
    { row, globals },
    { encodeValues: true },
  );
  if (!rendered.ok) return rendered;

  const url = rendered.value.trim();
  if (url === '') {
    return { ok: false, error: 'External link URL is empty' };
  }
  if (!isAllowedExternalUrl(url)) {
    return {
      ok: false,
      error: `External link must be an absolute http(s) URL, got '${url}'`,
    };
  }

  return { ok: true, url };
}

/**
 * Build a one-line, row-independent description of an OnClick action,
 * suitable for a hover hint shown before the user commits to the click.
 *
 * Returns one of four shapes:
 * - `Search <SourceName>` when targeting a known source by ID.
 * - `Open in search` when targeting a source by template, or when the
 *   ID does not resolve to a known source.
 * - `Open dashboard "<Name>"` when targeting a known dashboard by ID.
 * - `Open dashboard` when targeting a dashboard by template, or when
 *   the ID does not resolve to a known dashboard.
 *
 * Template-mode targets resolve a different name per row (the name
 * is itself templated); the generic verb form keeps the hint stable
 * across rows. Per-row scope preview belongs to a separate hint
 * surface and is not the responsibility of this helper.
 */
export function describeOnClick({
  onClick,
  sourceNamesById,
  dashboardNamesById,
}: {
  onClick: OnClick;
  sourceNamesById: Map<string, string>;
  dashboardNamesById: Map<string, string>;
}): string {
  if (onClick.type === 'search') {
    if (onClick.target.mode === 'id') {
      const name = sourceNamesById.get(onClick.target.id);
      if (name) return `Search ${name}`;
    }
    return 'Open in search';
  }
  if (onClick.type === 'dashboard') {
    if (onClick.target.mode === 'id') {
      const name = dashboardNamesById.get(onClick.target.id);
      if (name) return `Open dashboard "${name}"`;
    }
    return 'Open dashboard';
  }
  if (onClick.type === 'external') {
    return 'Open external link';
  }
  // Exhaustiveness check: adding a new OnClickSchema variant must
  // also extend describeOnClick.
  const _exhaustive: never = onClick;
  return _exhaustive;
}

/** Throws if the given OnClick includes a template with invalid syntax */
export function validateOnClickTemplate(onClick: OnClick) {
  if (onClick.type === 'external') {
    validateTemplate(onClick.urlTemplate);
    return;
  }

  if (onClick.target.mode === 'template') {
    validateTemplate(onClick.target.template);
  }

  if (onClick.filters) {
    for (const filter of onClick.filters) {
      validateTemplate(filter.template);
    }
  }

  if (onClick.whereTemplate) {
    validateTemplate(onClick.whereTemplate);
  }
}
