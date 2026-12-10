import { expect, it } from 'vitest';
import { planSite } from '../data/plan';
import { calculateFactory } from './calculator';
import { compileTopology } from './topology';
import {
  gasFixtures,
  gasPlan,
  pyrroliteRequest,
} from './calculatorGas.fixture';

it('supplies a new Pyrrolite reactor from an existing acid field', () => {
  const source = gasPlan();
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
  ['absent', /fehlt eine passende/],
  ['inert', /fehlt eine passende/],
  ['dry', /fehlt eine passende/],
  ['startup', /fehlt eine passende/],
  ['cramped', /kein gültiger Anlagenplatz/],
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
