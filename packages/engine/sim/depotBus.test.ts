import { expect, it } from 'vitest';
import pack from '../../../data/packs/tal-iv.json';
import { fromPackSites } from '../data/fromPack';
import type { PlacedEntity } from '../domain/placement';
import { belt, ore, simulateSite } from './fixtures';
import { step } from './simulation';

it('withdraws and stores 30 items per minute through docked depot devices', () => {
  const [, model] = fromPackSites(pack);
  const entities: PlacedEntity[] = [
    {
      id: 'source',
      typeId: 'unloader_1',
      x: 15,
      y: 5,
      rotation: 0,
      config: { portItems: { 'S:1': ore } },
    },
    { id: 'sink', typeId: 'loader_1', x: 20, y: 5, rotation: 180 },
    belt(16, 6),
    belt(16, 7, 'N', 'E'),
    ...[17, 18, 19, 20].map((x) => belt(x, 7, 'W', 'E')),
    belt(21, 7, 'W', 'N'),
    belt(21, 6, 'S', 'N'),
    {
      id: 'disconnected',
      typeId: 'unloader_1',
      x: 21,
      y: 20,
      rotation: 0,
      config: { portItems: { 'S:1': ore } },
    },
  ];
  const warm = step(
    simulateSite({ entities }, model!, { depot: { [ore]: 100 } }),
    60_000,
  );
  const end = step(warm, 60_000);
  expect(end.depotWithdrawn[ore]! - warm.depotWithdrawn[ore]!).toBe(30);
  expect(end.depotDeposited[ore]! - warm.depotDeposited[ore]!).toBe(30);
  expect(end.sites[0]!.portItems.disconnected).toBeUndefined();
});
