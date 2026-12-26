import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands, gate, readChanges, selectChecks } from './ci-plan.mjs';
import { readManifest, reports, requiredGroups } from './reference-cases.mjs';

const pr = (changes, options) =>
  selectChecks({ event: 'pull_request', changes, ...options }).selection;
const push = (changes, options) =>
  selectChecks({ event: 'push', changes, ...options }).selection;
const guards = ['scripts/ci-plan.test.mjs', 'scripts/turbo-tasks.test.mjs'];
const full = {
  tests: true,
  types: true,
  vitest: ['all'],
  cli: true,
  acceptance: true,
  browser: 'full',
  offline: true,
  compose: true,
  package: false,
};
const formatOnly = {
  tests: true,
  types: false,
  vitest: [],
  cli: false,
  acceptance: false,
  browser: 'none',
  offline: false,
  compose: false,
  package: false,
};
const web = {
  ...full,
  vitest: ['apps/web', ...guards],
  cli: false,
  acceptance: false,
};
const cliContract = 'scripts/factory-proposal.cli.test.ts';
const cli = {
  ...formatOnly,
  types: true,
  vitest: [cliContract, ...guards],
  cli: true,
};

/** The `needs` context of the final job. */
const needs = (selection, results) => {
  const jobs = {
    select: 'success',
    build: 'success',
    code: 'success',
    browser: 'success',
    compose: 'success',
    package: 'skipped',
    ...results,
  };
  return Object.fromEntries(
    Object.entries(jobs).map(([job, result]) => [
      job,
      {
        result,
        outputs:
          job === 'select' ? { selection: JSON.stringify(selection) } : {},
      },
    ]),
  );
};

