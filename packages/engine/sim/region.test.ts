import { expect, it } from 'vitest';
import pack from '../../../data/packs/tal-iv.json';
import { fromPackSites } from '../data/fromPack';
import type { PlacedEntity } from '../domain/placement';
import { belt, iron, ore, recipeId } from './fixtures';
import { createReport, reportCsv } from './report';
import { createSimulation, step } from './simulation';

const [main, outpost, ...others] = fromPackSites(pack);
const grinderRecipe = 'r_crusher_iron_powder_from_iron_nugget_basic';
const hour = 3_600_000;
const stock = { depot: { [ore]: 10_000 } };

function line(x: number, production: boolean): PlacedEntity[] {
  return [
    {
      id: `source-${x}`,
      typeId: 'unloader_1',
      x: x - 1,
      y: 5,
      rotation: 0,
      config: { portItems: { 'S:1': production ? ore : iron } },
    },
    ...[6, 7, 8, 9].map((y) => belt(x, y)),
    {
      id: `machine-${x}`,
      typeId: production ? 'furnance_1' : 'grinder_1',
      x: x - 1,
      y: 10,
      rotation: 0,
      config: { recipeId: production ? recipeId : grinderRecipe },
    },
    {
      id: `mast-${x}`,
      typeId: 'power_diffuser_1',
      x: x + 2,
      y: 10,
      rotation: 0,
    },
    ...[13, 14].map((y) => belt(x, y)),
    belt(x, 15, 'N', 'E'),
    ...[1, 2, 3, 4, 5].map((offset) => belt(x + offset, 15, 'W', 'E')),
    belt(x + 6, 15, 'W', 'N'),
    ...[6, 7, 8, 9, 10, 11, 12, 13, 14].map((y) => belt(x + 6, y, 'S', 'N')),
    { id: `sink-${x}`, typeId: 'loader_1', x: x + 5, y: 5, rotation: 180 },
  ];
}

function measure(initial: ReturnType<typeof createSimulation>) {
  const middle = step(initial, hour / 2);
  return createReport(middle, step(middle, hour / 2));
}

it('shares depot items across separately routed sites with overlapping local entity IDs', () => {
  const report = measure(
    createSimulation(
      [
        { model: main, entities: line(16, false) },
        { model: outpost!, entities: line(16, true) },
      ],
      stock,
    ),
  );
  const ferrium = report.depot.find(({ itemId }) => itemId === iron)!;
  expect(ferrium).toMatchObject({
    net: { perMinute: 0 },
    stored: { perMinute: 30 },
    withdrawn: { perMinute: 30 },
  });
  expect(ferrium.sites).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        siteId: main.site.id,
        stored: { perMinute: 0, perHour: 0 },
        withdrawn: { perMinute: 30, perHour: 1800 },
      }),
      expect.objectContaining({
        siteId: outpost!.site.id,
        stored: { perMinute: 30, perHour: 1800 },
        withdrawn: { perMinute: 0, perHour: 0 },
      }),
    ]),
  );
  expect(
    report.machines.map(({ siteId, cyclesPerMinute, entityIds }) => [
      siteId,
      cyclesPerMinute,
      entityIds,
    ]),
  ).toEqual(
    expect.arrayContaining([
      [main.site.id, 30, ['machine-16']],
      [outpost!.site.id, 30, ['machine-16']],
    ]),
  );
});

it('reports a regional surplus and applies the same depot cap to both sites', () => {
  const layouts = [
    { model: main, entities: line(16, false) },
    { model: outpost!, entities: [...line(16, true), ...line(30, true)] },
  ];
  const findIron = (capped: boolean) =>
    measure(
      createSimulation(layouts, {
        ...stock,
        depotCap: capped ? { [iron]: 20 } : undefined,
      }),
    ).depot.find(({ itemId }) => itemId === iron);
  expect(findIron(false)).toMatchObject({
    net: { perMinute: 30, perHour: 1800 },
    capReached: false,
  });
  expect(findIron(true)).toMatchObject({
    net: { perMinute: 0 },
    endStock: 20,
    capReached: true,
  });
});

it('is deterministic with four reordered layouts and reconciles site report totals', () => {
  const layouts = [main, outpost!, ...others].map((model, index) => ({
    model,
    entities: line(16, index % 2 === 0),
  }));
  const initial = createSimulation(layouts, stock);
  const middle = step(initial, hour / 2);
  const end = step(middle, hour / 2);
  expect(
    step(
      createSimulation(
        layouts
          .toReversed()
          .map((site) => ({ ...site, entities: site.entities.toReversed() })),
        stock,
      ),
      hour,
    ),
  ).toEqual(end);
  const report = createReport(middle, end);
  for (const row of report.depot) {
    expect(
      row.sites.reduce((total, site) => total + site.stored.perHour, 0),
    ).toBe(row.stored.perHour);
    expect(
      row.sites.reduce((total, site) => total + site.withdrawn.perHour, 0),
    ).toBe(row.withdrawn.perHour);
  }
  expect(report.area.sites).toHaveLength(4);
  expect(report.area.totalCoreCells).toBe(9_700);
  expect(
    report.area.sites.reduce((total, site) => total + site.buildingCount, 0),
  ).toBe(report.area.buildingCount);
  expect(reportCsv(report, 'depot')).toMatch(/Ferrium;Infra-Außenposten;/);
  expect(reportCsv(report, 'machines')).toMatch(/Haupt-AIC;Raffinerie;/);
});

it('never connects touching ports on different sites', () => {
  const state = step(
    createSimulation(
      [
        { model: main, entities: line(16, true).slice(0, 1) },
        { model: outpost!, entities: [belt(16, 6)] },
      ],
      stock,
    ),
    60_000,
  );
  expect(state.depotWithdrawn[ore]).toBeUndefined();
});
