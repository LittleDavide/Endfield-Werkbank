import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import { findViolations, workspaces } from './architecture';

const engineRule = 'Engine must not import an app';
const editorRule = 'Editor must not import UI or rendering';
const frameworkRule = 'Engine and editor stay free of React and PixiJS';

/** Checks the first file; the others only exist as import targets. */
function check(files: Record<string, string>) {
  return findViolations(Object.keys(files).slice(0, 1), (file) => files[file]);
}

it('allows domain imports and packages that only look like frameworks', () => {
  expect(
    check({
      'apps/web/editor/a.ts': `
        import { cellKey } from '../../../packages/engine/domain/geometry';
        import 'react-window';
        new URL('../ui/icon.png', import.meta.url);`,
      'packages/engine/domain/geometry.ts': '',
    }),
  ).toEqual([]);
});

it.each([
  [
    'packages/engine/sim/a.ts',
    "import '../../../apps/web/ui/App';",
    engineRule,
  ],
  ['apps/web/editor/a.ts', "import { App } from '../ui/App';", editorRule],
  ['apps/web/editor/a.ts', "import type { C } from '../render/x';", editorRule],
  ['apps/web/editor/a.ts', "type C = import('../render/x').C;", editorRule],
  [
    'apps/web/editor/a.ts',
    "const x = () => import('../render/x');",
    editorRule,
  ],
  ['apps/web/editor/a.ts', "import '../ui/x.css?inline';", editorRule],
  ['apps/web/editor/a.ts', "import { useState } from 'react';", frameworkRule],
  ['packages/engine/sim/a.ts', "import 'react-dom/client';", frameworkRule],
  ['packages/engine/sim/a.ts', "export * from 'pixi.js/app';", frameworkRule],
  ['apps/web/editor/a.ts', "import x = require('@pixi/x');", frameworkRule],
  ['apps/web/editor/a.ts', "import '../node_modules/react';", frameworkRule],
  [
    'packages/engine/sim/a.tsx',
    'export const a = () => <div><br /><br /></div>;',
    frameworkRule,
  ],
  ['apps/web/editor/a.tsx', 'export const a = <></>;', frameworkRule],
])('rejects in %s: %s', (file, source, rule) => {
  expect(check({ [file]: source })).toEqual([expect.stringContaining(rule)]);
});

// pnpm installs the packages of a workspace next to its modules.
it.each([
  ['packages/engine/sim/a.ts', 'packages/engine/node_modules/react/index.d.ts'],
  ['apps/web/editor/a.ts', 'apps/web/node_modules/@types/react/index.d.ts'],
])('rejects in %s a framework installed at %s', (file, installed) => {
  expect(check({ [file]: "import 'react';", [installed]: '' })).toEqual([
    `${file} -> react: ${frameworkRule}`,
  ]);
});

// Installed declaration packages are reachable by their path as well.
it.each([
  ['apps/web/editor/a.ts', '../node_modules/@types/react/index'],
  ['apps/web/editor/a.ts', '../node_modules/@types/react-dom/client'],
  ['packages/engine/sim/a.ts', '../node_modules/@types/react/index'],
  [
    'apps/web/editor/a.ts',
    '../../../node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index',
  ],
])('rejects in %s a type taken from %s', (file, specifier) => {
  const source = `export type A = import('${specifier}').A;`;
  expect(check({ [file]: source })).toEqual([
    expect.stringContaining(frameworkRule),
  ]);
});

it('allows types of other installed packages by their path', () => {
  expect(
    check({
      'apps/web/editor/a.ts': `
        export type A = import('../node_modules/@types/react-window/index').A;
        export type B = import('../node_modules/immer/dist/immer').B;`,
    }),
  ).toEqual([]);
});

