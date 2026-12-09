import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pack from '../data/packs/wuling.json';
import { fromPackSites } from '../src/data/fromPack';
import { createPlan, planSite, updatePlanDepot } from '../src/data/plan';

const cli = fileURLToPath(new URL('./factory-proposal.ts', import.meta.url));

function run(input: string, ...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    input,
    timeout: 20_000,
  });
}

test('returns the same usable JSON from stdin and a file without modifying the input', () => {
  const [main, ...sites] = fromPackSites(pack);
  const locked = sites[0]!;
  const plan = updatePlanDepot(createPlan(main, sites), main.region.id, {
    initialStock: {},
    inflowPerMinute: { item_iron_ore: 30 },
    cap: 100_000,
  });
  const input = JSON.stringify({
    version: 1,
    plan,
    request: {
      regionId: main.region.id,
      lockedSiteIds: [locked.site.id],
      goals: [
        {
          id: 'ferrium',
          kind: 'sale',
          itemId: 'item_iron_nugget',
          siteId: main.site.id,
          amount: 30,
          priority: 1,
        },
      ],
    },
  });
  const folder = mkdtempSync(join(tmpdir(), 'endfield-cli-'));
  try {
    const filename = join(folder, 'input.json');
    writeFileSync(filename, input);
    const stdin = run(input, '-');
    const file = run('', filename);
    for (const result of [stdin, file]) {
      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
    }
    const response = JSON.parse(stdin.stdout);
    expect(response).toEqual(JSON.parse(file.stdout));
    expect(response).toMatchObject({
      version: 1,
      proposal: {
        goals: [{ id: 'ferrium', status: 'met', actual: 30 }],
        sites: expect.arrayContaining([
          expect.objectContaining({ id: locked.site.id, locked: true }),
        ]),
      },
    });
    expect(planSite(response.proposal.plan, locked)).toEqual(
      planSite(plan, locked),
    );
    expect(readFileSync(filename, 'utf8')).toBe(input);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test.each([
  {
    args: ['-'],
    input: '{"version":2}',
    message: /Invalid request \(version\)/,
  },
  { args: ['--invalid'], input: '', message: /Usage:/ },
])(
  'reports invalid CLI input on stderr and exits unsuccessfully: $message',
  ({ args, input, message }) => {
    const result = run(input, ...args);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(message);
  },
);