describe('selection', () => {
  it.each([
    'README.md',
    'AGENTS.md',
    'CLAUDE.md',
    'DOT.md',
    'docs/DEVELOPMENT.md',
    'docs/project/CURRENT-STATE.md',
  ])('only formats and builds for %s', (path) => {
    expect(pr([path])).toEqual(formatOnly);
    expect(push([path])).toEqual(formatOnly);
  });

  it('checks only the contract for an isolated CLI change', () => {
    expect(pr(['scripts/factory-proposal.cli.test.ts'])).toEqual(cli);
    expect(
      pr(['packages/engine/data/fixtures/factory-cli/ferrium.json']),
    ).toEqual(cli);
    // An engine test runs the CLI as a child process.
    expect(pr(['scripts/factory-proposal.ts'])).toEqual({
      ...cli,
      vitest: [
        'packages/engine/sim/calculator.test.ts',
        cliContract,
        ...guards,
      ],
    });
  });

  it('checks the web app for an isolated web change', () => {
    expect(pr(['apps/web/editor/editor.ts'])).toEqual(web);
    expect(pr(['apps/web/ui/App.tsx'])).toEqual(web);
    expect(pr(['data/names/core.items.json'])).toEqual(web);
    expect(pr(['reference/game/manifest.json'])).toEqual(web);
  });

  it.each([
    'packages/engine/sim/calculator.ts',
    'packages/engine/domain/geometry.ts',
    'data/packs/wuling.json',
    'data/planning/gas-fields.json',
    'data/modeler-build-limits.json',
  ])('includes every caller of %s', (path) => {
    expect(pr([path])).toEqual(full);
  });

  it.each([
    '.github/workflows/ci.yml',
    'scripts/ci-plan.mjs',
    'scripts/reference-cases.json',
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    '.node-version',
    'apps/api/package.json',
    'apps/web/package.json',
    'packages/engine/package.json',
    'vite.config.ts',
    'tsconfig.json',
    'LICENSE',
    'data/README.md',
    'somewhere/new.txt',
  ])('runs everything for %s', (path) => {
    expect(pr([path])).toEqual(full);
  });

  it('limits container, API and test changes to their checks', () => {
    expect(pr(['Dockerfile'])).toEqual({ ...formatOnly, compose: true });
    expect(pr(['compose.yaml'])).toEqual({ ...formatOnly, compose: true });
    expect(pr(['apps/api/database.ts'])).toEqual({
      ...formatOnly,
      types: true,
      vitest: ['apps/api', ...guards],
      browser: 'catalog',
      compose: true,
    });
    expect(pr(['apps/api/full.test.ts'])).toEqual({
      ...formatOnly,
      types: true,
      vitest: ['apps/api', ...guards],
    });
    expect(pr(['e2e-offline/start.spec.ts'])).toEqual({
      ...formatOnly,
      types: true,
      vitest: [...guards],
      offline: true,
    });
  });

  it('combines mixed changes without repeating a run', () => {
    expect(
      pr([
        'scripts/factory-proposal.ts',
        'apps/api/database.ts',
        'apps/web/ui/App.tsx',
        'packages/engine/sim/depot.test.ts',
      ]),
    ).toEqual({
      ...full,
      vitest: ['apps/api', 'apps/web', 'packages', cliContract, ...guards],
      acceptance: false,
    });
  });

  it('does not let an added Markdown file displace a code test', () => {
    const path = 'apps/web/ui/App.tsx';
    expect(pr(['docs/SPEC.md', path, 'README.md'])).toEqual(pr([path]));
  });

  it('keeps the old path of a rename and of a deletion', () => {
    // git diff --no-renames lists a rename as a deletion and an addition.
    expect(pr(['docs/moved.md', 'apps/web/ui/App.tsx'])).toEqual(web);
    expect(pr(['packages/engine/sim/depot.ts', 'docs/depot.md'])).toEqual(full);
  });

  it.each([null, []])('runs everything for the diff %s', (changes) => {
    expect(pr(changes)).toEqual(full);
    expect(push(changes)).toEqual(full);
  });

  it('only builds drafts and tests once ready for review', () => {
    const changes = ['packages/engine/sim/calculator.ts'];
    expect(pr(changes, { draft: true })).toEqual({
      ...formatOnly,
      tests: false,
    });
    expect(pr(changes, { draft: false })).toEqual(full);
  });

  it.each([
    'README.md',
    'Dockerfile',
    'apps/api/startup.ts',
    'apps/web/ui/App.tsx',
    'packages/engine/sim/calculator.ts',
    '.github/workflows/ci.yml',
    'unknown.bin',
  ])('selects the same for a push as for a pull request with %s', (path) => {
    // Nothing proves that a pushed commit was tested in a pull request.
    expect(push([path])).toEqual(pr([path]));
  });

  it.each([
    ['Dockerfile', ['compose']],
    ['apps/api/startup.ts', ['browser', 'compose']],
    ['.github/workflows/ci.yml', ['browser', 'compose']],
    ['unknown.bin', ['browser', 'compose']],
  ])('requires the affected jobs of a push that changes %s', (path, jobs) => {
    const selection = push([path]);
    const results = Object.fromEntries(
      ['browser', 'compose'].map((job) => [
        job,
        jobs.includes(job) ? 'success' : 'skipped',
      ]),
    );
    expect(gate(needs(selection, results))).toEqual([]);
    for (const job of jobs)
      expect(gate(needs(selection, { ...results, [job]: 'skipped' }))).toEqual([
        `${job}: expected success, got skipped`,
      ]);
  });

  it('runs every check for a manual run and packages a release', () => {
    expect(selectChecks({ event: 'workflow_dispatch' }).selection).toEqual(
      full,
    );
    expect(
      selectChecks({ event: 'workflow_dispatch', release: true }).selection,
    ).toEqual({ ...full, package: true });
  });

  it('keeps the Chromium exception and the full code check for cosmetics', () => {
    expect(pr(['apps/web/ui/app.css'], { cosmetic: true })).toEqual({
      ...full,
      browser: 'none',
      offline: false,
    });
  });

  it('gives a reason for every changed path', () => {
    expect(
      selectChecks({
        event: 'pull_request',
        changes: ['README.md', 'new.bin'],
      }).reasons,
    ).toEqual([
      'README.md: documentation',
      'new.bin: no narrower rule (CI, configuration or unknown path)',
    ]);
  });
});

