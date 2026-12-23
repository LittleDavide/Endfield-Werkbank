// Fails when a Phase A reference case is gone or skipped. A runner alone stays
// green without it. The cases are listed in reference-cases.json.
//
//   node scripts/reference-cases.mjs                      all three runners
//   node scripts/reference-cases.mjs --cli-report <xml>   reuse a CLI run
//   node scripts/reference-cases.mjs --no-cli             CLI not selected
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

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

/** The cases of a Bun JUnit report that ran or failed, not the skipped ones. */
export function bunCases(xml) {
  const found = [];
  const testcase = /<testcase\s([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const [, attributes, body = ''] of xml.matchAll(testcase)) {
    if (body.includes('<skipped')) continue;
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

/** The cases of Playwright's JSON listing that are not skipped. */
export function playwrightCases(report, directory) {
  const found = [];
  const visit = (suite, titles) => {
    for (const spec of suite.specs ?? [])
      if (spec.tests.some((test) => test.expectedStatus !== 'skipped'))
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

/** `found` lists the cases per runner. A runner left out is not judged. */
export function missingCases(manifest, found) {
  return manifest.flatMap(({ id, runner, file, cases }) => {
    if (!cases.length) return [`${id}: ${file} lists no cases`];
    if (!found[runner]) return [];
    const present = new Set(found[runner]);
    return cases
      .map((name) => caseName(file, name))
      .filter((name) => !present.has(name))
      .map((name) => `${id}: missing or skipped: ${name}`);
  });
}

function bun(args, options) {
  return execFileSync('bun', args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    ...options,
  });
}

export function discover({ cliReport, cli = true } = {}) {
  const manifest = readManifest();
  const files = (runner) =>
    manifest
      .filter((group) => group.runner === runner)
      .map((group) => group.file);
  const temporary = mkdtempSync(join(tmpdir(), 'reference-cases-'));
  try {
    const listed = join(temporary, 'vitest.json');
    // Static parsing would not expand it.each, so collect the real cases.
    bun([
      'x',
      'vitest',
      'list',
      ...files('vitest'),
      '--no-staticParse',
      `--json=${listed}`,
    ]);
    const found = {
      vitest: JSON.parse(readFileSync(listed, 'utf8')).map((test) =>
        caseName(relative(process.cwd(), resolve(test.file)), test.name),
      ),
      playwright: playwrightCases(
        JSON.parse(
          bun([
            'x',
            'playwright',
            'test',
            '--config',
            'config/playwright.offline.config.ts',
            '--list',
            '--reporter=json',
          ]),
        ),
        'e2e-offline',
      ),
    };
    if (cli) {
      let report = cliReport;
      if (!report) {
        report = join(temporary, 'cli.xml');
        bun(
          [
            'test',
            ...files('bun'),
            '--reporter=junit',
            `--reporter-outfile=${report}`,
          ],
          { stdio: 'inherit' },
        );
      }
      found.bun = bunCases(readFileSync(report, 'utf8'));
    }
    return found;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const args = process.argv.slice(2);
  const report = args.indexOf('--cli-report');
  const manifest = readManifest();
  const found = discover({
    cli: !args.includes('--no-cli'),
    cliReport: report < 0 ? undefined : args[report + 1],
  });
  const problems = missingCases(manifest, found);
  for (const { id, runner, file, cases } of manifest)
    console.log(
      `${id} ${runner}: ${cases.length} cases in ${file}` +
        (found[runner] ? '' : ' (not selected)'),
    );
  if (problems.length) {
    console.error(`\n${problems.join('\n')}`);
    process.exitCode = 1;
  }
}
