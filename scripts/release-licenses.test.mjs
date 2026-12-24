import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect, it } from 'vitest';

const script = resolve('scripts/release-licenses.mjs');
const licences = (cwd) =>
  execFileSync(process.execPath, [script], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 4_000_000,
  });

const dependencies = (folder) =>
  Object.entries(
    JSON.parse(readFileSync(`${folder}/package.json`, 'utf8')).dependencies,
  )
    .filter(([, range]) => !range.startsWith('workspace:'))
    .map(([name]) => name);

it('lists the licences of everything the web app ships', () => {
  const notices = licences(process.cwd());
  // The engine is bundled into the app, so its packages ship too.
  const shipped = [
    ...dependencies('apps/web'),
    ...dependencies('packages/engine'),
  ];
  expect(shipped).toEqual(expect.arrayContaining(['react', 'zod']));
  for (const name of shipped) expect(notices).toContain(`===== ${name}@`);
});

/** A pnpm layout: a package's dependencies are linked next to it. */
function fixture(root) {
  const manifest = (folder, content) => {
    mkdirSync(join(root, folder), { recursive: true });
    writeFileSync(join(root, folder, 'package.json'), JSON.stringify(content));
  };
  const link = (target, path) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    // A junction needs no extra rights on Windows.
    symlinkSync(join(root, target), join(root, path), 'junction');
  };
  const store = (name) => `node_modules/.pnpm/${name}/node_modules/${name}`;
  const install = (name, content = {}) => {
    manifest(store(name), { name, version: '1.0.0', ...content });
    writeFileSync(join(root, store(name), 'LICENSE'), `Licence of ${name}`);
  };
  const needs = (name, dependency) =>
    link(
      store(dependency),
      `node_modules/.pnpm/${name}/node_modules/${dependency}`,
    );

  install('direct', {
    dependencies: { nested: '1' },
    // The second one is not installed, as on another platform.
    optionalDependencies: { optional: '1', absent: '1' },
  });
  install('nested', { dependencies: { deeper: '1' } });
  for (const name of ['deeper', 'optional', 'shared', 'build-tool', 'server'])
    install(name);
  needs('direct', 'nested');
  needs('direct', 'optional');
  needs('nested', 'deeper');

  manifest('.', { dependencies: { server: '1' } });
  manifest('apps/api', { dependencies: { server: '1' } });
  manifest('apps/web', {
    dependencies: { direct: '1', '@own/engine': 'workspace:*' },
    devDependencies: { 'build-tool': '1' },
  });
  manifest('packages/engine', { dependencies: { shared: '1' } });
  link(store('direct'), 'apps/web/node_modules/direct');
  link('packages/engine', 'apps/web/node_modules/@own/engine');
  link(store('shared'), 'packages/engine/node_modules/shared');
}

it('follows the web app dependencies and theirs, and nothing else', () => {
  const root = mkdtempSync(join(tmpdir(), 'licences-'));
  try {
    fixture(root);
    const titles = [...licences(root).matchAll(/^===== (\S+) /gm)];
    expect(titles.map((title) => title[1]).sort()).toEqual(
      ['deeper', 'direct', 'nested', 'optional', 'shared'].map(
        (name) => `${name}@1.0.0`,
      ),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
