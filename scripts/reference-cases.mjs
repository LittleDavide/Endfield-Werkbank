// Fails when a Phase A reference case did not run and pass. A runner stays
// green when a case is gone, skips itself or is newly marked as an expected
// failure, so this reads the results of the run, not the list of tests. The
// cases are listed in reference-cases.json.
//
//   node scripts/reference-cases.mjs --vitest <json> [--filter <path> ...]
//   node scripts/reference-cases.mjs --cli <junit xml>
//   node scripts/reference-cases.mjs --offline <playwright json>
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

// In the project folder, because Bun does not create a missing folder for a
// report and still exits with 0.
export const reports = {
  vitest: '.reference-vitest.json',
  cli: '.reference-cli.xml',
  offline: '.reference-offline.json',
};

const runners = ['vitest', 'bun', 'playwright'];
const runnerOf = (file) => {
  if (file.startsWith('e2e-offline/')) return 'playwright';
  return file.endsWith('.cli.test.ts') ? 'bun' : 'vitest';
};
const inProject = (file) => new URL(`../${file}`, import.meta.url);

/**
 * What is wrong with the list itself. A group that no run asks for would
 * otherwise drop out of the check in silence.
 */
export function manifestProblems(manifest) {
  if (!Array.isArray(manifest) || !manifest.length)
    return ['the list has no groups'];
  const files = new Set();
  const isNames = (list) =>
    Array.isArray(list) &&
    list.every((name) => typeof name === 'string' && name) &&
    new Set(list).size === list.length;
  return manifest.flatMap((group, index) => {
    const { id, runner, file, cases, expectedFailures, ...unknown } = group;
    const problems = Object.keys(unknown).map((key) => `unknown field ${key}`);
    if (!/^A\d{2}$/.test(id)) problems.push(`invalid id ${id}`);
    if (!runners.includes(runner)) problems.push(`unknown runner ${runner}`);
    if (typeof file !== 'string' || !existsSync(inProject(file)))
      problems.push('the file does not exist');
    else if (runners.includes(runner) && runnerOf(file) !== runner)
      problems.push(`${runner} does not run this file`);
    if (files.has(file)) problems.push('the file is listed twice');
    files.add(file);
    if (!isNames(cases) || !cases.length)
      problems.push('cases must be a list of different names');
    if (
      expectedFailures !== undefined &&
      !(
        runner === 'vitest' &&
        isNames(expectedFailures) &&
        expectedFailures.every((name) => cases?.includes(name))
      )
    )
      problems.push('expectedFailures must name Vitest cases of the group');
    return problems.map(
      (problem) => `group ${index + 1} (${file}): ${problem}`,
    );
  });
}

export function readManifest() {
  const manifest = JSON.parse(
    readFileSync(new URL('./reference-cases.json', import.meta.url), 'utf8'),
  );
  const problems = manifestProblems(manifest);
  if (problems.length)
    throw new Error(`reference-cases.json:\n${problems.join('\n')}`);
  return manifest;
}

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

const asExpectedFailure = (name) => `${name} [expected failure]`;

/**
 * The passed cases of a report of reference-reporter.mjs. An `it.fails` case
 * passes when it failed, and is marked so the list can tell it apart.
 */
export function vitestCases(results) {
  return results
    .filter((result) => result.state === 'passed')
    .map(({ file, name, expectedFailure }) => {
      const found = caseName(file, name);
      return expectedFailure ? asExpectedFailure(found) : found;
    });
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
  return groups.flatMap(({ id, file, cases, expectedFailures = [] }) => {
    if (!cases.length) return [`${id}: ${file} lists no cases`];
    return cases.flatMap((name) => {
      const plain = caseName(file, name);
      const marked = asExpectedFailure(plain);
      const fails = expectedFailures.includes(name);
      if (passed.has(fails ? marked : plain)) return [];
      if (passed.has(fails ? plain : marked))
        return fails
          ? [`${id}: no longer an expected failure: ${plain}`]
          : [`${id}: newly marked as an expected failure: ${plain}`];
      return [`${id}: did not run and pass: ${plain}`];
    });
  });
}

/** Bun reports a `test.failing` case like any other passed one. */
export function bunExpectedFailures(
  groups,
  read = (file) => readFileSync(inProject(file), 'utf8'),
) {
  return groups
    .filter(({ file }) => /\.failing\b/.test(read(file)))
    .map(({ id, file }) => `${id}: ${file} must not use test.failing`);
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
    return [
      ...(runner === 'bun' ? bunExpectedFailures(groups) : []),
      ...missingCases(groups, read(readFileSync(values[key], 'utf8'))),
    ];
  });
  if (problems.length) {
    console.error(`\n${problems.join('\n')}`);
    process.exitCode = 1;
  }
}
