import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const dependencies = (folder) =>
  Object.entries(
    JSON.parse(readFileSync(`${folder}/package.json`, 'utf8')).dependencies,
  )
    .filter(([, range]) => !range.startsWith('workspace:'))
    .map(([name]) => name);

it('lists the licences of everything the web app ships', () => {
  const notices = execFileSync(
    process.execPath,
    ['scripts/release-licenses.mjs'],
    { encoding: 'utf8', maxBuffer: 4_000_000 },
  );
  // The engine is bundled into the app, so its packages ship too.
  const shipped = [
    ...dependencies('apps/web'),
    ...dependencies('packages/engine'),
  ];
  expect(shipped).toEqual(expect.arrayContaining(['react', 'zod']));
  for (const name of shipped) expect(notices).toContain(`===== ${name}@`);
});
