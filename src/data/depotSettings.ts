import { z } from 'zod';

import { DEFAULT_DEPOT_CAP } from '../domain/depot';

export const depotSettingsSchema = z
  .object({
    initialStock: z.record(z.string().min(1), z.int().nonnegative()),
    inflowPerMinute: z.record(
      z.string().min(1),
      z.number().min(0).max(Number.MAX_SAFE_INTEGER),
    ),
    cap: z.int().nonnegative(),
  })
  .refine(
    ({ initialStock, cap }) =>
      Object.values(initialStock).every((quantity) => quantity <= cap),
    {
      path: ['initialStock'],
      message:
        'Der Startbestand eines Items darf die Depot-Grenze nicht überschreiten.',
    },
  );

export type DepotSettings = z.infer<typeof depotSettingsSchema>;

export const emptyDepotSettings: DepotSettings = {
  initialStock: {},
  inflowPerMinute: {},
  cap: DEFAULT_DEPOT_CAP,
};

export function sameDepotSettings(
  a: DepotSettings | undefined,
  b: DepotSettings,
) {
  const current = a ?? emptyDepotSettings;
  function sameValues(
    left: Record<string, number>,
    right: Record<string, number>,
  ) {
    return (
      Object.keys(left).length === Object.keys(right).length &&
      Object.entries(left).every(
        ([item, value]) => Object.hasOwn(right, item) && right[item] === value,
      )
    );
  }
  return (
    current.cap === b.cap &&
    sameValues(current.initialStock, b.initialStock) &&
    sameValues(current.inflowPerMinute, b.inflowPerMinute)
  );
}
