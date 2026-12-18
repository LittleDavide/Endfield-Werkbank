import { expect, it } from 'vitest';
import talIv from '../../../data/packs/tal-iv.json';
import wuling from '../../../data/packs/wuling.json';
import { fromPack } from '../data/fromPack';
import { createPlanReport, reportCsv } from './report';
import {
  createPlanSimulation,
  stepPlanSimulation,
  type PlanSimulationOptions,
} from './simulation';

const models = [fromPack(talIv), fromPack(wuling)];
const item = 'item_originium_ore';
const hour = 3_600_000;
const route = {
  id: 'out',
  fromRegion: 'tal-iv',
  toRegion: 'wuling',
  itemId: item,
  perMinute: 25,
};

function initial(options: PlanSimulationOptions, reversed = false) {
  const layouts = models.map((model) => ({ model, entities: [] }));
  return createPlanSimulation(reversed ? layouts.reverse() : layouts, options);
}

it.each([
  [25, 1500],
  [2.5, 150],
])('books exactly %d per minute for one hour', (perMinute, quantity) => {
  const start = initial({
    regions: { 'tal-iv': { depot: { [item]: 2000 } } },
    transfers: [{ ...route, perMinute }],
  });
  const middle = stepPlanSimulation(start, hour / 2);
  const end = stepPlanSimulation(middle, hour / 2);
  expect(end.regions.map(({ depot }) => depot[item])).toEqual([
    2000 - quantity,
    quantity,
  ]);
  expect(end.transfers[0]).toMatchObject({
    moved: quantity,
    starved: 0,
    blocked: 0,
  });
  const report = createPlanReport(middle, end);
  expect(
    report.depot.map(({ regionId, transferIn, transferOut, net }) => [
      regionId,
      transferIn.perHour,
      transferOut.perHour,
      net.perHour,
    ]),
  ).toEqual([
    ['tal-iv', 0, quantity, -quantity],
    ['wuling', quantity, 0, quantity],
  ]);
  expect(report.transfers[0]).toMatchObject({
    planned: { perMinute },
    actual: { perHour: quantity },
  });
  expect(reportCsv(report, 'depot')).toContain(
    `Region;Transfer ein/min;Transfer ein/h;Transfer aus/min;Transfer aus/h`,
  );
  expect(reportCsv(report, 'transfers')).toContain(`;${quantity};0;0\r\n`);
});

it('rejects a transfer of a material absent from one region', () => {
  expect(() =>
    initial({
      transfers: [{ ...route, itemId: 'item_gas_xiranite_enr_heng' }],
    }),
  ).toThrow(/beiden Regionen/);
});

it('counts unavailable stock and leaves blocked quantities at the source', () => {
  const empty = stepPlanSimulation(initial({ transfers: [route] }), 60_000);
  expect(empty.transfers[0]).toMatchObject({
    moved: 0,
    starved: 25,
    blocked: 0,
  });
  const capped = stepPlanSimulation(
    initial({
      regions: { 'tal-iv': { depot: { [item]: 3 } }, wuling: { depotCap: 1 } },
      transfers: [route],
    }),
    60_000,
  );
  expect(capped.regions.map(({ depot }) => depot[item])).toEqual([2, 1]);
  expect(capped.transfers[0]).toMatchObject({
    moved: 1,
    starved: 0,
    blocked: 24,
  });
  expect(
    stepPlanSimulation(
      initial({
        regions: {
          'tal-iv': { depot: { [item]: 100 } },
          wuling: { depot: { [item]: 3 }, depotCap: 3 },
        },
        transfers: [route],
      }),
      60_000,
    ).regions.map(({ depot }) => depot[item]),
  ).toEqual([100, 3]);
});

it('simulates both directions in a stable order across input order and split advances', () => {
  const back = {
    ...route,
    id: 'back',
    fromRegion: route.toRegion,
    toRegion: route.fromRegion,
    perMinute: 2.5,
  };
  const regions = {
    'tal-iv': { inflowPerMinute: { [item]: 25 } },
    wuling: { depot: { [item]: 10 } },
  };
  const start = initial({ regions, transfers: [route, back] });
  const end = stepPlanSimulation(start, hour);
  const reversed = initial({ regions, transfers: [back, route] }, true);
  expect(
    stepPlanSimulation(
      stepPlanSimulation(reversed, 1_234_567),
      hour - 1_234_567,
    ),
  ).toEqual(end);
  expect(end.regions.map(({ depot }) => depot[item])).toEqual([150, 1360]);
});