it.each<[string, Record<string, string>, string]>([
  [
    'a re-export through a neutral module',
    {
      'apps/web/editor/a.ts': "export * from '../storage/barrel';",
      'apps/web/storage/barrel.ts': "export { App } from '../ui/App';",
      'apps/web/ui/App.tsx': '',
    },
    'apps/web/editor/a.ts -> apps/web/storage/barrel.ts -> apps/web/ui/App.tsx',
  ],
  [
    'a path from the Vite root',
    {
      'apps/web/editor/a.js': "export const a = () => import('/ui/App.tsx');",
      'apps/web/ui/App.tsx': '',
    },
    'apps/web/editor/a.js -> apps/web/ui/App.tsx',
  ],
  [
    'a worker import',
    {
      'apps/web/editor/a.ts': "import W from '../workers/worker?worker';",
      'apps/web/workers/worker.ts': "import '../ui/App';",
      'apps/web/ui/App.tsx': '',
    },
    'apps/web/editor/a.ts -> apps/web/workers/worker.ts -> apps/web/ui/App.tsx',
  ],
  [
    'a worker created from a URL',
    {
      'apps/web/editor/a.ts':
        "new Worker(new URL('../workers/worker.ts', import.meta.url));",
      'apps/web/workers/worker.ts': "import '../ui/App';",
      'apps/web/ui/App.tsx': '',
    },
    'apps/web/editor/a.ts -> apps/web/workers/worker.ts -> apps/web/ui/App.tsx',
  ],
  [
    'a shared worker next to the module',
    {
      'apps/web/editor/a.ts':
        "new SharedWorker(new URL('b.ts', import.meta.url));",
      'apps/web/editor/b.ts': "import '../ui/App';",
      'apps/web/ui/App.tsx': '',
    },
    'apps/web/editor/a.ts -> apps/web/editor/b.ts -> apps/web/ui/App.tsx',
  ],
])('reports the whole chain of %s', (_, files, chain) => {
  expect(check(files)).toEqual([`${chain}: ${editorRule}`]);
});

it('allows another module of the engine by its package name', () => {
  expect(
    check({
      'apps/web/editor/a.ts': `
        import '@endfield/engine/domain/geometry';
        export type P = import('@endfield/engine/data/plan').Plan;`,
      'packages/engine/domain/geometry.ts': '',
      'packages/engine/data/plan.ts': '',
    }),
  ).toEqual([]);
});

it.each([
  ['packages/engine/sim/a.ts', "import '@endfield/web/ui/App';", engineRule],
  ['packages/engine/sim/a.ts', "export * from '@endfield/api';", engineRule],
  ['apps/web/editor/a.ts', "import '@endfield/web/ui/App';", editorRule],
  [
    'apps/web/editor/a.ts',
    "const x = () => import('@endfield/web/render/x');",
    editorRule,
  ],
  [
    'apps/web/editor/a.ts',
    "type C = import('@endfield/web/ui/C').C;",
    editorRule,
  ],
  // The link pnpm creates inside the workspace that depends on a package.
  [
    'packages/engine/sim/a.ts',
    "import '../node_modules/@endfield/web/ui/App';",
    engineRule,
  ],
])('rejects in %s: %s', (file, source, rule) => {
  expect(check({ [file]: source })).toEqual([expect.stringContaining(rule)]);
});

it.each<[string, Record<string, string>, string, string]>([
  [
    'a re-export by package name',
    {
      'apps/web/editor/a.ts': "export * from '../theme/barrel';",
      'apps/web/theme/barrel.ts': "export { App } from '@endfield/web/ui/App';",
      'apps/web/ui/App.tsx': '',
    },
    'apps/web/editor/a.ts -> apps/web/theme/barrel.ts -> apps/web/ui/App.tsx',
    editorRule,
  ],
  [
    'a dynamic import inside another package',
    {
      'apps/web/editor/a.ts': "import '@endfield/api/barrel';",
      'apps/api/barrel.ts': "export const a = () => import('react');",
    },
    'apps/web/editor/a.ts -> apps/api/barrel.ts -> react',
    frameworkRule,
  ],
  [
    'an exported engine module that reaches an app',
    {
      'apps/web/editor/a.ts': "import '@endfield/engine/sim/barrel';",
      'packages/engine/sim/barrel.ts': "import '../../../apps/web/ui/App';",
      'apps/web/ui/App.tsx': '',
    },
    'apps/web/editor/a.ts -> packages/engine/sim/barrel.ts -> apps/web/ui/App.tsx',
    editorRule,
  ],
])('follows %s', (_, files, chain, rule) => {
  expect(check(files)).toEqual([`${chain}: ${rule}`]);
});

