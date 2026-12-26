// Guards turbo.json: what may be replayed from the cache, what invalidates it
// and that the tasks together cover what the root commands check.
import { execFileSync, execSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import viteConfig from '../vite.config';
import { pinnedEnv } from './turbo.mjs';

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
const turbo = path.resolve('node_modules/turbo/bin/turbo');
const quiet = { ...process.env, TURBO_TELEMETRY_DISABLED: '1' };
/** Tracked and new files of the working tree, without what git ignores. */
const filesOf = (cwd) =>
  execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd, encoding: 'utf8' },
  )
    .split('\0')
    // The index still lists a file that was renamed or deleted unstaged.
    .filter((file) => file && existsSync(path.join(cwd, file)));
const files = filesOf('.');
const [, list = ''] =
  readFileSync('pnpm-workspace.yaml', 'utf8').match(
    /^packages:\r?\n((?: {2}- .+\r?\n)+)/m,
  ) ?? [];
const workspaces = [...list.matchAll(/- (\S+)/g)].map(([, name]) => name);

let graph;
let tasks;
beforeAll(() => {
  graph = JSON.parse(
    execFileSync(process.execPath, [turbo, 'run', ...names, '--dry=json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: quiet,
    }),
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

describe('the build output', () => {
  it('is the folder that Vite writes', () => {
    const { directory, outputs } = tasks.get('@endfield/web#build');
    expect(
      outputs.map((output) =>
        path.posix.join(directory.replaceAll('\\', '/'), output),
      ),
    ).toEqual([
      `${path.posix.join(viteConfig.root, viteConfig.build.outDir)}/**`,
    ]);
  });

  // The real turbo.json, around a build that only writes one file.
  describe('in a temporary workspace', () => {
    let copy;
    let build;
    let cold;
    const write = (file, content) => {
      mkdirSync(path.join(copy, path.dirname(file)), { recursive: true });
      writeFileSync(path.join(copy, file), content);
    };
    beforeAll(() => {
      copy = mkdtempSync(path.join(tmpdir(), 'turbo-outputs-'));
      // Without .gitignore the log of a run would change the next hash.
      for (const file of ['.gitignore', 'turbo.json', 'pnpm-workspace.yaml'])
        write(file, readFileSync(file));
      const { packageManager } = json('package.json');
      write(
        'package.json',
        JSON.stringify({ name: 'copy', private: true, packageManager }),
      );
      for (const workspace of workspaces) {
        const { name } = json(`${workspace}/package.json`);
        const scripts =
          workspace === 'apps/web' ? { build: 'node build.mjs' } : {};
        write(
          `${workspace}/package.json`,
          JSON.stringify({ name, version: '0.0.0', scripts }),
        );
      }
      write(
        'apps/web/build.mjs',
        `import { mkdirSync, writeFileSync } from 'node:fs';
        mkdirSync('../../dist', { recursive: true });
        writeFileSync('../../dist/index.html', 'built');`,
      );
      const env = pinnedEnv(quiet);
      build = () =>
        execFileSync(process.execPath, [turbo, 'run', 'build'], {
          cwd: copy,
          env,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      cold = build();
    });
    afterAll(() => rmSync(copy, { recursive: true, force: true }));

    it('restores a removed build output from the cache', () => {
      expect(cold).toContain('cache miss');
      rmSync(path.join(copy, 'dist'), { recursive: true });
      expect(build()).toContain('cache hit');
      expect(readFileSync(path.join(copy, 'dist/index.html'), 'utf8')).toBe(
        'built',
      );
    });
  });
});

describe('the pinned pnpm', () => {
  it('answers in front of another version on PATH', () => {
    const old = mkdtempSync(path.join(tmpdir(), 'old-pnpm-'));
    try {
      // Stands for a globally installed pnpm of another version.
      writeFileSync(path.join(old, 'pnpm'), '#!/bin/sh\necho 0.0.0\n', {
        mode: 0o755,
      });
      writeFileSync(path.join(old, 'pnpm.cmd'), '@echo 0.0.0\r\n');
      const key = Object.keys(process.env).find(
        (name) => name.toUpperCase() === 'PATH',
      );
      const env = {
        ...process.env,
        [key]: `${old}${path.delimiter}${process.env[key]}`,
      };
      const version = (env) =>
        execSync('pnpm --version', { env, encoding: 'utf8' }).trim();
      expect(version(env)).toBe('0.0.0');
      expect(`pnpm@${version(pinnedEnv(env))}`).toBe(
        json('package.json').packageManager.split('+')[0],
      );
    } finally {
      rmSync(old, { recursive: true, force: true });
    }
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

describe('the file list', () => {
  it('follows a rename and a deletion that are not staged', () => {
    const repository = mkdtempSync(path.join(tmpdir(), 'turbo-files-'));
    const git = (...args) =>
      execFileSync('git', args, { cwd: repository, stdio: 'ignore' });
    try {
      for (const file of ['old.ts', 'gone.ts'])
        writeFileSync(path.join(repository, file), '');
      git('init', '-q');
      git('add', '-A');
      renameSync(
        path.join(repository, 'old.ts'),
        path.join(repository, 'new.ts'),
      );
      rmSync(path.join(repository, 'gone.ts'));
      expect(filesOf(repository)).toEqual(['new.ts']);
    } finally {
      rmSync(repository, { recursive: true, force: true });
    }
  });
});

describe('coverage', () => {
  describe('of the root lint', () => {
    let eslint;
    // Loading eslint.config.js takes seconds while the whole suite runs.
    beforeAll(async () => {
      eslint = new ESLint({
        ignorePatterns: [
          ...json('package.json').scripts['lint:root'].matchAll(
            /--ignore-pattern (\S+)/g,
          ),
        ].map(([, pattern]) => pattern),
      });
      await eslint.isPathIgnored('probe.js');
    });

    it('hashes every folder that it scans', async () => {
      const excluded = json('turbo.json')
        .tasks['//#lint:root'].inputs.filter((input) => input.startsWith('!'))
        .map((input) => input.slice(1));
      const folders = new Set(files.map((file) => file.split('/')[0]));
      const extensions = ['js', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts'];
      const unhashed = [];
      for (const folder of ['.', ...folders])
        for (const extension of extensions) {
          const probe = path.posix.join(folder, `probe.${extension}`);
          if (
            excluded.some((pattern) => path.matchesGlob(probe, pattern)) &&
            !(await eslint.isPathIgnored(probe))
          )
            unhashed.push(probe);
        }
      expect(unhashed).toEqual([]);
    });
  });

  it('leaves nothing out of the lint of a workspace', () => {
    for (const workspace of workspaces) {
      const { name } = json(`${workspace}/package.json`);
      const { inputs } = tasks.get(`${name}#lint`).resolvedTaskDefinition;
      expect(inputs.filter((input) => input.startsWith('!'))).toEqual([]);
    }
  });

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
