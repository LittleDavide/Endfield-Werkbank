import { expect, it } from 'vitest';
import { planSite, updatePlanSite } from '../data/plan';
import { calculateFactory } from './calculator';
import { compileTopology } from './topology';
import {
  gasFixtures,
  gasPlan,
  pyrroliteRequest,
} from './calculatorGas.fixture';

it('supplies a new Pyrrolite reactor from an existing acid field', () => {
  const source = gasPlan('acid', 12);
  const original = structuredClone(source);
  const result = calculateFactory(source, gasFixtures, pyrroliteRequest);
  expect(result.goals[0]).toMatchObject({
    status: 'met',
    actual: 30,
    withoutStartStock: 30,
  });
  const main = gasFixtures[0]!;
  const before = planSite(source, main).entities;
  const after = planSite(result.plan, main).entities;
  expect(
    after.filter(({ id }) => before.some((entity) => entity.id === id)),
  ).toEqual(before);
  expect(after.filter(({ typeId }) => typeId === 'vaporizer_1')).toHaveLength(
    1,
  );
  const { nodes } = compileTopology(after, main);
  const reactor = nodes.find(({ environmentDemand }) => environmentDemand);
  expect(
    reactor?.environmentProviders?.map((index) => nodes[index]!.id),
  ).toEqual(['existing-dispenser']);
  expect(source).toEqual(original);
}, 15000);

it.each([
  ['absent-dry', /Depotzufluss/],
  ['inert', /Depotzufluss/],
  ['dry', /Depotzufluss/],
  ['startup', /Depotzufluss/],
  ['cramped', /Depotzufluss/],
] as const)(
  'rejects the %s environment without planning outside it',
  (field, reason) => {
    const source = gasPlan(field);
    const result = calculateFactory(source, gasFixtures, pyrroliteRequest);
    expect(result.goals[0]).toMatchObject({
      status: 'limited',
      actual: 0,
      expected: 0,
    });
    expect(result.goals[0]?.reasons).toEqual(
      expect.arrayContaining([expect.stringMatching(reason)]),
    );
    expect(result.plan).toEqual(source);
  },
  15000,
);

it('does not build on a locked site with a supplied acid field', () => {
  const source = gasPlan();
  const result = calculateFactory(source, gasFixtures, {
    ...pyrroliteRequest,
    lockedSiteIds: [gasFixtures[0]!.site.id],
  });
  expect(result.goals[0]).toMatchObject({
    status: 'limited',
    actual: 0,
    reasons: expect.arrayContaining(['Die gewählte Baufläche ist gesperrt.']),
  });
  expect(result.plan).toEqual(source);
});

it('builds and supplies one acid field from the given depot inflow', () => {
  const source = gasPlan('absent');
  const before = structuredClone(source);
  const result = calculateFactory(source, gasFixtures, {
    ...pyrroliteRequest,
    goals: pyrroliteRequest.goals.map((goal) => ({
      ...goal,
      recipeId: undefined,
    })),
  });
  expect(result.goals[0]).toMatchObject({
    status: 'met',
    actual: 30,
    withoutStartStock: 30,
  });
  const main = gasFixtures[0]!;
  const placed = planSite(result.plan, main).entities;
  expect(placed.filter(({ typeId }) => typeId === 'vaporizer_1')).toHaveLength(
    1,
  );
  const { nodes } = compileTopology(placed, main);
  const reactor = nodes.find(({ environmentDemand }) => environmentDemand);
  const disperser = nodes.find(({ environmentSupply }) => environmentSupply);
  expect(
    reactor?.environmentProviders?.map((index) => nodes[index]!.id),
  ).toEqual([disperser?.id]);
  expect(result.sites.find(({ id }) => id === main.site.id)?.paths).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ item: 'Acridgen', actualPerMinute: 6 }),
    ]),
  );
  expect(placed).toEqual(
    expect.arrayContaining(planSite(source, main).entities),
  );
  expect(result.plan.regions[0]?.depot).toEqual(source.regions[0]?.depot);
  expect(source).toEqual(before);
}, 15000);

it('adds a field when the supplied one cannot fit a reactor and spare inflow is available', () => {
  const source = gasPlan('cramped', 12);
  const result = calculateFactory(source, gasFixtures, pyrroliteRequest);
  expect(result.goals[0]).toMatchObject({
    status: 'met',
    actual: 30,
    withoutStartStock: 30,
  });
  const main = gasFixtures[0]!;
  const original = planSite(source, main).entities;
  const placed = planSite(result.plan, main).entities;
  expect(placed).toEqual(expect.arrayContaining(original));
  const { nodes } = compileTopology(placed, main);
  const fields = nodes.filter(({ environmentSupply }) => environmentSupply);
  expect(fields).toHaveLength(2);
  const reactor = nodes.find(({ environmentDemand }) => environmentDemand);
  expect(
    reactor?.environmentProviders?.map((index) => nodes[index]!.id),
  ).toEqual(
    fields.filter(({ id }) => id !== 'existing-dispenser').map(({ id }) => id),
  );
}, 15000);

it('prefers a usable field at another allowed site over building a new one', () => {
  const [main, other] = gasFixtures;
  const blank = gasPlan('absent', 12);
  const field = planSite(gasPlan('acid', 12), main!).entities.filter(({ id }) =>
    id.startsWith('existing-'),
  );
  const source = updatePlanSite(blank, other!, [
    ...planSite(blank, other!).entities,
    ...field,
  ]);
  const result = calculateFactory(source, gasFixtures, {
    ...pyrroliteRequest,
    goals: pyrroliteRequest.goals.map((goal) => ({
      ...goal,
      siteId: undefined,
    })),
  });
  expect(result.goals[0]).toMatchObject({
    status: 'met',
    actual: 30,
    withoutStartStock: 30,
  });
  expect(planSite(result.plan, main!)).toEqual(planSite(source, main!));
  expect(
    planSite(result.plan, other!).entities.filter(
      ({ typeId }) => typeId === 'vaporizer_1',
    ),
  ).toEqual(field.filter(({ typeId }) => typeId === 'vaporizer_1'));
}, 15000);
