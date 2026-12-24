import { EditorState } from '@codemirror/state';

import {
  complete,
  type,
} from '@/components/SQLEditor/__tests__/sqlCompletionHarness';
import { valueAtCursor } from '@/components/SQLEditor/sqlCursor';
import { clickhouseSql } from '@/utils/codeMirror';

const SERVICES = {
  name: 'ServiceName',
  values: ['frontend', 'checkout', "o'brien"],
};
const POD = {
  name: 'ResourceAttributes.k8s.pod.name',
  values: ['api-1', 'web-2'],
};

function valueAt(input: string) {
  const pos = input.indexOf('|');
  const state = EditorState.create({
    doc: input.replace('|', ''),
    extensions: clickhouseSql(),
  });
  return valueAtCursor(state, pos);
}

describe('valueAtCursor', () => {
  it.each([
    ["ServiceName = '|", 'ServiceName'],
    ["ServiceName = 'fro|", 'ServiceName'],
    ["ServiceName = 'fro|nt'", 'ServiceName'],
    ['ServiceName = |', 'ServiceName'],
    ['ServiceName=|', 'ServiceName'],
    ["ServiceName != '|", 'ServiceName'],
    ["ServiceName <> '|", 'ServiceName'],
    ["ServiceName == '|", 'ServiceName'],
    ["ServiceName IN ('|", 'ServiceName'],
    ["ServiceName NOT IN ('a', 'b''c', '|", 'ServiceName'],
    ['ServiceName IN (|', 'ServiceName'],
    ["x = 1 AND `ServiceName` = '|", 'ServiceName'],
    [
      "ResourceAttributes['k8s.pod.name'] = '|",
      'ResourceAttributes.k8s.pod.name',
    ],
    ["LogAttributes['it''s'] = '|", "LogAttributes.it's"],
    ["Payload.user.id = '|", 'Payload.user.id'],
  ])('%s → %s', (input, name) => {
    expect(valueAt(input)?.name).toBe(name);
  });

  it.each([
    "ServiceName = 'a' |",
    "ServiceName = 'a'|",
    'ServiceName = fro|',
    'ServiceName = 1|',
    "lower(ServiceName) = '|",
    "ResourceAttributes['k8s|",
    "-- ServiceName = '|",
    "ServiceName '|",
    "ServiceName = 'a' AND '|",
    'ServiceName = |x',
    // A LIKE operand is a pattern, not a value.
    "ServiceName LIKE '%fr|",
    "ServiceName not ilike '|",
  ])('none in %s', input => {
    expect(valueAt(input)).toBeNull();
  });

  it('covers the whole value, closed or not', () => {
    expect(valueAt("ServiceName = 'fro|nt' AND x")).toMatchObject({
      from: 14,
      to: 21,
    });
    expect(valueAt("ServiceName = 'fro|nt AND x")).toMatchObject({
      from: 14,
      to: 20,
    });
  });
});

describe('SQL value completion', () => {
  it('offers the values once a quote is typed, and accepts one', async () => {
    const t = await type('ServiceName = |', "'fr", { values: SERVICES });
    expect(t.labels).toEqual(["'frontend'"]);
    expect(t.accept()).toBe("ServiceName = 'frontend'|");
  });

  it('offers them right after the operator', async () => {
    const c = await complete('ServiceName = |', undefined, SERVICES);
    expect(c.labels).toEqual(["'frontend'", "'checkout'", "'o\\'brien'"]);
    expect(c.accept("'o\\'brien'")).toBe("ServiceName = 'o\\'brien'|");
  });

  it('replaces the whole value when editing inside it', async () => {
    const c = await complete(
      "ServiceName = 'che|ck' AND x",
      undefined,
      SERVICES,
    );
    expect(c.accept()).toBe("ServiceName = 'checkout'| AND x");
  });

  it('completes the next value in an IN list', async () => {
    const c = await complete(
      "ServiceName IN ('frontend', 'c|",
      undefined,
      SERVICES,
    );
    expect(c.accept()).toBe("ServiceName IN ('frontend', 'checkout'|");
  });

  it('completes a Map key value', async () => {
    const t = await type("ResourceAttributes['k8s.pod.name'] = |", "'w", {
      values: POD,
    });
    expect(t.accept()).toBe("ResourceAttributes['k8s.pod.name'] = 'web-2'|");
  });

  it('offers nothing from another column', async () => {
    const t = await type('SeverityText = |', "'fr", { values: SERVICES });
    expect(t.labels).toEqual([]);
  });

  it('leaves identifier completion alone outside a comparison', async () => {
    const t = await type('|', 'Servi', { values: SERVICES });
    expect(t.labels[0]).toBe('ServiceName');
  });
});

