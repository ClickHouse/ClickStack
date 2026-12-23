import { z } from 'zod/v3';

import { validateFormula } from './core/formula';
import {
  DashboardFilterKind,
  filterSupportsAllValue,
  getFilterVariableName,
  hasFilterEffect,
  isFilterBroadcastEnabled,
  isFilterVariableEnabled,
} from './filters';
import {
  getCyclicReferenceVariables,
  getOptionRegexError,
  getOptionRegexPattern,
} from './referenceVariableRegex';
import {
  getConfigReferenceFields,
  getConnectionVariableNames,
  getEmptyDashboardVariables,
  getFilterReferenceFields,
  getReferenceFieldValues,
  getSourceVariableFilters,
  getStringField,
  isSourceVariableAccepted,
  parseVariableReference,
  ReferenceField,
} from './referenceVariables';
import {
  DashboardContainerSchema,
  DashboardFilter,
  DisplayType,
} from './types';
import {
  isFilterSingleSelect,
  validateVariableReferencesInTemplate,
} from './variables';

// Inputs shared by the internal `DashboardSchema` refinement and the
// external API body schema: the validation only depends on the
// containerId/tabId reference shape, not on Builder-vs-RawSql config.
type ContainerForValidation = z.infer<typeof DashboardContainerSchema>;
type TileForValidation = { containerId?: string; tabId?: string };
// Structural for the same reason as the helpers in `./filters`: the internal
// and external filter shapes differ (`source` vs `sourceId`), and only these
// three fields decide variable-name identity.
type FilterForVariableValidation = {
  name: string;
  variableName?: string;
  isVariableEnabled?: boolean;
};
type FilterForModeValidation = {
  name: string;
  isBroadcastEnabled?: boolean;
  isVariableEnabled?: boolean;
};
type FilterForGatingValidation = FilterForModeValidation & {
  variableName?: string;
  appliesToSourceIds?: string[];
  type?: string;
  sourceType?: string;
  where?: string;
  whereLanguage?: string;
  allowAll?: boolean;
  maxSelections?: number;
};

/**
 * Pass 1: container-id uniqueness and per-container tab-id uniqueness.
 *
 * Returns the container-by-id map and a flag indicating whether any
 * duplicate container ids were seen, so callers that intend to do
 * tile-ref resolution next can short-circuit on the duplicate-id case
 * (resolving against a last-write-wins map would mask the duplicate
 * with cascading "unknown containerId" errors).
 *
 * Issues raised:
 * - Duplicate container ids (path `<containersPath>[i].id`).
 * - Duplicate tab ids within a container (path
 *   `<containersPath>[i].tabs[j].id`).
 */
export function validateDashboardContainersStructure(
  containers: ContainerForValidation[],
  ctx: z.RefinementCtx,
  paths?: { containersPath?: (string | number)[] },
): {
  containerById: Map<string, ContainerForValidation>;
  hasDuplicateContainerId: boolean;
} {
  const containersPath = paths?.containersPath ?? ['containers'];

  // The container-by-id map is built INSIDE this pass and is only used
  // by the tile-resolution helper below; building a Map up-front would
  // last-write-win on duplicate ids, masking the duplicate before this
  // loop reports it.
  const containerById = new Map<string, ContainerForValidation>();
  const seenContainerIds = new Set<string>();
  let hasDuplicateContainerId = false;
  containers.forEach((container, containerIdx) => {
    if (seenContainerIds.has(container.id)) {
      hasDuplicateContainerId = true;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Container IDs must be unique: "${container.id}"`,
        path: [...containersPath, containerIdx, 'id'],
      });
    } else {
      seenContainerIds.add(container.id);
      containerById.set(container.id, container);
    }

    if (container.tabs) {
      const seenTabIds = new Set<string>();
      container.tabs.forEach((tab, tabIdx) => {
        if (seenTabIds.has(tab.id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Duplicate tab id "${tab.id}" in container "${container.id}"`,
            path: [...containersPath, containerIdx, 'tabs', tabIdx, 'id'],
          });
        }
        seenTabIds.add(tab.id);
      });
    }
  });

  return { containerById, hasDuplicateContainerId };
}

