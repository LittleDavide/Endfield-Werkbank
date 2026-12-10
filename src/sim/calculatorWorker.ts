import type { Plan } from '../data/plan';
import type { PlannerFixture } from '../data/schema';
import {
  calculateFactory,
  type FactoryDetailItems,
  type FactoryMachineCount,
  type FactoryProposal,
  type FactoryRequest,
} from './calculator';

export type CalculatorInput = {
  plan: Plan;
  fixtures: PlannerFixture[];
  request: FactoryRequest;
};
export type CalculatorOutput =
  | { type: 'progress'; done: number; total: number }
  | {
      type: 'result';
      proposal: FactoryProposal;
      machinesBySite: Record<string, FactoryMachineCount[]>;
      detailItems?: FactoryDetailItems;
    }
  | { type: 'error'; message: string };

self.addEventListener('message', ({ data }: MessageEvent<CalculatorInput>) => {
  const send = (result: CalculatorOutput) => self.postMessage(result);
  try {
    // Stable IDs are presentation metadata; keep the CLI proposal untouched.
    const machinesBySite: Record<string, FactoryMachineCount[]> =
      Object.create(null);
    let detailItems: FactoryDetailItems | undefined;
    const proposal = calculateFactory(
      data.plan,
      data.fixtures,
      data.request,
      (done, total) => send({ type: 'progress', done, total }),
      (siteId, counts) => {
        machinesBySite[siteId] = counts;
      },
      (items) => {
        detailItems = items;
      },
    );
    send({ type: 'result', proposal, machinesBySite, detailItems });
  } catch (error) {
    send({
      type: 'error',
      message:
        error instanceof Error ? error.message : 'Berechnung fehlgeschlagen.',
    });
  }
});
