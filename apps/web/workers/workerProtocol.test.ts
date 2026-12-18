import { expect, it } from 'vitest';
import { catalog, ore } from '../../../packages/engine/sim/fixtures';
import {
  createPlanSimulation,
  stepPlanSimulation,
} from '../../../packages/engine/sim/simulation';
import { createWorkerHandler, type WorkerResponse } from './workerProtocol';

it('starts from the supplied state, emits progress and returns a structured-cloneable result', async () => {
  const initial = stepPlanSimulation(
    createPlanSimulation([{ entities: [], model: catalog }], {
      inflowPerMinute: { [ore]: 2.5 },
    }),
    60_000,
  );
  const messages: WorkerResponse[] = [];
  const handle = createWorkerHandler(
    (message) => messages.push(structuredClone(message)),
    () => Promise.resolve(),
  );
  await handle({
    type: 'start',
    id: 7,
    state: structuredClone(initial),
    durationMs: 120_000,
  });
  expect(messages.map(({ type }) => type)).toEqual([
    'progress',
    'progress',
    'progress',
    'result',
  ]);
  expect(messages[1]).toMatchObject({
    type: 'progress',
    id: 7,
    elapsedMs: 60_000,
    totalMs: 120_000,
  });
  const last = messages.at(-1);
  expect(last).toMatchObject({
    type: 'result',
    id: 7,
    state: { elapsedMs: 180_000, regions: [{ depot: { [ore]: 7 } }] },
    report: { measuredMs: 60_000 },
  });
  if (last?.type === 'result')
    expect(typeof last.state.regions[0]!.inflows[0]!.remainder).toBe('bigint');
});

it('observes cancellation between chunks and emits no result', async () => {
  const messages: WorkerResponse[] = [];
  let release!: () => void;
  const handle = createWorkerHandler(
    (message) => messages.push(message),
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const run = handle({
    type: 'start',
    id: 4,
    state: createPlanSimulation([{ entities: [], model: catalog }]),
    durationMs: 3_600_000,
  });
  await handle({ type: 'cancel', id: 4 });
  release();
  await run;
  expect(messages.map(({ type }) => type)).toEqual([
    'progress',
    'progress',
    'cancelled',
  ]);
  expect(messages.at(-1)).toEqual({ type: 'cancelled', id: 4 });
});