/**
 * Pass 2: each tile's containerId resolves to a real container, and
 * each tile's tabId resolves to a tab in that container. Caller is
 * responsible for skipping this pass when container ids aren't unique
 * (the structure helper returns `hasDuplicateContainerId` for that
 * reason).
 *
 * Issues raised:
 * - A tile's `containerId` references an unknown container (path
 *   `<tilesPath>[k].containerId`).
 * - A tile's `tabId` is set without `containerId` (path
 *   `<tilesPath>[k].tabId`).
 * - A tile's `tabId` references an unknown tab (path
 *   `<tilesPath>[k].tabId`).
 */
export function validateDashboardTileContainerRefs<T extends TileForValidation>(
  containerById: Map<string, ContainerForValidation>,
  tiles: T[],
  ctx: z.RefinementCtx,
  paths?: { tilesPath?: (string | number)[] },
): void {
  const tilesPath = paths?.tilesPath ?? ['tiles'];

  tiles.forEach((tile, tileIdx) => {
    if (tile.containerId !== undefined) {
      const container = containerById.get(tile.containerId);
      if (!container) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Tile references unknown containerId "${tile.containerId}"`,
          path: [...tilesPath, tileIdx, 'containerId'],
        });
      }
    }

    if (tile.tabId !== undefined) {
      if (tile.containerId === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'tabId requires containerId to be set',
          path: [...tilesPath, tileIdx, 'tabId'],
        });
        return;
      }
      const container = containerById.get(tile.containerId);
      if (!container) return;
      const tab = container.tabs?.find(t => t.id === tile.tabId);
      if (!tab) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Tile references unknown tabId "${tile.tabId}" in container "${tile.containerId}"`,
          path: [...tilesPath, tileIdx, 'tabId'],
        });
      }
    }
  });
}

/**
 * Variable names across a dashboard's filters must each resolve to something and
 * be unique, mirroring the dashboard filter form's own check so the API cannot
 * accept what the UI refuses (`validateVariableName` in `./filters`).
 *
 * Only filters with variables *enabled* participate, in both directions: a
 * disabled filter is neither reported nor treated as taking a name. That
 * matters because a name is derived from the display name when none is stored,
 * so two legitimately identically-named filters on different sources would
 * otherwise collide for users who never turned the feature on. Deliberately
 * independent of the feature flag itself — the check is on stored data, and
 * data that predates the flag can never trip it.
 *
 * Comparison is case-sensitive, matching the form.
 *
 * Issues raised:
 * - A variable-enabled filter with no name and nothing token-safe to derive one
 *   from (path `<filtersPath>[i].variableName`).
 * - A second variable-enabled filter resolving to an already-taken name
 *   (path `<filtersPath>[i].variableName`).
 */
export function validateDashboardFilterVariableNames(
  filters: FilterForVariableValidation[],
  ctx: z.RefinementCtx,
  paths?: { filtersPath?: (string | number)[] },
): void {
  const filtersPath = paths?.filtersPath ?? ['filters'];
  const seen = new Set<string>();

  filters.forEach((filter, filterIdx) => {
    if (!isFilterVariableEnabled(filter)) return;
    const variableName = getFilterVariableName(filter);

    // No explicit name, and the display name yields nothing token-safe to derive
    // one from. Rejected rather than skipped: the filter is variable-*enabled*, so
    // accepting it would persist a variable with no reference any tile could use —
    // and the form refuses the same state via its own required check.
    if (!variableName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Variable name is required for filter "${filter.name}"`,
        path: [...filtersPath, filterIdx, 'variableName'],
      });
      return;
    }

    if (seen.has(variableName)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Variable names must be unique: "${variableName}"`,
        path: [...filtersPath, filterIdx, 'variableName'],
      });
      return;
    }
    seen.add(variableName);
  });
}

