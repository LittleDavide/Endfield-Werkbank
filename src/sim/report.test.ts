import { expect, it } from 'vitest';
import type { PlacedEntity } from '../domain/placement';
import {
  belt,
  feed,
  iron,
  model,
  ore,
  recipeId,
  sink,
  simulateSite,
} from './fixtures';
import { createReport, reportCsv } from './report';
import { step } from './simulation';

const entities: PlacedEntity[] = [
  feed('source', 11, 8),
  belt(11, 9),
  {
    id: 'ref',
    typeId: 'furnance_1',
    x: 10,
    y: 10,
    rotation: 0,
    config: { recipeId },
  },
  { id: 'mast', typeId: 'power_diffuser_1', x: 7, y: 10, rotation: 0 },
  belt(11, 13),
  belt(11, 14),
  sink('sink', 11, 15),
];

function measure(inflow: number) {
  const initial = simulateSite({ entities }, model, {
    inflowPerMinute: { [ore]: inflow },
  });
  const middle = step(initial, 30 * 60_000);
  return createReport(middle, step(middle, 30 * 60_000));
}

it('calculates steady-state refinery and depot rates and detects fully utilized belt runs', () => {
  const report = measure(30);
  expect(report.depot.find(({ itemId }) => itemId === iron)).toMatchObject({
    net: { perMinute: 30, perHour: 1800 },
    stored: { perMinute: 30, perHour: 1800 },
  });
  expect(report.depot.find(({ itemId }) => itemId === ore)).toMatchObject({
    inflow: { perMinute: 30, perHour: 1800 },
    withdrawn: { perMinute: 30, perHour: 1800 },
    net: { perMinute: 0, perHour: 0 },
  });
  expect(report.machines[0]).toMatchObject({
    typeName: 'Raffinerie',
    count: 1,
    cyclesPerMinute: 30,
    theoreticalPerMinute: 30,
    utilizationPercent: 100,
    dominant: 'running',
  });
  expect(report.belts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        entityIds: ['belt-11-13', 'belt-11-14'],
        itemsPerMinute: 30,
      }),
    ]),
  );
  expect(report.area).toMatchObject({ buildingCount: 2, unpoweredCount: 0 });
  expect(reportCsv(report, 'depot')).toMatch(
    /Ferrium;Region;0;0;0;0;30;1800;30;1800;/,
  );
  expect(reportCsv(report, 'machines')).toMatch(/Raffinerie;.*;1;30;30;100;/);
});

it('reports 50 percent utilization, input starvation and an actionable bottleneck at 15/min', () => {
  const report = measure(15);
  expect(report.machines[0]).toMatchObject({
    cyclesPerMinute: 15,
    utilizationPercent: 50,
    dominant: 'no-input',
  });
  expect(report.bottlenecks['no-input'][0]).toMatchObject({
    id: 'ref',
    minutes: 15,
  });
  expect(report.belts).toEqual([]);
});

it('estimates depot depletion from the final stock and negative rate', () => {
  const middle = simulateSite({ entities: [] }, model, {
    depot: { [ore]: 2700 },
  });
  const end = {
    ...middle,
    elapsedMs: 3_600_000,
    depot: { [ore]: 900 },
    depotWithdrawn: { [ore]: 1800 },
  };
  expect(createReport(middle, end).depot[0]).toMatchObject({
    endStock: 900,
    net: { perMinute: -30, perHour: -1800 },
    emptyInHours: 0.5,
  });
});

it('reports the depot cap even if all inflow in the window was rejected', () => {
  const middle = simulateSite({ entities: [] }, model, {
    depot: { [ore]: 10 },
    depotCap: 10,
    inflowPerMinute: { [ore]: 30 },
  });
  const report = createReport(middle, step(middle, 60_000));
  expect(report.depot[0]).toMatchObject({
    itemId: ore,
    capReached: true,
    endStock: 10,
    inflow: { perMinute: 0 },
  });
});
