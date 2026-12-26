// Runs Turborepo with the pnpm version that package.json pins.
//
//   node scripts/turbo.mjs run build typecheck lint test
//
// Turborepo and the workspace scripts start `pnpm` from PATH, which may be
// missing or another version. A Corepack shim in front of PATH answers instead,
// so nothing outside the repository changes.
import { spawnSync } from 'node:child_process';
import { mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const shims = '.turbo/pnpm';

/** `env` with the pinned pnpm first on PATH. */
export function pinnedEnv(env = process.env) {
  mkdirSync(path.join(root, shims), { recursive: true });
  // A relative directory, so the shell needs no quoting.
  const { status } = spawnSync(
    `corepack enable --install-directory ${shims} pnpm`,
    { cwd: root, env, shell: true, stdio: 'inherit' },
  );
  if (status !== 0)
    throw new Error('Corepack of Node.js 24 could not create the pnpm shim');
  // Windows spells it `Path`, and a second entry would not replace it.
  const key =
    Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  return {
    ...env,
    [key]: [path.join(root, shims), env[key]]
      .filter(Boolean)
      .join(path.delimiter),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const { status } = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/turbo/bin/turbo'), ...process.argv.slice(2)],
    { cwd: root, env: pinnedEnv(), stdio: 'inherit' },
  );
  process.exitCode = status ?? 1;
}
