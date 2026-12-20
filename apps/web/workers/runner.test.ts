import { expect, it } from 'vitest';
import {
  belt,
  catalog,
  feed,
  model,
  ore,
  sink,
} from '../../../packages/engine/sim/fixtures';
import { createSimulationRunner, type FrameClock } from './runner';
import {
  createWorkerHandler,
  type WorkerResponse,
  type WorkerTransport,
} from './workerProtocol';

function fakeFrames() {
  let next: ((time: number) => void) | undefined;
  const clock: FrameClock = {
    request: (callback) => {
      next = callback;
      return 1;
    },
    cancel: () => {
      next = undefined;
    },
  };
  return {
    clock,
    frame(time: number) {
      const callback = next;
      next = undefined;
      callback?.(time);
    },
  };
}

it('applies speed to frame time, retains partial ticks, pauses and resets', () => {
  const frames = fakeFrames();
  const runner = createSimulationRunner(
    [{ entities: [], model: catalog }],
    { inflowPerMinute: { [ore]: 2.5 } },
    frames.clock,
  );
  runner.setSpeed(4);
  runner.start();
  frames.frame(0);
  frames.frame(36);
  expect(runner.snapshot()).toMatchObject({
    running: true,
    elapsedMs: 100,
    remainderMs: 44,
    speed: 4,
  });
  runner.pause();
  frames.frame(100);
  expect(runner.snapshot()).toMatchObject({
    running: false,
    elapsedMs: 100,
    remainderMs: 44,
  });
  runner.advance(56);
  expect(runner.snapshot()).toMatchObject({ elapsedMs: 200, remainderMs: 0 });
  runner.advance(119_800);
  expect(structuredClone(runner.snapshot()).depot[ore]).toBe(5);
  runner.reset();
  expect(runner.snapshot()).toMatchObject({
    running: false,
    started: false,
    elapsedMs: 0,
    remainderMs: 0,
    depot: {},
    speed: 4,
  });
});

it('publishes automatic frames no faster than thirty per second', () => {
  const frames = fakeFrames();
  const runner = createSimulationRunner(
    [{ entities: [], model: catalog }],
    {},
    frames.clock,
  );
  let updates = 0;
  const unsubscribe = runner.subscribe(() => updates++);
  runner.start();
  updates = 0;
  for (let timestamp = 0; timestamp <= 1000; timestamp += 5)
    frames.frame(timestamp);
  expect(updates).toBeGreaterThan(25);
  expect(updates).toBeLessThanOrEqual(30);
  runner.pause();
  expect(runner.snapshot().elapsedMs).toBe(1000);
  unsubscribe();
});

it('uses successful transfers at the chosen bridge lane, including a measured zero', () => {
  const vertical = { x: 10, y: 10, from: 'N', to: 'S' } as const;
  const horizontal = { x: 10, y: 10, from: 'W', to: 'E' } as const;
  const runner = createSimulationRunner(
    [
      {
        model,
        entities: [
          feed('n', 10, 8),
          belt(10, 9),
          {
            ...belt(10, 10),
            typeId: 'log_connector',
            lanes: [vertical, horizontal],
          },
          sink('s', 10, 11),
        ],
      },
    ],
    { depot: { [ore]: 100 } },
  );
  expect(runner.transportThroughput('belt', vertical)).toEqual({
    kind: 'measuring',
  });
  runner.advance(59_999);
  expect(runner.transportThroughput('belt', vertical)).toEqual({
    kind: 'measuring',
  });
  runner.advance(1);
  const first = runner.transportThroughput('belt', vertical);
  expect(first?.kind).toBe('measured');
  expect(first?.kind === 'measured' && first.perMinute).toBeGreaterThan(0);
  expect(runner.transportThroughput('belt', horizontal)).toEqual({
    kind: 'measured',
    perMinute: 0,
  });
  expect(runner.transportThroughput('pipe', vertical)).toBeNull();
  runner.reset();
  expect(runner.transportThroughput('belt', vertical)).toEqual({
    kind: 'measuring',
  });
});

it('analyzes a fresh copy of the plan without resetting playback or replacing the last report', async () => {
  const frames = fakeFrames();
  const createWorker = (): WorkerTransport => {
    let receive: (message: WorkerResponse) => void;
    const handle = createWorkerHandler(
      (message) => receive(message),
      async () => {},
    );
    return {
      postMessage: (message) => void handle(message),
      subscribe: (listener) => {
        receive = listener;
      },
      terminate: () => {},
    };
  };
  const runner = createSimulationRunner(
    [{ entities: [], model: catalog }],
    { inflowPerMinute: { [ore]: 2 } },
    frames.clock,
    createWorker,
  );
  const reference = await runner.fastForward(60_000);
  runner.start();
  const revision = runner.analysisRevision();
  const result = await runner.analyze(60_000);
  expect(result).toMatchObject({
    measuredFromMs: 30_000,
    measuredToMs: 60_000,
  });
  expect(runner.snapshot()).toMatchObject({
    elapsedMs: 60_000,
    running: true,
    fastForward: null,
  });
  expect(runner.snapshot().report).toBe(reference);
  expect(runner.analysisRevision()).toBe(revision);
  runner.reset();
  expect(runner.analysisRevision()).toBeGreaterThan(revision);
});