/**
 * A filter has to do something with the value it collects: broadcast it as a
 * condition on matching tiles, expose it to tiles as `$variableName`, or both.
 */
export function validateDashboardFilterModes<T extends FilterForModeValidation>(
  filters: T[],
  ctx: z.RefinementCtx,
  paths?: { filtersPath?: (string | number)[] },
): void {
  const filtersPath = paths?.filtersPath ?? ['filters'];

  filters.forEach((filter, filterIdx) => {
    if (hasFilterEffect(filter)) return;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Filter "${filter.name}" must broadcast its value, be available as a variable, or both`,
      path: [...filtersPath, filterIdx, 'isBroadcastEnabled'],
    });
  });
}

/**
 * Validate that the `variableName` and `appliesToSourceIds` fields are only set
 * on filters with the appropriate modes enabled.
 *
 * Issues raised:
 * - `variableName` on a filter that is not variable-enabled (path `<filtersPath>[i].variableName`).
 * - A non-empty `appliesToSourceIds` on a filter that does not broadcast (path `<filtersPath>[i].appliesToSourceIds`).
 * - `where` or `whereLanguage` on a PromQL ad hoc filter, which only SQL ad hoc
 *   filters read (path `<filtersPath>[i].where` / `.whereLanguage`).
 * - `allowAll` on a single-select filter, where "All" isn't offered
 *   (path `<filtersPath>[i].allowAll`).
 */
export function validateDashboardFilterFieldGating<
  T extends FilterForGatingValidation,
>(
  filters: T[],
  ctx: z.RefinementCtx,
  paths?: { filtersPath?: (string | number)[] },
): void {
  const filtersPath = paths?.filtersPath ?? ['filters'];

  filters.forEach((filter, filterIdx) => {
    if (filter.variableName !== undefined && !isFilterVariableEnabled(filter)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Filter "${filter.name}" sets variableName but is not available as a variable; set isVariableEnabled to true or drop variableName`,
        path: [...filtersPath, filterIdx, 'variableName'],
      });
    }

    if (
      filter.appliesToSourceIds !== undefined &&
      filter.appliesToSourceIds.length > 0 &&
      !isFilterBroadcastEnabled(filter)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Filter "${filter.name}" sets appliesToSourceIds but does not broadcast its value; set isBroadcastEnabled to true or drop appliesToSourceIds`,
        path: [...filtersPath, filterIdx, 'appliesToSourceIds'],
      });
    }

    if (filter.type === 'ADHOC' && filter.sourceType === 'promql') {
      const fields = [
        ['where', filter.where],
        ['whereLanguage', filter.whereLanguage],
      ] as const;
      for (const [field, value] of fields) {
        if (value === undefined) continue;
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Filter "${filter.name}" sets ${field}, which only ad hoc filters with sourceType "sql" use; drop ${field}`,
          path: [...filtersPath, filterIdx, field],
        });
      }
    }

    if (filter.allowAll === true && isFilterSingleSelect(filter)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Filter "${filter.name}" sets allowAll but is single-select; drop allowAll or maxSelections`,
        path: [...filtersPath, filterIdx, 'allowAll'],
      });
    }
  });
}

type FilterForAllValueValidation = {
  type: DashboardFilterKind;
  name: string;
  variableName?: string;
  allowAll?: boolean;
  maxSelections?: number;
};

type SavedFilterValueForValidation = {
  type?: string;
  name?: string;
  all?: boolean;
};

/**
 * Rejects an `all: true` saved filter value addressed to a filter that cannot
 * hold one (see `filterSupportsAllValue`). Values for undeclared names are left
 * alone: the dashboard ignores them when it loads.
 *
 * Issues raised:
 * - `all: true` for a filter that doesn't offer "All"
 *   (path `<savedFilterValuesPath>[i].all`).
 */
export function validateDashboardSavedFilterValues(
  filters: FilterForAllValueValidation[],
  savedFilterValues: SavedFilterValueForValidation[],
  ctx: z.RefinementCtx,
  paths?: { savedFilterValuesPath?: (string | number)[] },
): void {
  const savedFilterValuesPath = paths?.savedFilterValuesPath ?? [
    'savedFilterValues',
  ];

  const declaredNames = new Set<string>();
  const allCapableNames = new Set<string>();
  for (const filter of filters) {
    const variableName = getFilterVariableName(filter);
    if (!variableName) continue;
    declaredNames.add(variableName);
    if (filterSupportsAllValue(filter)) allCapableNames.add(variableName);
  }

  savedFilterValues.forEach((value, valueIdx) => {
    if (value.type !== 'variable' || !value.all) return;
    const name = value.name ?? '';
    if (!declaredNames.has(name) || allCapableNames.has(name)) return;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Saved filter value for "${name}" sets all: true, but its filter does not offer "All"; set allowAll on the filter or select specific values`,
      path: [...savedFilterValuesPath, valueIdx, 'all'],
    });
  });
}

