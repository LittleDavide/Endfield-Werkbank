import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bunCases,
  bunExpectedFailures,
  manifestProblems,
  missingCases,
  playwrightCases,
  readManifest,
  reports,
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

it('tells an expected failure from an ordinary pass', () => {
  const diagnostic = { ...group, expectedFailures: ['first'] };
  const file = 'apps/web/a.test.ts';
  const report = (first, second) =>
    vitestCases(
      [
        ['first', first],
        ['suite > second', second],
      ].map(([name, expectedFailure]) => ({
        file,
        name,
        state: 'passed',
        expectedFailure,
      })),
    );
  expect(missingCases([diagnostic], report(true, false))).toEqual([]);
  expect(missingCases([diagnostic], report(false, true))).toEqual([
    `A05: no longer an expected failure: ${file} > first`,
    `A05: newly marked as an expected failure: ${file} > suite > second`,
  ]);
});

it('expects a failure only for the two known A05 gaps', () => {
  const marked = readManifest().flatMap((entry) =>
    (entry.expectedFailures ?? []).map((name) => `${entry.id}: ${name}`),
  );
  expect(marked).toEqual([
    'A05: does not compile the dock behind the third core bus port (#66)',
    'A05: does not compile the forge above the regional limit (#66)',
  ]);
});

const real = {
  id: 'A02',
  runner: 'vitest',
  file: 'apps/web/tests/bundled.test.ts',
  cases: ['bundles'],
};

it.each([
  [{ runner: 'vittest' }, 'unknown runner vittest'],
  [{ runner: 'bun' }, 'bun does not run this file'],
  [{ runner: 'playwright' }, 'playwright does not run this file'],
  [{ file: 'apps/web/tests/bundeld.test.ts' }, 'the file does not exist'],
  [{ id: 'A2' }, 'invalid id A2'],
  [{ expectedFailure: ['bundles'] }, 'unknown field expectedFailure'],
  [{ cases: [] }, 'cases must be a list of different names'],
  [
    { cases: ['bundles', 'bundles'] },
    'cases must be a list of different names',
  ],
  [
    { expectedFailures: ['other'] },
    'expectedFailures must name Vitest cases of the group',
  ],
])('rejects a group with %o', (change, problem) => {
  expect(manifestProblems([real])).toEqual([]);
  expect(manifestProblems([{ ...real, ...change }]).join('\n')).toContain(
    problem,
  );
});

it('rejects an empty list and a file listed twice', () => {
  expect(manifestProblems([])).toEqual(['the list has no groups']);
  expect(manifestProblems([real, real])).toEqual([
    `group 2 (${real.file}): the file is listed twice`,
  ]);
});

it('rejects test.failing in a Bun reference file', () => {
  const cli = [{ id: 'A03', file: 'a.cli.test.ts' }];
  expect(bunExpectedFailures(cli, () => "test('a', run);")).toEqual([]);
  expect(bunExpectedFailures(cli, () => "test.failing('a', run);")).toEqual([
    'A03: a.cli.test.ts must not use test.failing',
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
  const reporter = resolve('scripts/reference-reporter.mjs');
  let folder;
  const run = (...args) =>
    spawnSync('bun', ['x', ...args], { encoding: 'utf8' });
  const write = (file, content) => writeFileSync(join(folder, file), content);
  const read = (file) => JSON.parse(readFileSync(join(folder, file), 'utf8'));
  beforeAll(() => {
    mkdirSync('.cache', { recursive: true });
    folder = mkdtempSync(join('.cache', 'reference-probe-'));
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it('judges a real Vitest run', () => {
    write('vitest.config.mjs', 'export default {};\n');
    write(
      'probe.test.ts',
      `import { describe, expect, it } from 'vitest';
it('runs', () => {});
describe('suite', () => it('nested', () => {}));
it('skips at runtime', (context) => context.skip());
it.skip('skips', () => {});
it.todo('is open');
it.fails('fails as expected', () => expect(1).toBe(2));
it.fails('passes unexpectedly', () => {});
`,
    );
    spawnSync('bun', ['x', 'vitest', 'run', `--reporter=${reporter}`], {
      cwd: folder,
      encoding: 'utf8',
    });
    const found = vitestCases(read(reports.vitest));
    const judge = (cases, expectedFailures) =>
      missingCases(
        [{ id: 'probe', file: 'probe.test.ts', cases, expectedFailures }],
        found,
      );
    expect(judge(['runs', 'suite > nested'])).toEqual([]);
    expect(judge(['fails as expected'], ['fails as expected'])).toEqual([]);
    expect(judge(['fails as expected'])).toEqual([
      'probe: newly marked as an expected failure: probe.test.ts > fails as expected',
    ]);
    expect(
      judge(['skips at runtime', 'skips', 'is open', 'passes unexpectedly']),
    ).toHaveLength(4);
  }, 60_000);

  it('fails for a misspelled runner and for a skipped case', () => {
    // A copy of the check with its own list, run like the real one.
    mkdirSync(join(folder, 'scripts'));
    copyFileSync(
      'scripts/reference-cases.mjs',
      join(folder, 'scripts/reference-cases.mjs'),
    );
    write('listed.test.ts', '');
    const guard = (runner, state) => {
      write(
        'scripts/reference-cases.json',
        JSON.stringify([
          { id: 'A02', runner, file: 'listed.test.ts', cases: ['runs'] },
        ]),
      );
      write(
        'results.json',
        JSON.stringify([{ file: 'listed.test.ts', name: 'runs', state }]),
      );
      return spawnSync(
        'node',
        ['scripts/reference-cases.mjs', '--vitest', 'results.json'],
        { cwd: folder, encoding: 'utf8' },
      );
    };
    expect(guard('vitest', 'passed').status).toBe(0);
    const skipped = guard('vitest', 'skipped');
    expect(skipped.status).toBe(1);
    expect(skipped.stderr).toContain('did not run and pass');
    const misspelled = guard('vittest', 'skipped');
    expect(misspelled.status).toBe(1);
    expect(misspelled.stderr).toContain('unknown runner vittest');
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
