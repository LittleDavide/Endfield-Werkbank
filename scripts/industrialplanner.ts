import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const source = {
  repository: 'https://github.com/hsyhhssyy/IndustrialPlanner',
  branch: 'v3',
  commit: 'd21b34c7bccf6d10c24fd83d6ab9ed34a8164ab0',
  retrievedOn: '2026-12-05',
} as const;

export const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
export const cacheRoot = join(projectRoot, '.cache', 'industrialplanner');
export const sourceDirectory = join(cacheRoot, source.commit);

export function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    timeout: 120000,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(
      result.stderr.trim() || `Git endete mit Status ${result.status}.`,
    );
  return result.stdout.trim();
}

export function verifyCheckout(directory: string) {
  const commit = git(directory, 'rev-parse', 'HEAD');
  if (
    commit !== source.commit ||
    git(directory, 'status', '--porcelain', '--untracked-files=all')
  ) {
    throw new Error(
      `Der Cache entspricht nicht unverändert dem gepinnten Commit ${source.commit}.`,
    );
  }
}