type FilterForOptionsValidation = {
  name: string;
  options?: string[];
};

/** Validates uniqueness of options within each filter. */
export function validateDashboardFilterOptionUniqueness<
  T extends FilterForOptionsValidation,
>(
  filters: T[],
  ctx: z.RefinementCtx,
  paths?: { filtersPath?: (string | number)[] },
): void {
  const filtersPath = paths?.filtersPath ?? ['filters'];

  filters.forEach((filter, filterIdx) => {
    if (!filter.options?.length) return;
    const seen = new Set<string>();
    for (const option of filter.options) {
      if (seen.has(option)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Filter "${filter.name}" repeats the option "${option}"; options must be unique`,
          path: [...filtersPath, filterIdx, 'options'],
        });
        return;
      }
      seen.add(option);
    }
  });
}

// Structural because the internal and external chart-config shapes differ
// (internal `seriesReturnType: 'ratio'` vs external `asRatio: true`); only
// these fields decide formula validity. `select` stays loosely typed — a
// string select (search tiles) simply has zero letter-referenceable series.
type ChartConfigForFormulaValidation = {
  displayType?: DisplayType | string;
  select?: unknown;
  formulas?: { expression: string }[];
  asRatio?: boolean;
};

/**
 * Structural validation for a chart config's formulas, mirroring the chart
 * editor's save-time rules (`validateChartForm` in
 * `packages/app/src/components/ChartEditor/utils.ts`) so the API cannot
 * persist a config the editor refuses:
 *
 * - Every formula expression must parse and only reference existing series
 *   (`A` = select[0], ...), via the same `validateFormula` the editor and
 *   the query renderer use.
 * - Formulas are mutually exclusive with the ratio toggle (`asRatio`).
 * - Number charts display a single value, so they support at most one
 *   formula.
 *
 * The source-kind gate deliberately lives with the callers that can see the
 * tile's source (`validateDashboardTiles` in the external API) — this
 * helper only sees the config.
 *
 * Issues raised:
 * - Invalid expression (path `<configPath>.formulas[i].expression`).
 * - `asRatio` combined with formulas (path `<configPath>.formulas`).
 * - More than one formula on a number chart (path `<configPath>.formulas`).
 */
export function validateChartConfigFormulas(
  config: ChartConfigForFormulaValidation,
  ctx: z.RefinementCtx,
  paths?: { configPath?: (string | number)[] },
): void {
  const formulas = config.formulas;
  if (!formulas || formulas.length === 0) return;
  const configPath = paths?.configPath ?? [];

  const seriesCount = Array.isArray(config.select) ? config.select.length : 0;
  formulas.forEach((formula, formulaIdx) => {
    const result = validateFormula(formula.expression ?? '', { seriesCount });
    if (!result.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: result.errors.map(e => e.message).join('; '),
        path: [...configPath, 'formulas', formulaIdx, 'expression'],
      });
    }
  });

  if (config.asRatio) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message:
        'formulas cannot be combined with asRatio; express the ratio as a formula instead (e.g. "A / B")',
      path: [...configPath, 'formulas'],
    });
  }

  if (config.displayType === DisplayType.Number && formulas.length > 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Number charts support a single formula',
      path: [...configPath, 'formulas'],
    });
  }
}

/** The issues a refinement raises, run on its own outside a schema. */
export function collectRefinementIssues(
  refine: (ctx: z.RefinementCtx) => void,
): z.ZodIssue[] {
  const result = z
    .object({})
    .superRefine((_value, ctx) => refine(ctx))
    .safeParse({});
  return result.success ? [] : result.error.issues;
}

type ReferenceTile = { id?: string; config: object };

type ReferenceOccurrence = {
  value: string;
  field: ReferenceField<string>;
  path: (string | number)[];
  /** Same for the same reference in the same field of the same tile or filter. */
  key: string;
};

function getReferenceOccurrences(
  tiles: ReferenceTile[],
  filters: DashboardFilter[],
  tilesPath: (string | number)[],
  filtersPath: (string | number)[],
): ReferenceOccurrence[] {
  const occurrences: ReferenceOccurrence[] = [];
  const add = (
    owner: string,
    object: object,
    fields: ReferenceField<string>[],
    path: (string | number)[],
  ) => {
    for (const field of fields) {
      // A field that now accepts other kinds counts as a new reference
      const fieldKey =
        field.target === 'source'
          ? `${field.key}:${field.acceptedKinds.join(',')}`
          : field.key;
      const value = getStringField(object, field.key);
      const entries =
        value != null
          ? [{ value, path: [...path, field.key] }]
          : getReferenceFieldValues(object, field.key).map((entry, i) => ({
              value: entry,
              path: [...path, field.key, i],
            }));
      for (const entry of entries) {
        if (parseVariableReference(entry.value) == null) continue;
        occurrences.push({
          ...entry,
          field,
          key: JSON.stringify([owner, fieldKey, entry.value]),
        });
      }
    }
  };

  tiles.forEach((tile, tileIdx) =>
    add(
      `tile:${tile.id ?? tileIdx}`,
      tile.config,
      getConfigReferenceFields(tile.config),
      [...tilesPath, tileIdx, 'config'],
    ),
  );
  filters.forEach((filter, filterIdx) =>
    add(`filter:${filter.id}`, filter, getFilterReferenceFields(filter), [
      ...filtersPath,
      filterIdx,
    ]),
  );
  return occurrences;
}

/**
 * Every reference variable reference must name a variable of the right type
 * on the dashboard: `$name` in a source field names a data source variable
 * offering at least one kind the field accepts; `$name` in a connection field
 * names a connection variable. The fields are those of
 * `getConfigReferenceFields` and `getFilterReferenceFields`.
 *
 * With `existing`, the stored dashboard an update applies to, only references
 * the update adds are checked. A filter edit can then leave stored tiles and
 * filters with references it no longer satisfies, which the dashboard shows
 * as errors when it's viewed.
 *
 * Data source and connection variable regexes are always checked for syntax,
 * safety and cycles. The variables they reference are only checked for
 * regexes the update adds or changes, as with other references.
 *
 * Issues raised:
 * - An unknown variable, or one of the wrong type (path `<tilesPath>[i].config.<field>` or `<filtersPath>[i].<field>[j]`).
 * - A data source variable offering no kind the field accepts (same paths).
 * - A regex that can't compile (path `<filtersPath>[i].optionsFilter.pattern`).
 * - A data source or connection variable depending on itself through its
 *   connection or regex (path `<filtersPath>[i].optionsFilter.pattern`).
 */
export function validateDashboardVariableReferences(
  tiles: ReferenceTile[],
  filters: DashboardFilter[],
  ctx: z.RefinementCtx,
  options?: {
    tilesPath?: (string | number)[];
    filtersPath?: (string | number)[];
    existing?: { tiles: ReferenceTile[]; filters: DashboardFilter[] };
  },
): void {
  const tilesPath = options?.tilesPath ?? ['tiles'];
  const filtersPath = options?.filtersPath ?? ['filters'];
  const kindsByName = new Map(
    getSourceVariableFilters(filters).map(({ filter, name }) => [
      name,
      filter.allowedSourceKinds,
    ]),
  );
  const connectionVariableNames = new Set(getConnectionVariableNames(filters));
  const existingKeys = new Set(
    options?.existing
      ? getReferenceOccurrences(
          options.existing.tiles,
          options.existing.filters,
          tilesPath,
          filtersPath,
        ).map(({ key }) => key)
      : [],
  );

  const occurrences = getReferenceOccurrences(
    tiles,
    filters,
    tilesPath,
    filtersPath,
  );
  for (const { value, field, path, key } of occurrences) {
    if (existingKeys.has(key)) continue;
    const name = parseVariableReference(value);
    if (name == null) continue;
    if (field.target === 'connection') {
      if (connectionVariableNames.has(name)) continue;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `"${value}" does not name a connection variable on this dashboard`,
        path,
      });
      continue;
    }
    const kinds = kindsByName.get(name);
    if (kinds == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `"${value}" does not name a data source variable on this dashboard`,
        path,
      });
      continue;
    }
    if (
      !isSourceVariableAccepted(
        { allowedSourceKinds: kinds },
        field.acceptedKinds,
      )
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Data source variable "${value}" offers no kind of source that can be used here`,
        path,
      });
    }
  }

  validateReferenceVariableRegexes(
    filters,
    ctx,
    filtersPath,
    options?.existing?.filters,
  );
}

