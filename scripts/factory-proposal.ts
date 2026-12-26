import { readdirSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { fromPackSites } from '../packages/engine/data/fromPack';
import { importPlan } from '../packages/engine/data/plan';
import {
  calculateFactory,
  type FactoryRequest,
} from '../packages/engine/sim/calculator';

const id = z.string().min(1);
const goal = z.strictObject({
  id,
  kind: z.enum([
    'production',
    'repair',
    'event',
    'battery',
    'equipment',
    'stock',
    'sale',
  ]),
  itemId: id,
  siteId: id.optional(),
  recipeId: id.optional(),
  amount: z.number().nonnegative(),
  priority: z.int().positive(),
  reservePerMinute: z.number().nonnegative().optional(),
  price: z.number().nonnegative().optional(),
});
const inputSchema = z.strictObject({
  version: z.literal(1),
  plan: z.record(z.string(), z.unknown()),
  request: z.strictObject({
    regionId: id,
    lockedSiteIds: z.array(id),
    goals: z
      .array(goal)
      .min(1)
      .refine(
        (goals) => new Set(goals.map(({ id }) => id)).size === goals.length,
        'Goal IDs must be unique.',
      ),
    eventTags: z.array(id).optional(),
  }) satisfies z.ZodType<FactoryRequest>,
});

function main() {
  const [inputFile, ...extra] = process.argv.slice(2);
  if (extra.length || inputFile?.startsWith('--')) {
    throw new Error(
      'Usage: node --import tsx scripts/factory-proposal.ts [request.json]',
    );
  }
  const text = readFileSync(
    !inputFile || inputFile === '-' ? 0 : inputFile,
    'utf8',
  );
  const parsed = inputSchema.safeParse(JSON.parse(text.replace(/^\uFEFF/, '')));
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw new Error(
      `Invalid request (${issue.path.join('.') || 'input'}): ${issue.message}`,
    );
  }
  const { version, plan: raw, request } = parsed.data;
  const packs = new URL('../data/packs/', import.meta.url);
  const regionModels = readdirSync(packs)
    .filter((filename) => filename.endsWith('.json'))
    .sort()
    .map((filename) =>
      fromPackSites(JSON.parse(readFileSync(new URL(filename, packs), 'utf8'))),
    );
  const models = regionModels.find(
    ([{ region }]) => region.id === request.regionId,
  );
  if (!models) throw new Error(`Unknown region: ${request.regionId}`);

  const [mainSite, ...selectedSites] = models;
  const otherSites = [
    ...selectedSites,
    ...regionModels.filter((group) => group !== models).flat(),
  ];
  const plan = importPlan(JSON.stringify(raw), mainSite, otherSites);
  const sites = new Set(models.map(({ site }) => site.id));
  for (const site of [
    ...request.lockedSiteIds,
    ...request.goals.map(({ siteId }) => siteId),
  ]) {
    if (site !== undefined && !sites.has(site)) {
      throw new Error(`Unknown site in region ${request.regionId}: ${site}`);
    }
  }

  const proposal = calculateFactory(plan, [mainSite, ...otherSites], request);
  process.stdout.write(JSON.stringify({ version, proposal }) + '\n');
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
