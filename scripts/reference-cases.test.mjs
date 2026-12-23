import { expect, it } from 'vitest';
import {
  bunCases,
  missingCases,
  playwrightCases,
  readManifest,
} from './reference-cases.mjs';

const group = {
  id: 'A05',
  runner: 'vitest',
  file: 'a.test.ts',
  cases: ['first', 'suite > second'],
};

it('lists concrete cases for every task from A01 to A06', () => {
  const manifest = readManifest();
  expect([...new Set(manifest.map(({ id }) => id))]).toEqual([
    'A01',
    'A02',
    'A03',
    'A04',
    'A05',
    'A06',
  ]);
  for (const { cases, file } of manifest) {
    expect(cases.length, file).toBeGreaterThan(0);
    expect(new Set(cases).size, file).toBe(cases.length);
    expect(cases.join(), file).not.toContain('%s');
  }
});

it('reports a case that is gone, skipped or in another file', () => {
  const found = (...vitest) => missingCases([group], { vitest });
  expect(found('a.test.ts > first', 'a.test.ts > suite > second')).toEqual([]);
  expect(found('a.test.ts > first', 'b.test.ts > suite > second')).toEqual([
    'A05: missing or skipped: a.test.ts > suite > second',
  ]);
  expect(found()).toHaveLength(2);
});

it('rejects a group without cases, also when its runner is left out', () => {
  expect(missingCases([{ ...group, cases: [] }], {})).toEqual([
    'A05: a.test.ts lists no cases',
  ]);
  expect(missingCases([group], {})).toEqual([]);
});

it('leaves skipped Bun cases out of a report', () => {
  const xml = `
    <testsuites><testsuite name="s\\a.test.ts">
      <testcase name="runs &amp; &quot;quotes&quot;" classname="" file="s\\a.test.ts" />
      <testcase name="fails" classname="suite" file="s\\a.test.ts">
        <failure />
      </testcase>
      <testcase name="skipped" classname="" file="s\\a.test.ts">
        <skipped />
      </testcase>
      <testcase name="todo" classname="" file="s\\a.test.ts">
        <skipped message="TODO" />
      </testcase>
    </testsuite></testsuites>`;
  expect(bunCases(xml)).toEqual([
    's/a.test.ts > runs & "quotes"',
    's/a.test.ts > suite > fails',
  ]);
});

it('leaves skipped Playwright cases out of a listing', () => {
  const spec = (title, expectedStatus) => ({
    title,
    file: 'a.spec.ts',
    tests: [{ expectedStatus }],
  });
  const report = {
    suites: [
      {
        title: 'a.spec.ts',
        specs: [spec('runs', 'passed'), spec('fixme', 'skipped')],
        suites: [{ title: 'group', specs: [spec('nested', 'passed')] }],
      },
    ],
  };
  expect(playwrightCases(report, 'e2e-offline')).toEqual([
    'e2e-offline/a.spec.ts > runs',
    'e2e-offline/a.spec.ts > group > nested',
  ]);
});
