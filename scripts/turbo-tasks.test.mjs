// Guards turbo.json: what may be replayed from the cache, what invalidates it
// and that the tasks together cover what the root commands check.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import viteConfig from '../vite.config';

const names = [
  'build',
  'typecheck',
  'lint',
  'test',
  'typecheck:root',
  'lint:root',
  'test:root',
];
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const git = (...args) =>
  execFileSync('git', ['ls-files', '-z', ...args], { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
/** Tracked and new files, without what git ignores. */
const files = git('--cached', '--others', '--exclude-standard');
const [, list = ''] =
  readFileSync('pnpm-workspace.yaml', 'utf8').match(
    /^packages:\r?\n((?: {2}- .+\r?\n)+)/m,
  ) ?? [];
const workspaces = [...list.matchAll(/- (\S+)/g)].map(([, name]) => name);

let graph;
let tasks;
beforeAll(() => {
  graph = JSON.parse(
    execFileSync(
      process.execPath,
      ['node_modules/turbo/bin/turbo', 'run', ...names, '--dry=json'],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, TURBO_TELEMETRY_DISABLED: '1' },
      },
    ),
  );
  tasks = new Map(graph.tasks.map((task) => [task.taskId, task]));
});

/** The files that change the hash of a task, also through its dependencies. */
function inputsOf(id) {
  const task = tasks.get(id);
  const directory = task.directory.replaceAll('\\', '/');
  return new Set([
    ...Object.keys(task.inputs).map((file) => path.posix.join(directory, file)),
    ...task.dependencies.flatMap((dependency) => [...inputsOf(dependency)]),
  ]);
}

describe('the cache', () => {
  const runnable = () =>
    graph.tasks.filter((task) => task.command !== '<NONEXISTENT>');

  it('has only build, type, lint and test tasks, none for integration', () => {
    expect(
      runnable()
        .map((task) => task.taskId)
        .sort(),
    ).toEqual([
      '//#lint:root',
      '//#test:root',
      '//#typecheck:root',
      '@endfield/api#lint',
      '@endfield/api#test',
      '@endfield/api#typecheck',
      '@endfield/engine#lint',
      '@endfield/engine#test',
      '@endfield/engine#typecheck',
      '@endfield/web#build',
      '@endfield/web#lint',
      '@endfield/web#test',
      '@endfield/web#typecheck',
    ]);
  });

  it('never replays the API tests, which prove the served catalog', () => {
    expect(
      runnable()
        .filter((task) => !task.resolvedTaskDefinition.cache)
        .map((task) => task.taskId),
    ).toEqual(['@endfield/api#test']);
  });

  it('stays on this computer', () => {
    expect(json('turbo.json').remoteCache).toEqual({ enabled: false });
  });

  it('is not what CI and the release take their results from', () => {
    for (const file of [
      'scripts/ci-plan.mjs',
      '.github/workflows/ci.yml',
      '.github/workflows/release.yml',
      'Dockerfile',
    ])
      // The guard's own file name is no call of Turborepo.
      expect(readFileSync(file, 'utf8')).not.toMatch(/\bturbo\b(?!-)/);
    for (const [name, script] of Object.entries(json('package.json').scripts))
      expect(script, name).not.toMatch(/\bturbo\b(?!-)/);
  });
});

