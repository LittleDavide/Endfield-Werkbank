import {
  createPlanReport,
  type SimulationReport,
} from '../../../packages/engine/sim/report';
import {
  stepPlanSimulation,
  type PlanSimState,
} from '../../../packages/engine/sim/simulation';
import { TICK_MS } from '../../../packages/engine/sim/topology';

export type WorkerRequest =
  | {
      type: 'start';
      id: number;
      state: PlanSimState;
      durationMs: number;
    }
  | { type: 'cancel'; id: number };

export type WorkerResponse =
  | { type: 'progress'; id: number; elapsedMs: number; totalMs: number }
  | {
      type: 'result';
      id: number;
      state: PlanSimState;
      report: SimulationReport;
    }
  | { type: 'cancelled'; id: number }
  | { type: 'error'; id: number; message: string };

export interface WorkerTransport {
  postMessage(message: WorkerRequest): void;
  subscribe(
    listener: (message: WorkerResponse) => void,
    onError: (message: string) => void,
  ): void;
  terminate(): void;
}

const CHUNK_MS = 300_000;

export function createWorkerHandler(
  post: (message: WorkerResponse) => void,
  yieldToHost: () => Promise<void>,
) {
  let active: { id: number; cancelled: boolean } | undefined;
  return async (request: WorkerRequest) => {
    if (request.type === 'cancel') {
      if (active?.id === request.id) active.cancelled = true;
      return;
    }
    const { id, durationMs } = request;
    if (
      active ||
      !Number.isSafeInteger(durationMs) ||
      durationMs < 2 * TICK_MS ||
      !Number.isSafeInteger(request.state.elapsedMs + durationMs + TICK_MS)
    ) {
      post({
        type: 'error',
        id,
        message: 'Der Zeitraum kann nicht simuliert werden.',
      });
      return;
    }
    const job = { id, cancelled: false };
    active = job;
    try {
      let state = request.state;
      let middle = state;
      let elapsedMs = 0;
      const midpoint = Math.floor(durationMs / (2 * TICK_MS)) * TICK_MS;
      const progress = () =>
        post({ type: 'progress', id, elapsedMs, totalMs: durationMs });
      progress();
      while (elapsedMs < durationMs) {
        if (job.cancelled) {
          post({ type: 'cancelled', id });
          return;
        }
        const boundary = elapsedMs < midpoint ? midpoint : durationMs;
        const chunk = Math.min(CHUNK_MS, boundary - elapsedMs);
        state = stepPlanSimulation(state, chunk);
        elapsedMs += chunk;
        if (elapsedMs === midpoint) middle = state;
        progress();
        if (elapsedMs < durationMs) await yieldToHost();
      }
      post({
        type: 'result',
        id,
        state,
        report: createPlanReport(middle, state),
      });
    } catch (error) {
      post({
        type: 'error',
        id,
        message:
          error instanceof Error ? error.message : 'Vorspulen fehlgeschlagen.',
      });
    } finally {
      active = undefined;
    }
  };
}