describe('the diff', () => {
  let cwd;
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=ci', '-c', 'user.email=ci@example.invalid', ...args],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
  const commit = (files) => {
    for (const [path, content] of Object.entries(files)) {
      if (content === null) rmSync(join(cwd, path));
      else {
        mkdirSync(dirname(join(cwd, path)), { recursive: true });
        writeFileSync(join(cwd, path), content);
      }
    }
    git('add', '-A');
    git('commit', '-q', '-m', 'change');
    return git('rev-parse', 'HEAD');
  };
  const commits = {};

  beforeAll(() => {
    cwd = mkdtempSync(join(tmpdir(), 'ci-plan-'));
    git('init', '-q', '-b', 'main');
    commits.base = commit({ 'old/name.ts': 'same\n', 'gone.ts': 'x\n' });
    commits.first = commit({ 'old/name.ts': null, 'docs/name.md': 'same\n' });
    commits.head = commit({ 'gone.ts': null });
  });
  afterAll(() => rmSync(cwd, { recursive: true, force: true }));

  it('lists a push of several commits with both sides of a rename', () => {
    expect(
      readChanges({ event: 'push', pushBefore: commits.base, cwd }).changes,
    ).toEqual(['docs/name.md', 'gone.ts', 'old/name.ts']);
  });

  it('takes a pull request only against the first parent', () => {
    const event = 'pull_request';
    expect(readChanges({ event, prBase: commits.first, cwd }).changes).toEqual([
      'gone.ts',
    ]);
    expect(readChanges({ event, prBase: commits.base, cwd })).toEqual({
      changes: null,
      unclear: 'the base moved after the event',
    });
  });

  it('needs a run for every push, the next one only sees its own range', () => {
    const image = commit({ Dockerfile: 'FROM none\n' });
    commit({ 'README.md': 'text\n' });
    const selected = (pushBefore) =>
      push(readChanges({ event: 'push', pushBefore, cwd }).changes).compose;
    // With the run of the image change replaced, nothing would check it.
    expect(selected(image)).toBe(false);
    expect(selected(commits.head)).toBe(true);
    git('reset', '-q', '--hard', commits.head);
  });

  it.each([undefined, '', '0'.repeat(40), 'f'.repeat(40), 'main'])(
    'reports the base %s as unclear',
    (base) => {
      for (const event of ['push', 'pull_request'])
        expect(
          readChanges({ event, prBase: base, pushBefore: base, cwd }).changes,
        ).toBeNull();
    },
  );
});