function validateReferenceVariableRegexes(
  filters: DashboardFilter[],
  ctx: z.RefinementCtx,
  filtersPath: (string | number)[],
  existingFilters: DashboardFilter[] | undefined,
): void {
  const variables = getEmptyDashboardVariables(filters);
  const storedRegexById = new Map(
    (existingFilters ?? []).flatMap(filter => {
      const pattern =
        'optionsFilter' in filter ? getOptionRegexPattern(filter) : undefined;
      return pattern ? [[filter.id, pattern]] : [];
    }),
  );
  filters.forEach((filter, filterIdx) => {
    if (filter.type !== 'DATA_SOURCE' && filter.type !== 'CONNECTION') return;
    const pattern = getOptionRegexPattern(filter);
    if (!pattern) return;
    const path = [...filtersPath, filterIdx, 'optionsFilter', 'pattern'];
    const error = getOptionRegexError(pattern);
    if (error != null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Filter "${filter.name}" has an invalid regex: ${error}`,
        path,
      });
      return;
    }
    // A stored regex can be left reading a variable an update deleted or
    // renamed; the dashboard flags it when viewed.
    if (storedRegexById.get(filter.id) === pattern) return;
    // An unknown name would be matched as literal text, so nothing would match
    const { errors, warnings } = validateVariableReferencesInTemplate(
      pattern,
      variables,
      { subject: `The regex of filter "${filter.name}"`, language: 'regex' },
    );
    for (const message of [...errors, ...warnings]) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message, path });
    }
  });

  for (const { filter, name } of getCyclicReferenceVariables(filters)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Variable "$${name}" depends on its own selection through its connection or regex, or the variables they read`,
      path: [...filtersPath, filters.indexOf(filter), 'optionsFilter'],
    });
  }
}

/**
 * `validateDashboardVariableReferences` outside a schema, for handlers that
 * check a merged update against the stored dashboard, passed as `existing`.
 * Returns the issues as `path: message` joined by `; `, or null.
 */
export function getVariableReferenceError(
  tiles: ReferenceTile[] = [],
  filters: DashboardFilter[] = [],
  existing?: { tiles?: ReferenceTile[]; filters?: DashboardFilter[] },
): string | null {
  const issues = collectRefinementIssues(ctx =>
    validateDashboardVariableReferences(tiles, filters, ctx, {
      existing: existing && {
        tiles: existing.tiles ?? [],
        filters: existing.filters ?? [],
      },
    }),
  );
  if (issues.length === 0) return null;
  return issues
    .map(issue => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
}