it('rejects import.meta.glob, whose targets it does not expand', () => {
  expect(
    check({
      'apps/web/editor/a.ts':
        "export const m = import.meta.glob('../ui/*.tsx');",
      'apps/web/ui/Probe.tsx': '',
    }),
  ).toEqual([
    'apps/web/editor/a.ts -> import.meta.glob: Engine and editor must not use import.meta.glob',
  ]);
});

it('knows every workspace by the name in its manifest', () => {
  const [, list = ''] =
    readFileSync('pnpm-workspace.yaml', 'utf8').match(
      /^packages:\r?\n((?: {2}- .+\r?\n)+)/m,
    ) ?? [];
  expect(workspaces.map(({ directory }) => directory)).toEqual(
    [...list.matchAll(/- (\S+)/g)].map(([, directory]) => directory),
  );
  for (const { directory, manifest } of workspaces)
    expect(manifest).toEqual(
      JSON.parse(readFileSync(`${directory}/package.json`, 'utf8')),
    );
});

it.each(['data/plan', 'domain/geometry', 'sim/calculator'])(
  'follows the engine export %s to the file Node resolves',
  (subpath) => {
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    // As a workspace that depends on the engine sees it.
    const installed = createRequire(`${root}apps/web/main.tsx`).resolve(
      `@endfield/engine/${subpath}`,
    );
    const file = path.relative(root, installed).replaceAll('\\', '/');
    expect(file).toBe(`packages/engine/${subpath}.ts`);
    expect(
      check({
        'apps/web/editor/a.ts': `import '@endfield/engine/${subpath}';`,
        [file]: "import '../../../apps/web/ui/App';",
      }),
    ).toEqual([expect.stringContaining(`apps/web/editor/a.ts -> ${file} -> `)]);
  },
);

describe('lint of an import by package name', () => {
  const eslint = new ESLint();
  const messages = async (filePath: string, code: string) => {
    const [result] = await eslint.lintText(code, { filePath });
    return result!.messages.map(({ ruleId }) => ruleId);
  };
  // Loading eslint.config.js takes seconds while the whole suite runs, so it is
  // setup and not part of a case.
  beforeAll(() => messages('apps/web/editor/a.ts', ''));

  it.each([
    'packages/engine/sim/a.ts',
    'apps/web/editor/a.ts',
    'apps/api/a.ts',
  ])('rejects an app in %s', async (file) => {
    for (const app of ['@endfield/web', '@endfield/api/local'])
      expect(await messages(file, `import '${app}';\n`), app).toEqual([
        'no-restricted-imports',
      ]);
  });

  it('allows the engine', async () => {
    const code = "import '@endfield/engine/domain/geometry';\n";
    expect(await messages('apps/web/editor/a.ts', code)).toEqual([]);
  });
});

it('finds no violation in the production modules', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const files = ['packages/engine', 'apps/web/editor'].flatMap((directory) =>
    readdirSync(path.join(root, directory), {
      recursive: true,
      encoding: 'utf8',
    })
      .map((file) => `${directory}/${file.replaceAll('\\', '/')}`)
      .filter(
        (file) =>
          /\.[cm]?[jt]sx?$/.test(file) &&
          !file.includes('.test.') &&
          // pnpm links a workspace's packages into it.
          !file.includes('/node_modules/'),
      ),
  );
  expect(files).toEqual(
    expect.arrayContaining([
      'apps/web/editor/editor.ts',
      'packages/engine/sim/calculator.ts',
    ]),
  );
  // Installed packages are not project modules, and reading them all is slow.
  expect(files.filter((file) => file.includes('node_modules'))).toEqual([]);
  expect(
    findViolations(files, (file) => ts.sys.readFile(path.join(root, file))),
  ).toEqual([]);
});
