import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bunCases,
  missingCases,
  playwrightCases,
  readManifest,
  requiredGroups,
  vitestCases,
} from './reference-cases.mjs';

const group = {
  id: 'A05',
  runner: 'vitest',
  file: 'apps/web/a.test.ts',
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

it('reports a case that did not pass or ran in another file', () => {
  const found = (...names) => missingCases([group], names);
  expect(
    found('apps/web/a.test.ts > first', 'apps/web/a.test.ts > suite > second'),
  ).toEqual([]);
  expect(
    found('apps/web/a.test.ts > first', 'b.test.ts > suite > second'),
  ).toEqual(['A05: did not run and pass: apps/web/a.test.ts > suite > second']);
  expect(found()).toHaveLength(2);
});

it('rejects a group without cases', () => {
  expect(missingCases([{ ...group, cases: [] }], [])).toEqual([
    'A05: apps/web/a.test.ts lists no cases',
  ]);
});

it('requires the groups of the selected files only', () => {
  const required = (...args) => requiredGroups([group], ...args).length;
  expect(required('vitest')).toBe(1);
  expect(required('vitest', ['apps/web', 'scripts/x.test.mjs'])).toBe(1);
  expect(required('vitest', ['apps/api'])).toBe(0);
  expect(required('bun')).toBe(0);
});

it('takes only the passed cases of a Bun report', () => {
  const xml = `
    <testsuites><testsuite name="s\\a.test.ts">
      <testcase name="runs &amp; &quot;quotes&quot;" classname="" file="s\\a.test.ts" />
      <testcase name="nested" classname="suite" file="s\\a.test.ts"></testcase>
      <testcase name="fails" classname="" file="s\\a.test.ts">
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
    's/a.test.ts > suite > nested',
  ]);
});

// Real runs, so a runner upgrade that changes its report shows up here. A skip
// at runtime leaves the list of tests unchanged, so only the results tell.
describe('the reports of a real run', () => {
  let folder;
  const run = (...args) =>
    spawnSync('bun', ['x', ...args], { encoding: 'utf8' });
  const write = (file, content) => writeFileSync(join(folder, file), content);
  const read = (file) => JSON.parse(readFileSync(join(folder, file), 'utf8'));
  const probe = (found, file, names) =>
    missingCases([{ id: 'probe', file, cases: names }], found);

  beforeAll(() => {
    mkdirSync('.cache', { recursive: true });
    folder = mkdtempSync(join('.cache', 'reference-probe-'));
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it('does not count a Vitest case that skips itself', () => {
    write('vitest.config.mjs', 'export default {};\n');
    write(
      'probe.test.ts',
      `import { expect, it } from 'vitest';
it('runs', () => {});
it('skips at runtime', (context) => context.skip());
it.skip('skips', () => {});
it.todo('is open');
it.fails('fails as expected', () => expect(1).toBe(2));
it.fails('passes unexpectedly', () => {});
`,
    );
    run(
      'vitest',
      'run',
      '--root',
      folder,
      // Relative to the root, unlike the Playwright config below.
      '--config',
      'vitest.config.mjs',
      '--reporter=json',
      '--outputFile.json=vitest.json',
    );
    const file = relative(process.cwd(), join(folder, 'probe.test.ts'));
    const found = vitestCases(read('vitest.json'));
    expect(found).toHaveLength(2);
    expect(probe(found, file.replaceAll('\\', '/'), ['runs'])).toEqual([]);
    expect(found.join()).toContain('fails as expected');
    expect(
      probe(found, file.replaceAll('\\', '/'), ['skips at runtime']),
    ).toHaveLength(1);
  }, 60_000);

  it('does not count a Playwright case that skips itself', () => {
    write(
      'playwright.config.mjs',
      `export default {
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: 'output',
  reporter: [['json', { outputFile: 'playwright.json' }]],
};
`,
    );
    write(
      'probe.spec.ts',
      `import { expect, test } from '@playwright/test';
test('runs', () => {});
test('skips at runtime', () => test.skip(true, 'probe'));
test('is marked fixme at runtime', () => test.fixme(true, 'probe'));
test.skip('skips', () => {});
test('is expected to fail', () => {
  test.fail();
  expect(1).toBe(2);
});
test.describe('group', () => test('nested', () => {}));
`,
    );
    run(
      'playwright',
      'test',
      '--config',
      join(folder, 'playwright.config.mjs'),
    );
    expect(playwrightCases(read('playwright.json'), 'e2e-offline')).toEqual([
      'e2e-offline/probe.spec.ts > runs',
      'e2e-offline/probe.spec.ts > group > nested',
    ]);
  }, 60_000);
});
