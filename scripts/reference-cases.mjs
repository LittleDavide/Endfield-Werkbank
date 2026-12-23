// Fails when a Phase A reference case did not run and pass. A runner stays
// green when a case is gone or skips itself, so this reads the results of the
// run, not the list of tests. The cases are listed in reference-cases.json.
//
//   node scripts/reference-cases.mjs --vitest <json> [--filter <path> ...]
//   node scripts/reference-cases.mjs --cli <junit xml>
//   node scripts/reference-cases.mjs --offline <playwright json>
import { readFileSync, realpathSync } from 'node:fs';
import { relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

// In the project folder, because Bun does not create a missing folder for a
// report and still exits with 0.
export const reports = {
  vitest: '.reference-vitest.json',
  cli: '.reference-cli.xml',
  offline: '.reference-offline.json',
};

export const readManifest = () =>
  JSON.parse(
    readFileSync(new URL('./reference-cases.json', import.meta.url), 'utf8'),
  );

const caseName = (file, name) => `${file.replaceAll('\\', '/')} > ${name}`;

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (text) =>
  text.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, entity) =>
    entity[0] === '#'
      ? String.fromCodePoint(Number('0' + entity.slice(1)))
      : entities[entity.toLowerCase()],
  );

/** The passed cases of a Bun JUnit report. */
export function bunCases(xml) {
  const found = [];
  const testcase = /<testcase\s([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const [, attributes, body = ''] of xml.matchAll(testcase)) {
    if (/<(skipped|failure|error)\b/.test(body)) continue;
    const attribute = (key) =>
      unescapeXml(
        attributes.match(new RegExp(`(?:^|\\s)${key}="([^"]*)"`))?.[1] ?? '',
      );
    const suite = attribute('classname');
    const name = attribute('name');
    found.push(
      caseName(attribute('file'), suite ? `${suite} > ${name}` : name),
    );
  }
  return found;
}

/**
 * The passed cases of a Vitest JSON report. An `it.fails` case counts as passed
 * when it failed as expected.
 */
export function vitestCases(report, root = process.cwd()) {
  return report.testResults.flatMap((file) =>
    file.assertionResults
      .filter((result) => result.status === 'passed')
      .map((result) =>
        caseName(
          relative(root, file.name),
          [...result.ancestorTitles, result.title].join(' > '),
        ),
      ),
  );
}

/**
 * The passed cases of a Playwright JSON report. No reference case is an expected
 * failure here, so `test.fail` does not count.
 */
export function playwrightCases(report, directory) {
  const found = [];
  const visit = (suite, titles) => {
    for (const spec of suite.specs ?? [])
      if (
        spec.tests.some(
          (test) =>
            test.expectedStatus === 'passed' &&
            (test.status === 'expected' || test.status === 'flaky'),
        )
      )
        found.push(
          caseName(
            `${directory}/${spec.file}`,
            [...titles, spec.title].join(' > '),
          ),
        );
    for (const inner of suite.suites ?? [])
      visit(inner, [...titles, inner.title]);
  };
  // The outermost suite is the file itself.
  for (const file of report.suites) visit(file, []);
  return found;
}

/** The groups a run of this runner had to execute. No filter means all. */
export function requiredGroups(manifest, runner, filters = []) {
  return manifest.filter(
    (group) =>
      group.runner === runner &&
      (!filters.length ||
        filters.some((filter) => group.file.includes(filter))),
  );
}

export function missingCases(groups, found) {
  const passed = new Set(found);
  return groups.flatMap(({ id, file, cases }) => {
    if (!cases.length) return [`${id}: ${file} lists no cases`];
    return cases
      .map((name) => caseName(file, name))
      .filter((name) => !passed.has(name))
      .map((name) => `${id}: did not run and pass: ${name}`);
  });
}

const readers = {
  vitest: ['vitest', (text) => vitestCases(JSON.parse(text))],
  cli: ['bun', bunCases],
  offline: [
    'playwright',
    (text) => playwrightCases(JSON.parse(text), 'e2e-offline'),
  ],
};

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const { values } = parseArgs({
    options: {
      vitest: { type: 'string' },
      cli: { type: 'string' },
      offline: { type: 'string' },
      filter: { type: 'string', multiple: true },
    },
  });
  const manifest = readManifest();
  const given = Object.keys(readers).filter((key) => values[key]);
  if (!given.length) throw new Error('Name the report of at least one run.');
  const problems = given.flatMap((key) => {
    const [runner, read] = readers[key];
    const groups = requiredGroups(
      manifest,
      runner,
      runner === 'vitest' ? values.filter : [],
    );
    for (const { id, file, cases } of groups)
      console.log(`${id} ${runner}: ${cases.length} cases in ${file}`);
    return missingCases(groups, read(readFileSync(values[key], 'utf8')));
  });
  if (problems.length) {
    console.error(`\n${problems.join('\n')}`);
    process.exitCode = 1;
  }
}
