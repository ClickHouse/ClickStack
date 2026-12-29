import { ChartVariable } from '@hyperdx/common-utils/dist/types';

import { buildRegexVariableCompletions } from '@/components/SQLEditor/variableCompletions';

const ENV: ChartVariable = { name: 'env', values: ['prod.us'] };

const SOURCE: ChartVariable = {
  name: 'src',
  values: [],
  reference: {
    noun: 'data source',
    hasSelection: true,
    fields: {
      '': { type: 'identifier', parts: ['default', 'logs'] },
      table: { type: 'identifier', parts: ['logs'] },
      name: { type: 'text', text: 'Demo Logs' },
      id: { type: 'text', text: 's1' },
    },
  },
};

const infoText = (variables: ChartVariable[], label: string) => {
  const { info } =
    buildRegexVariableCompletions(variables).find(c => c.label === label) ?? {};
  if (typeof info !== 'function') return info;
  const rendered = info();
  return rendered instanceof HTMLElement ? rendered.textContent : undefined;
};

describe('buildRegexVariableCompletions', () => {
  it('offers nothing without variables', () => {
    expect(buildRegexVariableCompletions(undefined)).toEqual([]);
    expect(buildRegexVariableCompletions([])).toEqual([]);
  });

  it("offers a value variable's regex forms, with no SQL formats or macros", () => {
    expect(buildRegexVariableCompletions([ENV]).map(c => c.label)).toEqual([
      '$env',
      '${env}',
      '${env:regex}',
      '${env:csv}',
    ]);
  });

  it('previews each form as the regex would expand it', () => {
    expect(infoText([ENV], '$env')).toContain('Expands to: prod\\.us');
    expect(infoText([ENV], '${env:csv}')).toContain('Expands to: prod.us');
  });

  it("offers only a data source variable's text fields", () => {
    const labels = buildRegexVariableCompletions([SOURCE]).map(c => c.label);
    expect(labels).toEqual(['${src.name}', '${src.id}']);
    expect(infoText([SOURCE], '${src.name}')).toContain(
      'Expands to: Demo Logs',
    );
  });
});