describe('commands', () => {
  const lines = (selection, job) =>
    commands(selection, job).map((command) => command.join(' '));

  it('runs every step of the local complete command in CI', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
    expect([...lines(full, 'code'), 'bun run build'].join(' && ')).toBe(
      scripts.check,
    );
  });

  it('writes the reports where no folder is missing', () => {
    // Bun would skip the report of a fresh checkout and still exit with 0.
    expect(Object.values(reports).map((path) => dirname(path))).toEqual([
      '.',
      '.',
      '.',
    ]);
  });

  it.each(readManifest())(
    'runs and judges $id for a change to $file',
    ({ id, runner, file }) => {
      const selection = pr([file]);
      const all = [...lines(selection, 'code'), ...lines(selection, 'browser')];
      const judged = all.filter((line) =>
        line.startsWith('node scripts/reference-cases.mjs'),
      );
      const flag = { vitest: 'vitest', bun: 'cli', playwright: 'offline' };
      expect(judged.join(' ')).toContain(`--${flag[runner]} `);
      if (runner !== 'vitest') return;
      const filters = selection.vitest.filter((path) => path !== 'all');
      expect(
        requiredGroups(readManifest(), runner, filters).map(
          (group) => group.id,
        ),
      ).toContain(id);
    },
  );

  it('lets the offline config write the report that is judged', () => {
    expect(
      readFileSync('config/playwright.offline.config.ts', 'utf8'),
    ).toContain(`outputFile: '../${reports.offline}'`);
  });

  it('judges the offline cases after the local offline command', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(scripts['e2e:offline']).toContain(
      `&& node scripts/reference-cases.mjs --offline ${reports.offline}`,
    );
  });

  it('only formats for documentation', () => {
    expect(lines(formatOnly, 'code')).toEqual(['bun run format:check']);
    expect(lines(formatOnly, 'browser')).toEqual([]);
  });

  it('passes the selected tests to the runners and to the check', () => {
    const reporters =
      '--reporter=default --reporter=./scripts/reference-reporter.mjs';
    expect(lines(web, 'code')).toContain(
      `bun run test apps/web ${guards.join(' ')} ${reporters}`,
    );
    expect(lines(web, 'code')).toContain(
      `node scripts/reference-cases.mjs --vitest ${reports.vitest} --filter apps/web ${guards.map((guard) => `--filter ${guard}`).join(' ')}`,
    );
  });

  it('runs the offline test on the full Chromium path without building', () => {
    const offline = [
      'bun x playwright test --config config/playwright.offline.config.ts',
      `node scripts/reference-cases.mjs --offline ${reports.offline}`,
    ];
    expect(lines(full, 'browser')).toEqual([
      'bun run e2e --reporter=list',
      ...offline,
    ]);
    expect(lines({ ...full, browser: 'catalog' }, 'browser')[0]).toBe(
      'bun run e2e --reporter=list e2e/catalog.spec.ts',
    );
  });
});

describe('the final check', () => {
  it('passes when the build and every selected job passed', () => {
    expect(gate(needs(full, {}))).toEqual([]);
    expect(
      gate(needs(formatOnly, { browser: 'skipped', compose: 'skipped' })),
    ).toEqual([]);
  });

  it.each(['failure', 'cancelled', 'skipped', 'missing', ''])(
    'fails a required job with the result "%s"',
    (result) => {
      for (const job of ['select', 'build', 'code', 'browser', 'compose'])
        expect(gate(needs(full, { [job]: result }))).not.toEqual([]);
      expect(
        gate(
          needs(formatOnly, {
            build: result,
            browser: 'skipped',
            compose: 'skipped',
          }),
        ),
      ).toEqual([`build: expected success, got ${result}`]);
    },
  );

  it('requires the browser job for the offline test alone', () => {
    const selection = { ...formatOnly, offline: true };
    expect(
      gate(needs(selection, { browser: 'skipped', compose: 'skipped' })),
    ).toEqual(['browser: expected success, got skipped']);
  });

  it('requires the archive job for a release', () => {
    const release = { ...full, package: true };
    expect(gate(needs(release, {}))).toEqual([
      'package: expected success, got skipped',
    ]);
  });

  it('fails a job that ran although it was not selected', () => {
    expect(gate(needs(formatOnly, { compose: 'skipped' }))).toEqual([
      'browser: expected skipped, got success',
    ]);
  });

  it('fails a job it has no rule for unless it passed', () => {
    expect(gate(needs(full, { extra: 'failure' }))).toEqual([
      'extra: expected success, got failure',
    ]);
  });

  it.each([undefined, {}, { ...full, tests: false }, { ...full, browser: '' }])(
    'fails the selection %o',
    (selection) => {
      expect(gate(needs(selection, {}))).not.toEqual([]);
    },
  );
});

