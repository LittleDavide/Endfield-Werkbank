import { z } from 'zod';
import type { PlannerFixture } from './schema';

const id = z.string().min(1);
const transferSchema = z
  .object({
    id,
    fromRegion: id,
    toRegion: id,
    itemId: id,
    perMinute: z.number().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .refine(({ fromRegion, toRegion }) => fromRegion !== toRegion, {
    message:
      'Quelle und Ziel eines Transfers müssen verschiedene Regionen sein.',
  });

export type PlanTransfer = z.infer<typeof transferSchema>;
export const transfersSchema = z
  .array(transferSchema)
  .refine(
    (transfers) =>
      new Set(transfers.map(({ id }) => id)).size === transfers.length,
    { message: 'Transfer-IDs müssen eindeutig sein.' },
  );

type TransferModel = Pick<PlannerFixture, 'items' | 'region'>;

export function transferableItems(
  from: TransferModel | undefined,
  to: TransferModel | undefined,
) {
  if (!from || !to || from.region.id === to.region.id) return [];
  const targetIds = new Set(to.items?.map(({ id }) => id));
  return (from.items ?? []).filter(({ id }) => targetIds.has(id));
}

export function validateTransferItems(
  transfers: readonly PlanTransfer[],
  models: readonly TransferModel[],
) {
  const byRegion = new Map(models.map((model) => [model.region.id, model]));
  for (const { fromRegion, toRegion, itemId } of transfers) {
    if (!byRegion.has(fromRegion) || !byRegion.has(toRegion))
      throw new Error(
        'Für einen Transfer sind beide Regionen im Planer erforderlich.',
      );
    if (
      !transferableItems(byRegion.get(fromRegion), byRegion.get(toRegion)).some(
        ({ id }) => id === itemId,
      )
    )
      throw new Error(
        `„${itemId}“ muss in beiden Regionen eines Transfers verfügbar sein.`,
      );
  }
}
