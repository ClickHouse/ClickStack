import type { ChartVariable, DashboardFilter } from '@/types';
import {
  ALL_SELECTION,
  expandAllSelections,
  getAllOptionsLoopErrors,
  isAllSelection,
  selectionHasValue,
} from '@/variableSelection';

describe('isAllSelection', () => {
  it('holds only for the "all" marker', () => {
    expect(isAllSelection(ALL_SELECTION)).toBe(true);
    expect(isAllSelection(['a'])).toBe(false);
    expect(isAllSelection([])).toBe(false);
    expect(isAllSelection(undefined)).toBe(false);
  });
});

describe('selectionHasValue', () => {
  it('holds for "all" and for a non-empty list', () => {
    expect(selectionHasValue(ALL_SELECTION)).toBe(true);
    expect(selectionHasValue(['a'])).toBe(true);
  });

  it('treats an empty list like no selection', () => {
    expect(selectionHasValue([])).toBe(false);
    expect(selectionHasValue(undefined)).toBe(false);
  });
});

describe('expandAllSelections', () => {
  const env: ChartVariable = { name: 'env', values: [], all: true };
  const region: ChartVariable = { name: 'region', values: ['eu'] };

  it('fills an "all" variable with its sorted options', () => {
    expect(
      expandAllSelections(
        [env, region],
        new Map([
          ['env', ['staging', 'prod']],
          ['region', ['us', 'eu']],
        ]),
      ),
    ).toEqual([
      { name: 'env', values: ['prod', 'staging'], all: true },
      region,
    ]);
  });

  it('leaves an "all" variable empty until its options are known', () => {
    expect(expandAllSelections([env], new Map())).toEqual([env]);
  });

  it('does not mutate the options it was given', () => {
    const options = ['staging', 'prod'];
    expandAllSelections([env], new Map([['env', options]]));
    expect(options).toEqual(['staging', 'prod']);
  });
});

describe('getAllOptionsLoopErrors', () => {
  const sqlFilter = (
    name: string,
    sqlTemplate: string,
    allowAll = true,
  ): DashboardFilter => ({
    id: name,
    type: 'SQL_QUERY',
    name,
    variableName: name.toLowerCase(),
    connection: 'conn-1',
    sqlTemplate,
    allowAll,
    isBroadcastEnabled: false,
    isVariableEnabled: true,
  });
  const loopMessage =
    'Cloud and Tier reference each other in their options queries, which "All" doesn\'t support. Remove one of the references.';

  it('disables filters that reference each other, and those that depend on them', () => {
    const cloud = sqlFilter('Cloud', 'SELECT c WHERE $__filter(t, $tier)');
    const tier = sqlFilter('Tier', 'SELECT t WHERE $__filter(c, $cloud)');
    const region = sqlFilter('Region', 'SELECT r WHERE $__filter(c, $cloud)');
    const env = sqlFilter('Env', 'SELECT e');

    const errors = getAllOptionsLoopErrors([cloud, tier, region, env]);

    expect(errors.get(cloud)).toBe(loopMessage);
    expect(errors.get(tier)).toBe(loopMessage);
    expect(errors.get(region)).toBe(loopMessage);
    expect(errors.has(env)).toBe(false);
  });

  it('counts a loop through any reference and any filter type', () => {
    const cloud = sqlFilter(
      'Cloud',
      'SELECT c WHERE $__conditionalAll(t IN ($tier), $tier)',
    );
    const tier: DashboardFilter = {
      id: 'Tier',
      type: 'QUERY_EXPRESSION',
      name: 'Tier',
      variableName: 'tier',
      expression: 'Tier',
      source: 'logs',
      where: 'Cloud IN ($cloud)',
      whereLanguage: 'sql',
      isBroadcastEnabled: false,
      isVariableEnabled: true,
    };

    expect(getAllOptionsLoopErrors([cloud, tier]).get(tier)).toBe(loopMessage);
  });

  it('disables a filter whose query references its own variable', () => {
    const region = sqlFilter('Region', 'SELECT r WHERE $__filter(r, $region)');

    expect(getAllOptionsLoopErrors([region]).get(region)).toBe(
      'Region\'s options query references its own variable, which "All" doesn\'t support. Remove that reference.',
    );
  });

  it('leaves loops without "All" alone', () => {
    const cloud = sqlFilter(
      'Cloud',
      'SELECT c WHERE $__filter(t, $tier)',
      false,
    );
    const tier = sqlFilter(
      'Tier',
      'SELECT t WHERE $__filter(c, $cloud)',
      false,
    );

    expect(getAllOptionsLoopErrors([cloud, tier]).size).toBe(0);
  });
});