describe('the workflow', () => {
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8').replaceAll(
    '\r',
    '',
  );
  const jobsOf = (text) =>
    Object.fromEntries(
      text
        .slice(text.indexOf('\njobs:\n') + 7)
        .split(/^(?= {2}[a-z]+:$)/m)
        .filter(Boolean)
        .map((block) => [block.trim().split(':')[0], block]),
    );
  const jobs = jobsOf(workflow);

  it('judges every job in the final check', () => {
    const [, needed] = jobs.verify.match(/needs: \[(.*)\]/);
    expect(needed.split(', ').sort()).toEqual(
      Object.keys(jobs)
        .filter((job) => job !== 'verify')
        .sort(),
    );
    expect(jobs.verify).toContain('name: Checks (Chromium)');
  });

  it('never replaces a waiting run outside a pull request', () => {
    // GitHub keeps one waiting run per group, so a push needs its own group.
    expect(workflow).toContain(
      [
        '  group: checks-${{ github.workflow }}-${{ github.event.pull_request.number || github.run_id }}',
        "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
      ].join('\n'),
    );
  });

  it('packages a release only after every check', () => {
    expect(jobs.package).toContain(
      'needs: [select, build, code, browser, compose]',
    );
  });

  // Named by hand, so a job that loses a step cannot drop out of the list.
  const installing = ['browser', 'build', 'code', 'package'];
  const withNode = [...installing, 'select', 'verify'].sort();
  const commandsOf = (job) =>
    [...jobs[job].matchAll(/^ +(?:- )?run: (.+)$/gm)].map((match) => match[1]);

  it.each(installing)(
    'installs from the frozen lockfile before anything runs in %s',
    (job) => {
      expect(commandsOf(job).slice(0, 2)).toEqual([
        'corepack enable',
        'pnpm install --frozen-lockfile',
      ]);
    },
  );

  it('installs before the selection that reads TypeScript', () => {
    expect(jobs.select).toContain(
      [
        "      - if: ${{ env.COSMETIC_PR == 'true' }}",
        '        run: |',
        '          corepack enable',
        '          pnpm install --frozen-lockfile',
        '      - name: Select the checks for the whole change',
      ].join('\n'),
    );
  });

  it('never installs without the frozen lockfile', () => {
    expect(workflow).not.toContain('bun install');
    expect(workflow).not.toMatch(/pnpm install(?! --frozen-lockfile)/);
  });

  it('sets up Node in exactly the jobs that need it', () => {
    expect(
      Object.keys(jobs)
        .filter((job) => jobs[job].includes('actions/setup-node@'))
        .sort(),
    ).toEqual(withNode);
  });

  it.each(withNode)('takes the pinned Node version first in %s', (job) => {
    const setup = jobs[job].search(
      /uses: actions\/setup-node@.+\n +with:\n +node-version-file: \.node-version\n/,
    );
    expect(setup).toBeGreaterThan(-1);
    const run = jobs[job].search(/^ +(- )?run: /m);
    expect(setup).toBeLessThan(run);
  });

  // Each required step is compared as a whole, so a condition, an ignored
  // failure or any other added key counts as a missing step.
  const unguarded = (text) => {
    const blocks = jobsOf(text);
    return withNode.filter((job) => {
      const steps = blocks[job]
        .replace(/^ *#.*\n/gm, '')
        .split(/^(?= {6}- )/m)
        .slice(1)
        .map((step) => step.trimEnd());
      const setups = steps.filter((step) =>
        step.includes('actions/setup-node@'),
      );
      const installs =
        !installing.includes(job) ||
        ['corepack enable', 'pnpm install --frozen-lockfile'].every((command) =>
          steps.includes(`      - run: ${command}`),
        );
      const pinned =
        setups.length === 1 &&
        /^ {6}- uses: actions\/setup-node@\S+( # \S+)?\n {8}with:\n {10}node-version-file: \.node-version$/.test(
          setups[0],
        );
      return !installs || !pinned;
    });
  };

  it('always runs the install and the Node setup', () => {
    expect(unguarded(workflow)).toEqual([]);
  });

  it.each([
    [
      'an install on pull requests only',
      'package',
      '- run: pnpm install --frozen-lockfile',
      "- if: ${{ github.event_name == 'pull_request' }}\n        run: pnpm install --frozen-lockfile",
    ],
    [
      'a disabled Node setup',
      'verify',
      'node-version-file: .node-version',
      'node-version-file: .node-version\n        if: false',
    ],
    [
      'a disabled Corepack',
      'build',
      '- run: corepack enable',
      '- run: corepack enable\n        if: false',
    ],
    [
      'an ignored install failure',
      'code',
      '- run: pnpm install --frozen-lockfile',
      '- run: pnpm install --frozen-lockfile\n        continue-on-error: true',
    ],
    [
      'a second Node setup',
      'browser',
      '- run: pnpm install --frozen-lockfile',
      '- run: pnpm install --frozen-lockfile\n      - uses: actions/setup-node@v7',
    ],
  ])('notices %s', (_, job, step, broken) => {
    const block = jobs[job].replace(step, () => broken);
    expect(block).not.toBe(jobs[job]);
    expect(unguarded(workflow.replace(jobs[job], () => block))).toEqual([job]);
  });

  it('pins the same Node version in the container', () => {
    const version = readFileSync('.node-version', 'utf8').trim();
    const dockerfile = readFileSync('Dockerfile', 'utf8');
    const images = [...dockerfile.matchAll(/^FROM node:([\d.]+)-/gm)];
    expect(images.map((image) => image[1])).toEqual([version, version]);
  });

  it('builds without waiting for the selection or a test job', () => {
    expect(jobs.build).toContain('run: bun run build');
    expect(jobs.build).not.toMatch(/^ {4}(needs|if):/m);
  });
});

