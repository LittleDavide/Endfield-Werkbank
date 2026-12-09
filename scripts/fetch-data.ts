import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  cacheRoot,
  git,
  source,
  sourceDirectory,
  verifyCheckout,
} from './industrialplanner';

async function fetchData() {
  if (existsSync(sourceDirectory)) {
    verifyCheckout(sourceDirectory);
    console.log(`IndustrialPlanner ${source.commit} ist bereits im Cache.`);
    return;
  }

  await mkdir(cacheRoot, { recursive: true });
  await mkdir(sourceDirectory);
  try {
    git(sourceDirectory, 'init', '--quiet');
    git(sourceDirectory, 'config', 'core.longpaths', 'true');
    git(sourceDirectory, 'remote', 'add', 'origin', `${source.repository}.git`);
    git(
      sourceDirectory,
      'fetch',
      '--quiet',
      '--depth=1',
      'origin',
      source.commit,
    );
    git(
      sourceDirectory,
      'sparse-checkout',
      'set',
      '--no-cone',
      '/src/',
      '/package.json',
      '/tsconfig*.json',
      '/README.md',
      '/LICENSE*',
    );
    git(sourceDirectory, 'checkout', '--quiet', '--detach', source.commit);
    verifyCheckout(sourceDirectory);
    console.log(
      `IndustrialPlanner ${source.commit} wurde flach in den Cache geladen.`,
    );
  } catch (error) {
    if (dirname(sourceDirectory) === cacheRoot)
      await rm(sourceDirectory, { recursive: true, force: true });
    throw error;
  }
}

try {
  await fetchData();
} catch (error) {
  console.error(
    `IndustrialPlanner konnte nicht geladen werden. Prüfe die Netzwerkverbindung und den Cache und wiederhole bun run data:fetch. ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
}