describe('SQL value ranking', () => {
  const VALUES = {
    name: 'ServiceName',
    values: ['api-server', 'frontend-proxy', 'frontend', 'my-front'],
  };
  it.each([
    ["ServiceName = 'front|", ["'frontend-proxy'", "'frontend'", "'my-front'"]],
    ["ServiceName = 'frontend|", ["'frontend'", "'frontend-proxy'"]],
    ["ServiceName = 'FRONT|", ["'frontend-proxy'", "'frontend'", "'my-front'"]],
    ["ServiceName = 'xyz|", []],
  ])('%s', async (input, labels) => {
    const c = await complete(input, undefined, VALUES);
    expect(c.labels).toEqual(labels);
  });

  it('narrows as the user keeps typing', async () => {
    const t = await type('ServiceName = |', "'fro", { values: VALUES });
    expect(t.steps.map(s => s.labels.length)).toEqual([4, 3, 3, 3]);
  });
});

describe('SQL value completion edge cases', () => {
  const S = { name: 'ServiceName', values: ['frontend', 'checkout', 'a\\b'] };
  const longList = Array.from({ length: 30 }, (_, i) => `'svc-${i}'`).join(
    ', ',
  );

  it.each([
    ['ServiceName =\n  |', "ServiceName =\n  'frontend'|"],
    [
      "ServiceName IN ('frontend',\n  'che|",
      "ServiceName IN ('frontend',\n  'checkout'|",
    ],
    ["ServiceName\n  != 'ch|", "ServiceName\n  != 'checkout'|"],
    [
      `ServiceName IN (${longList}, 'ch|`,
      `ServiceName IN (${longList}, 'checkout'|`,
    ],
    // An unfinished value isn't "closed" by the next literal's opening quote.
    [
      "ServiceName = 'ch| AND SeverityText = 'error'",
      "ServiceName = 'checkout'| AND SeverityText = 'error'",
    ],
    [
      "ServiceName IN ('fro|, 'checkout')",
      "ServiceName IN ('frontend'|, 'checkout')",
    ],
    // A typed backslash escaped the auto-closed quote.
    ["ServiceName = 'a\\|'", "ServiceName = 'a\\\\b'|"],
    [
      'ServiceName = | AND SeverityText = 1',
      "ServiceName = 'frontend'| AND SeverityText = 1",
    ],
    ['"ServiceName" = \'ch|', '"ServiceName" = \'checkout\'|'],
    ["ServiceName::String = 'ch|", "ServiceName::String = 'checkout'|"],
  ])('%j', async (input, result) => {
    const c = await complete(input, undefined, S);
    expect(c.accept()).toBe(result);
  });

  it.each([
    "ServiceName =| 'frontend'",
    'ServiceName = |$svc',
    "ServiceName IN (|'frontend')",
    'ServiceName = |(SELECT 1)',
    "ServiceName >= 'fr|",
    "Body = 'x ServiceName = |'",
  ])('offers no values in %j', async input => {
    const c = await complete(input, undefined, S);
    expect(c.labels.filter(l => l.startsWith("'"))).toEqual([]);
  });

  it('completes a dashboard variable typed in the value', async () => {
    const c = await complete("ServiceName = '$sv|'", undefined, S);
    expect(c.accept('$svc')).toBe("ServiceName = '$svc|'");
  });

  it('matches % as text outside LIKE', async () => {
    const values = { name: 'ServiceName', values: ['1000', '100% cpu'] };
    const c = await complete("ServiceName = '100%|'", undefined, values);
    expect(c.labels).toEqual(["'100% cpu'"]);
  });

  it('leaves a LIKE pattern alone on Enter', async () => {
    const t = await type('ServiceName ILIKE |', "'%fro%", { values: S });
    expect(t.labels).toEqual([]);
    expect(t.accept()).toBe("ServiceName ILIKE '%fro%|'");
  });

  it('ranks a match after a non-ASCII letter as a substring', async () => {
    // `ñ` is a letter, so `or` in `señor` doesn't start a word.
    const values = { name: 'ServiceName', values: ['nor-way', 'señor'] };
    const c = await complete("ServiceName = 'or|", undefined, values);
    expect(c.labels).toEqual(["'nor-way'", "'señor'"]);
  });

  it('offers nothing after a cast followed by a space', async () => {
    const c = await complete('Body:: Bo|');
    expect(c.labels).toEqual([]);
  });
});