// The rules name paths by hand. These cases fail when the imports move on.
describe('the rules match the imports', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  const files = (pattern) => tracked.filter((path) => pattern.test(path));

  async function imported(entryPoints) {
    const { metafile } = await build({
      entryPoints,
      bundle: true,
      write: false,
      metafile: true,
      outdir: 'unused',
      platform: 'node',
      format: 'esm',
      packages: 'external',
      logLevel: 'silent',
      loader: { '.webp': 'empty', '.svg': 'empty', '.css': 'empty' },
    });
    return Object.keys(metafile.inputs).filter((path) =>
      tracked.includes(path),
    );
  }
  const app = ['apps/web/main.tsx'];
  const vitest = (path) => (selection) =>
    selection.vitest.includes('all') || selection.vitest.includes(path);
  // import.meta.glob, which esbuild does not follow.
  const globbed = /^data\/packs\/|^reference\/game\/(items|top)\//;

  it.each([
    ['API tests', files(/^apps\/api\/.*\.test\.ts$/), vitest('apps/api')],
    ['web tests', files(/^apps\/web\/.*\.test\.ts$/), vitest('apps/web')],
    ['engine tests', files(/^packages\/.*\.test\.ts$/), vitest('packages')],
    [
      'the CLI',
      ['scripts/factory-proposal.ts', 'scripts/factory-proposal.cli.test.ts'],
      (s) => s.cli,
    ],
    [
      'the acceptance test',
      ['scripts/wuling-calculator-acceptance.test.ts'],
      (s) => s.acceptance,
    ],
    [
      'the browser tests',
      [...app, ...files(/^e2e\/.*\.spec\.ts$/)],
      (s) => s.browser !== 'none',
    ],
    [
      'the offline package',
      [...app, 'e2e-offline/start.spec.ts'],
      (s) => s.offline,
    ],
    [
      'the container',
      [...app, 'apps/api/local.ts', 'apps/api/compose-smoke.ts'],
      (s) => s.compose,
    ],
  ])('select %s for everything they load', async (name, entries, runs) => {
    const loaded = await imported(entries);
    if (name !== 'the CLI' && name !== 'the acceptance test')
      loaded.push(
        ...(entries.includes(app[0]) ? files(globbed) : []),
        ...files(/^data\/packs\//),
      );
    expect(loaded.length).toBeGreaterThan(0);
    const missed = [...new Set([...entries, ...loaded])].filter(
      (path) => !runs(pr([path])),
    );
    expect(missed).toEqual([]);
  });
});
