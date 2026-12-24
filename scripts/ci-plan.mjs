// Selects the CI checks for a change, runs them and judges the job results.
// The build is not part of the selection: it runs in every triggered CI run.
//
//   node scripts/ci-plan.mjs select        (EVENT, PR_BASE, PUSH_BEFORE, ...)
//   node scripts/ci-plan.mjs run code      (SELECTION)
//   node scripts/ci-plan.mjs run browser   (SELECTION)
//   node scripts/ci-plan.mjs gate          (NEEDS)
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, realpathSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { reports } from './reference-cases.mjs';

const everything = {
  types: true,
  vitest: ['all'],
  cli: true,
  acceptance: true,
  browser: 'full',
  offline: true,
  compose: true,
};
/** Everything that ends up in the built web app. */
const webApp = {
  types: true,
  vitest: ['apps/web'],
  browser: 'full',
  offline: true,
  compose: true,
};
const api = {
  types: true,
  vitest: ['apps/api'],
  browser: 'catalog',
  compose: true,
};

// The first matching rule wins. A path without a rule selects everything.
// ci-plan.test.mjs compares these rules with the actual imports.
const rules = [
  [/^(README|AGENTS|CLAUDE|DOT)\.md$|^docs\/.*\.md$/, 'documentation', {}],
  // Like the root manifest, so the app rules below must not narrow it.
  [/^apps\/(api|web)\/package\.json$/, 'workspace manifest', everything],
  [
    // calculator.test.ts also runs the CLI, as a child process.
    /^scripts\/factory-proposal\.ts$/,
    'factory CLI',
    {
      types: true,
      cli: true,
      vitest: ['packages/engine/sim/calculator.test.ts'],
    },
  ],
  [
    /^scripts\/factory-proposal\.cli\.test\.ts$|^packages\/engine\/data\/fixtures\/factory-cli\//,
    'factory CLI contract',
    { types: true, cli: true },
  ],
  [
    /^scripts\/wuling-calculator-acceptance(\.test)?\.ts$/,
    'Wuling calculator acceptance',
    { types: true, acceptance: true },
  ],
  [
    /^e2e-offline\/|^config\/playwright\.offline\.config\.ts$/,
    'offline package test',
    { types: true, offline: true },
  ],
  [
    /^e2e\/|^config\/playwright\.config\.ts$/,
    'browser test',
    { types: true, browser: 'full' },
  ],
  [
    /^(Dockerfile|compose\.yaml|\.dockerignore)$/,
    'container setup',
    { compose: true },
  ],
  [
    /^apps\/api\/compose-smoke\.ts$/,
    'Compose smoke test',
    { types: true, compose: true },
  ],
  [
    /^apps\/api\/.*\.test\.ts$/,
    'API test',
    { types: true, vitest: api.vitest },
  ],
  [
    /^apps\/web\/(.*\.test\.ts$|tests\/)/,
    'web test',
    { types: true, vitest: webApp.vitest },
  ],
  [
    /^packages\/.*\.test\.ts$/,
    'engine test',
    { types: true, vitest: ['packages'] },
  ],
  [
    // Not part of the container image, see .dockerignore.
    /^apps\/api\/(operator\/|selection\.json$)/,
    'catalog operator',
    { types: true, vitest: api.vitest },
  ],
  [
    // Web tests load the pack import as well.
    /^apps\/api\/import\//,
    'pack import',
    { ...api, vitest: ['apps/api', 'apps/web'] },
  ],
  [/^apps\/api\//, 'catalog API', api],
  [/^apps\/web\/|^data\/names\/|^reference\/game\//, 'web app', webApp],
  [
    /^data\/overrides\//,
    'import overrides',
    { types: true, vitest: ['apps/api', 'apps/web'] },
  ],
  [
    /^(packages\/|data\/(packs|planning)\/|data\/modeler-build-limits\.json$)/,
    'shared engine or data',
    everything,
  ],
];

export function ruleFor(path) {
  const [, label, needs] = rules.find(([pattern]) => pattern.test(path)) ?? [
    null,
    'no narrower rule (CI, configuration or unknown path)',
    everything,
  ];
  return { label, needs };
}

function combine(needs) {
  const any = (key) => needs.some((need) => need[key]);
  const types = any('types');
  let vitest = [...new Set(needs.flatMap((need) => need.vitest ?? []))].sort();
  if (vitest.includes('all')) vitest = ['all'];
  else {
    if (vitest.includes('packages'))
      vitest = vitest.filter((path) => !path.startsWith('packages/'));
    // The tests that keep these rules and the Turbo inputs true run with
    // every code change.
    if (types)
      vitest.push('scripts/ci-plan.test.mjs', 'scripts/turbo-tasks.test.mjs');
  }
  return {
    types,
    vitest,
    cli: any('cli'),
    acceptance: any('acceptance'),
    browser: needs.some((need) => need.browser === 'full')
      ? 'full'
      : needs.some((need) => need.browser)
        ? 'catalog'
        : 'none',
    offline: any('offline'),
    compose: any('compose'),
  };
}

/**
 * `changes` lists both sides of renames and every deleted file. It is null when
 * the diff is unknown, with the cause in `unclear`.
 */
export function selectChecks({
  event,
  draft = false,
  release = false,
  cosmetic = false,
  changes = null,
  unclear = 'the diff is unknown',
}) {
  const reasons = [];
  const result = (needs, extra) => {
    const selection = {
      tests: true,
      ...combine(needs),
      package: false,
      ...extra,
    };
    return { selection, reasons };
  };

  if (release) {
    reasons.push('release: every check and the release archive');
    return result([everything], { package: true });
  }
  if (event === 'pull_request' && draft) {
    reasons.push('draft: build only, tests run on "Ready for review"');
    return result([], { tests: false });
  }
  if (event !== 'pull_request' && event !== 'push') {
    reasons.push(`${event}: every check`);
    return result([everything]);
  }
  if (!changes?.length) {
    reasons.push(`every check, ${changes ? 'the diff is empty' : unclear}`);
    return result([everything]);
  }

  const needs = changes.map((path) => {
    const rule = ruleFor(path);
    reasons.push(`${path}: ${rule.label}`);
    return rule.needs;
  });
  const chosen = result(needs);
  const { selection } = chosen;
  if (event === 'pull_request' && cosmetic) {
    reasons.push('cosmetic change: full code check, no Chromium');
    Object.assign(selection, {
      types: true,
      vitest: ['all'],
      cli: true,
      acceptance: true,
      browser: 'none',
      offline: false,
    });
  }
  return chosen;
}

const sha = /^[0-9a-f]{40}$/;

/** The whole change of a pull request or push, or why it cannot be known. */
export function readChanges({ event, prBase, pushBefore, cwd }) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  const base = event === 'pull_request' ? prBase : pushBefore;
  if (!sha.test(base ?? '') || /^0+$/.test(base))
    return { changes: null, unclear: 'the event names no base commit' };
  try {
    // The pull request checkout is a merge commit on top of the base.
    if (event === 'pull_request') {
      if (git('rev-parse', '--verify', 'HEAD^1').trim() !== base)
        return { changes: null, unclear: 'the base moved after the event' };
    } else git('merge-base', '--is-ancestor', base, 'HEAD');
    const paths = git(
      'diff',
      '--name-only',
      '--no-renames',
      '-z',
      base,
      'HEAD',
      '--',
    );
    return { base, changes: paths.split('\0').filter(Boolean) };
  } catch {
    return { changes: null, unclear: 'the base is not part of this history' };
  }
}

/** The commands of the job `code` or `browser`, in order. */
export function commands(selection, job) {
  const list = [];
  if (job === 'code') {
    list.push(['bun', 'run', 'format:check']);
    if (selection.types)
      list.push(['bun', 'run', 'typecheck'], ['bun', 'run', 'lint']);
    const filters = selection.vitest.filter((path) => path !== 'all');
    if (selection.vitest.length)
      list.push([
        'bun',
        'run',
        'test',
        ...filters,
        '--reporter=default',
        '--reporter=./scripts/reference-reporter.mjs',
      ]);
    if (selection.acceptance)
      list.push([
        'bun',
        'test',
        'scripts/wuling-calculator-acceptance.test.ts',
      ]);
    if (selection.cli)
      list.push([
        'bun',
        'run',
        'test:cli',
        '--reporter=junit',
        `--reporter-outfile=${reports.cli}`,
      ]);
    if (selection.types)
      list.push([
        'node',
        'scripts/reference-cases.mjs',
        '--vitest',
        reports.vitest,
        ...filters.flatMap((filter) => ['--filter', filter]),
        ...(selection.cli ? ['--cli', reports.cli] : []),
      ]);
  } else if (job === 'browser') {
    const spec = { full: [], catalog: ['catalog'] };
    if (selection.browser !== 'none')
      list.push([
        'bun',
        'run',
        'e2e',
        '--reporter=list',
        ...spec[selection.browser].map((name) => `e2e/${name}.spec.ts`),
      ]);
    if (selection.offline)
      // The build job already made dist/, so this does not build again.
      list.push(
        [
          'bun',
          'x',
          'playwright',
          'test',
          '--config',
          'config/playwright.offline.config.ts',
        ],
        ['node', 'scripts/reference-cases.mjs', '--offline', reports.offline],
      );
  }
  return list;
}

/** The problems that keep "Checks (Chromium)" from passing. */
export function gate(needs) {
  let selection;
  try {
    selection = JSON.parse(needs.select.outputs.selection);
  } catch {
    return ['select: no readable selection'];
  }
  const flags = ['tests', 'offline', 'compose', 'package'];
  if (
    flags.some((flag) => typeof selection?.[flag] !== 'boolean') ||
    !['none', 'catalog', 'full'].includes(selection.browser)
  )
    return ['select: the selection is incomplete'];
  if (!selection.tests) return ['select: a build-only run cannot pass'];

  const required = {
    select: true,
    build: true,
    code: true,
    browser: selection.browser !== 'none' || selection.offline,
    compose: selection.compose,
    package: selection.package,
  };
  return [...new Set([...Object.keys(required), ...Object.keys(needs)])]
    .map((job) => {
      const expected = (required[job] ?? true) ? 'success' : 'skipped';
      const actual = needs[job]?.result ?? 'missing';
      return actual === expected
        ? null
        : `${job}: expected ${expected}, got ${actual}`;
    })
    .filter(Boolean);
}

async function main([mode, job]) {
  const env = process.env;
  if (mode === 'select') {
    const event = env.EVENT;
    const diff = readChanges({
      event,
      prBase: env.PR_BASE,
      pushBefore: env.PUSH_BEFORE,
    });
    let cosmetic = false;
    if (env.COSMETIC_PR === 'true' && diff.changes?.length) {
      // Needs TypeScript, which the workflow installs only for these branches.
      const { isCosmeticDiff } = await import('./ci-cosmetic.mjs');
      cosmetic = isCosmeticDiff(diff.base);
    }
    const { selection, reasons } = selectChecks({
      event,
      draft: env.DRAFT === 'true',
      release: env.RELEASE_BUNDLE === 'true',
      cosmetic,
      ...diff,
    });
    console.log(reasons.join('\n'));
    console.log('\nSelected, in addition to the build:');
    console.log(JSON.stringify(selection, null, 2));
    if (env.GITHUB_OUTPUT)
      appendFileSync(
        env.GITHUB_OUTPUT,
        [
          `selection=${JSON.stringify(selection)}`,
          ...['tests', 'browser', 'offline', 'compose'].map(
            (key) => `${key}=${selection[key]}`,
          ),
          '',
        ].join('\n'),
      );
  } else if (mode === 'run') {
    const list = commands(JSON.parse(env.SELECTION), job);
    if (!list.length) throw new Error(`Nothing to run for the job ${job}`);
    // Never judge the report of an earlier run.
    for (const report of Object.values(reports))
      rmSync(report, { force: true });
    const failed = [];
    // Run every group, so one failure does not hide the next.
    for (const [program, ...args] of list) {
      const line = [program, ...args].join(' ');
      console.log(`\n$ ${line}`);
      if (spawnSync(program, args, { stdio: 'inherit' }).status !== 0)
        failed.push(line);
    }
    if (failed.length) {
      console.error(`\nFailed:\n${failed.join('\n')}`);
      process.exitCode = 1;
    }
  } else if (mode === 'gate') {
    const problems = gate(JSON.parse(env.NEEDS));
    console.log(problems.join('\n') || 'Build and selected checks passed.');
    if (problems.length) process.exitCode = 1;
  } else throw new Error(`Unknown mode: ${mode}`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
)
  await main(process.argv.slice(2));
