import { expect, it } from 'vitest';
import { talIvFixture } from './fixtures/tal-iv-m1';
import { fixtureSchema } from './schema';

it('defaults ordinary types to removable and repeatable and rejects duplicate unique entities', () => {
  const refiner = talIvFixture.buildings.find(({ id }) => id === 'refiner');
  expect(refiner).toMatchObject({ removable: true, unique: false });
  const [pac] = talIvFixture.fixedEntities;
  expect(
    talIvFixture.buildings.find(({ id }) => id === pac!.typeId),
  ).toMatchObject({
    removable: false,
    unique: true,
  });
  const duplicate = { ...pac!, id: 'second-pac', x: 55 };
  const result = fixtureSchema.safeParse({
    ...talIvFixture,
    fixedEntities: [pac, duplicate],
  });
  expect(result.success).toBe(false);
  if (!result.success)
    expect(result.error.issues[0]?.path).toEqual(['fixedEntities']);
});

it('accepts junction roles by their ports and rejects ambiguous junction definitions', () => {
  const buildings = talIvFixture.buildings.map((building) =>
    building.id === 'splitter' || building.id === 'converger'
      ? { ...building, transport: building.id }
      : building,
  );
  expect(fixtureSchema.safeParse({ ...talIvFixture, buildings }).success).toBe(
    true,
  );

  const splitter = buildings.find(({ id }) => id === 'splitter')!;
  expect(
    fixtureSchema.safeParse({
      ...talIvFixture,
      buildings: [...buildings, { ...splitter, id: 'another-splitter' }],
    }).success,
  ).toBe(false);
  expect(
    fixtureSchema.safeParse({
      ...talIvFixture,
      buildings: buildings.map((building) =>
        building === splitter
          ? { ...building, ports: splitter.ports.slice(1) }
          : building,
      ),
    }).success,
  ).toBe(false);
});