describe('invalidation', () => {
  it.each([
    'apps/web/main.tsx',
    'data/modeler-build-limits.json',
    'data/names/core.items.json',
    'data/packs/tal-iv.json',
    'data/packs/wuling.json',
    'data/planning/gas-fields.json',
    'packages/engine/sim/calculator.ts',
    'reference/game/manifest.json',
    'vite.config.ts',
  ])('rebuilds the web app after a change of %s', (file) => {
    expect(inputsOf('@endfield/web#build')).toContain(file);
  });

  it('includes the root files that steer every task', () => {
    expect(Object.keys(graph.globalCacheInputs.files)).toEqual(
      expect.arrayContaining([
        '.node-version',
        'package.json',
        'pnpm-workspace.yaml',
        'tsconfig.json',
      ]),
    );
  });

  it('leaves independent tasks alone', () => {
    expect(inputsOf('@endfield/web#build')).not.toContain('apps/api/local.ts');
    for (const workspace of ['api', 'web'])
      expect(inputsOf(`@endfield/${workspace}#lint`)).not.toContain(
        'packages/engine/sim/calculator.ts',
      );
    expect(inputsOf('@endfield/engine#lint')).not.toContain(
      'data/packs/wuling.json',
    );
  });

  it('reruns the engine tests after a change of the CLI they start', () => {
    expect(inputsOf('@endfield/engine#test')).toContain(
      'scripts/factory-proposal.ts',
    );
  });

  // A new import into another folder must also become an input.
  it.each(workspaces)(
    'covers every module that %s imports from outside',
    (workspace) => {
      const { name } = json(`${workspace}/package.json`);
      const outside = files
        .filter(
          (file) =>
            file.startsWith(`${workspace}/`) && /\.[cm]?tsx?$/.test(file),
        )
        .flatMap((file) =>
          ts
            .preProcessFile(readFileSync(file, 'utf8'), true, true)
            .importedFiles.map(({ fileName }) => fileName)
            .filter((specifier) => specifier.startsWith('.'))
            .map((specifier) =>
              path.posix.join(
                path.posix.dirname(file),
                specifier.replace(/\?.*/, ''),
              ),
            ),
        )
        .filter((target) => !target.startsWith(`${workspace}/`));
      for (const task of ['typecheck', 'test']) {
        const id = `${name}#${task}`;
        // A task outside the cache runs whatever changed.
        if (!tasks.get(id).resolvedTaskDefinition.cache) continue;
        const inputs = [
          ...inputsOf(id),
          ...Object.keys(graph.globalCacheInputs.files),
        ];
        expect(
          outside.filter(
            (target) =>
              !inputs.some(
                (input) => input === target || input.startsWith(`${target}.`),
              ),
          ),
          task,
        ).toEqual([]);
      }
    },
  );
});

describe('coverage', () => {
  it.each(workspaces)('runs typecheck, lint and tests of %s', (workspace) => {
    expect(json(`${workspace}/package.json`).scripts).toMatchObject({
      typecheck: `pnpm -w exec tsc --noEmit -p ${workspace}/tsconfig.check.json`,
      lint: `pnpm -w exec eslint ${workspace}`,
      test: `pnpm -w run test ${workspace}/`,
    });
  });

  it('keeps every code folder below apps and packages in a workspace', () => {
    expect(
      files.filter(
        (file) =>
          /^(apps|packages)\/.*\.[cm]?[jt]sx?$/.test(file) &&
          !workspaces.some((workspace) => file.startsWith(`${workspace}/`)),
      ),
    ).toEqual([]);
  });

  it('typechecks every file that the root command checks', () => {
    const checkedBy = (config) =>
      ts.parseJsonConfigFileContent(
        ts.readConfigFile(config, ts.sys.readFile).config,
        ts.sys,
        path.dirname(path.resolve(config)),
      ).fileNames;
    const covered = new Set(
      [...workspaces, '.'].flatMap((directory) =>
        checkedBy(path.join(directory, 'tsconfig.check.json')),
      ),
    );
    expect(
      checkedBy('tsconfig.json').filter((file) => !covered.has(file)),
    ).toEqual([]);
  });

  it('runs every Vitest file in exactly one test task', () => {
    const filters = [
      ...workspaces.map((workspace) => `${workspace}/`),
      json('package.json').scripts['test:root'].split(' ').at(-1),
    ];
    const tests = files.filter((file) =>
      viteConfig.test.include.some((pattern) =>
        path.matchesGlob(file, pattern),
      ),
    );
    expect(tests).toContain('scripts/turbo-tasks.test.mjs');
    expect(
      tests.filter(
        (file) =>
          filters.filter((filter) => file.startsWith(filter)).length !== 1,
      ),
    ).toEqual([]);
  });
});
