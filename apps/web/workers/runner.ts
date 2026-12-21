import { sideVector } from '../../../packages/engine/domain/belts';
import type { TransportMedium } from '../../../packages/engine/domain/ports';
import type { TransportTrack } from '../../../packages/engine/domain/transportSections';
import {
  createPlanSimulation,
  stepPlanSimulation,
  type MachineStatus,
  type PlanSimState,
  type SimulationSite,
  type PlanSimulationOptions,
} from '../../../packages/engine/sim/simulation';
import { TICK_MS, type Topology } from '../../../packages/engine/sim/topology';
import type { SimulationReport } from '../../../packages/engine/sim/report';
import type { WorkerTransport } from './workerProtocol';

export const speeds = [1, 4, 16, 64] as const;
export type SimulationSpeed = (typeof speeds)[number];

export interface MachineSnapshot {
  status: MachineStatus;
  progress: number | null;
  input: Readonly<Record<string, number>>;
  output: Readonly<Record<string, number>>;
  completedCycles: number;
}

export interface SimulationSnapshot {
  regionId: string;
  siteId: string;
  running: boolean;
  started: boolean;
  speed: SimulationSpeed;
  elapsedMs: number;
  remainderMs: number;
  depot: Readonly<Record<string, number>>;
  machines: Readonly<Record<string, MachineSnapshot>>;
  stashes: Readonly<Record<string, Readonly<Record<string, number>>>>;
  cargo: readonly { id: number; item: string; x: number; y: number }[];
  fastForward: { elapsedMs: number; totalMs: number } | null;
  report: SimulationReport | null;
}

export type TransportThroughput =
  { kind: 'measuring' } | { kind: 'measured'; perMinute: number };

export interface SimulationRunner {
  start(): void;
  pause(): void;
  setSpeed(speed: SimulationSpeed): void;
  reset(
    sites?: readonly SimulationSite[],
    options?: PlanSimulationOptions,
  ): void;
  viewSite(siteId: string, regionId?: string): void;
  /** Advance by simulated milliseconds, independent of playback and speed. */
  advance(ms: number): void;
  fastForward(ms: number): Promise<SimulationReport | null>;
  analyze(ms: number): Promise<SimulationReport | null>;
  analysisRevision(): number;
  cancelFastForward(): void;
  snapshot(): SimulationSnapshot;
  transportThroughput(
    medium: TransportMedium,
    end: TransportTrack,
  ): TransportThroughput | null;
  subscribe(listener: () => void): () => void;
}

export interface FrameClock {
  request(frame: (time: number) => void): number;
  cancel(id: number): void;
}

const RENDER_INTERVAL_MS = 1000 / 30;
const MAX_SIMULATED_MS_PER_FRAME = 6400;

function makeSnapshot(
  state: PlanSimState,
  regionId: string,
  siteId: string,
  running: boolean,
  started: boolean,
  speed: SimulationSpeed,
): Omit<SimulationSnapshot, 'fastForward' | 'report'> {
  const time = (state.elapsedMs + state.remainderMs) / TICK_MS;
  const region = state.regions.find(
    (candidate) => candidate.regionId === regionId,
  )!;
  const site = region.sites.find(({ id }) => id === siteId)!;
  const machines = Object.fromEntries(
    site.topology.machines.map((index) => {
      const { id, recipe } = site.topology.nodes[index]!;
      const { status, input, output, completedCycles, finishAt } =
        site.machines[id]!;
      const progress =
        recipe && finishAt !== null
          ? Math.min(1, 1 - (finishAt - time) / recipe.ticks)
          : null;
      return [id, { status, progress, input, output, completedCycles }];
    }),
  );
  const cargo: SimulationSnapshot['cargo'][number][] = [];
  for (let index = 0; index < site.cargo.length; index++) {
    const load = site.cargo[index];
    if (!load) continue;
    const track = site.topology.nodes[index]!.track;
    if (!track) continue;
    const progress = Math.min(
      1,
      Math.max(0, 1 - (load.readyAt - time) / track.travelTicks),
    );
    const outward = sideVector(progress < 0.5 ? track.from : track.to);
    const offset = Math.abs(progress - 0.5) * 0.86;
    cargo.push({
      id: index,
      item: load.item,
      x: track.x + 0.5 + outward.x * offset,
      y: track.y + 0.5 + outward.y * offset,
    });
  }
  return {
    regionId,
    siteId,
    running,
    started,
    speed,
    elapsedMs: state.elapsedMs,
    remainderMs: state.remainderMs,
    depot: region.depot,
    machines,
    stashes: site.stashes,
    cargo,
  };
}

export function createSimulationRunner(
  initialSites: readonly SimulationSite[],
  initialOptions: PlanSimulationOptions = {},
  clock?: FrameClock,
  createWorker?: () => WorkerTransport,
): SimulationRunner {
  let sites = initialSites;
  let options = initialOptions;
  let state = createPlanSimulation(sites, options);
  let regionId = sites[0]!.model.region.id;
  let siteId = sites[0]!.model.site.id;
  let running = false;
  let started = false;
  let speed: SimulationSpeed = 1;
  let snapshot: SimulationSnapshot = {
    ...makeSnapshot(state, regionId, siteId, running, started, speed),
    fastForward: null,
    report: null,
  };
  let active: { cancel: () => void; discard: () => void } | undefined;
  let jobId = 0;
  let revision = 0;
  let frame: number | undefined;
  let lastTime: number | undefined;
  let lastPublished: number | undefined;
  let pendingMs = 0;
  const listeners = new Set<() => void>();
  // Index lanes once per topology, not once per rendered simulation frame.
  const laneOutputs = new WeakMap<Topology, Map<string, number>>();

  function laneKey(medium: TransportMedium, track: TransportTrack) {
    return `${medium}:${track.x}:${track.y}:${track.from}:${track.to}`;
  }

  function transportThroughput(
    medium: TransportMedium,
    end: TransportTrack,
  ): TransportThroughput | null {
    const site = state.regions
      .find((candidate) => candidate.regionId === regionId)
      ?.sites.find(({ id }) => id === siteId);
    if (!site) return null;
    let outputs = laneOutputs.get(site.topology);
    if (!outputs) {
      outputs = new Map();
      for (const { track, outputs: ports } of site.topology.nodes) {
        if (track)
          outputs.set(laneKey(track.medium ?? 'belt', track), ports[0] ?? -1);
      }
      laneOutputs.set(site.topology, outputs);
    }
    const port = outputs.get(laneKey(medium, end));
    if (port === undefined) return null;
    if (state.elapsedMs < 60_000) return { kind: 'measuring' };
    return {
      kind: 'measured',
      perMinute: ((site.portCounts[port] ?? 0) * 60_000) / state.elapsedMs,
    };
  }

  function update(next: SimulationSnapshot) {
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function publish() {
    update({
      ...snapshot,
      ...makeSnapshot(state, regionId, siteId, running, started, speed),
    });
  }

  function onFrame(time: number) {
    frame = undefined;
    if (!running) return;
    lastPublished ??= time;
    if (lastTime !== undefined) {
      pendingMs += Math.max(0, time - lastTime) * speed;
      // Bound the amount of simulation work in each live frame.
      const budget = Math.min(pendingMs, MAX_SIMULATED_MS_PER_FRAME);
      state = stepPlanSimulation(state, budget);
      pendingMs -= budget;
    }
    lastTime = time;
    if (time - lastPublished >= RENDER_INTERVAL_MS) {
      lastPublished = time;
      publish();
    }
    if (running && frame === undefined) frame = clock?.request(onFrame);
  }

  function stop() {
    running = false;
    if (frame !== undefined) clock?.cancel(frame);
    frame = undefined;
    lastTime = undefined;
    lastPublished = undefined;
    pendingMs = 0;
  }

  async function runWorker(durationMs: number, analysis: boolean) {
    if (active) return null;
    if (!createWorker) throw new Error('Vorspulen ist nicht verfügbar.');
    const worker = createWorker();
    const id = ++jobId;
    if (!analysis) stop();
    return new Promise<SimulationReport | null>((resolve, reject) => {
      let cancelling = false;
      const finish = () => {
        if (active !== job) return false;
        active = undefined;
        worker.terminate();
        return true;
      };
      const fail = (message: string) => {
        if (!finish()) return;
        update({ ...snapshot, fastForward: null });
        reject(new Error(message));
      };
      const job = {
        cancel() {
          if (cancelling) return;
          cancelling = true;
          try {
            worker.postMessage({ type: 'cancel', id });
          } catch {
            job.discard();
            update({ ...snapshot, fastForward: null });
          }
        },
        discard() {
          if (finish()) resolve(null);
        },
      };
      active = job;
      try {
        worker.subscribe((message) => {
          if (active !== job || message.id !== id) return;
          if (message.type === 'progress') {
            if (!cancelling)
              update({
                ...snapshot,
                fastForward: {
                  elapsedMs: message.elapsedMs,
                  totalMs: message.totalMs,
                },
              });
            return;
          }
          if (message.type === 'error' && !cancelling) {
            fail(message.message);
            return;
          }
          finish();
          const result =
            !cancelling && message.type === 'result' ? message : null;
          if (result && !analysis) {
            state = result.state;
            started = true;
          }
          update({
            ...makeSnapshot(state, regionId, siteId, running, started, speed),
            fastForward: null,
            report: analysis
              ? snapshot.report
              : (result?.report ?? snapshot.report),
          });
          resolve(result?.report ?? null);
        }, fail);
        update({
          ...makeSnapshot(state, regionId, siteId, running, started, speed),
          report: snapshot.report,
          fastForward: { elapsedMs: 0, totalMs: durationMs },
        });
        worker.postMessage({
          type: 'start',
          id,
          state: analysis ? createPlanSimulation(sites, options) : state,
          durationMs,
        });
      } catch (error) {
        fail(
          error instanceof Error ? error.message : 'Vorspulen fehlgeschlagen.',
        );
      }
    });
  }

  return {
    start() {
      if (running || active) return;
      running = true;
      started = true;
      frame = clock?.request(onFrame);
      publish();
    },
    pause() {
      if (!running) return;
      stop();
      publish();
    },
    setSpeed(value) {
      if (speed === value) return;
      speed = value;
      publish();
    },
    reset(nextSites = sites, nextOptions = options) {
      const initial = createPlanSimulation(nextSites, nextOptions);
      active?.discard();
      revision++;
      stop();
      sites = nextSites;
      if (
        !initial.regions
          .find((region) => region.regionId === regionId)
          ?.sites.some(({ id }) => id === siteId)
      ) {
        regionId = sites[0]!.model.region.id;
        siteId = sites[0]!.model.site.id;
      }
      options = nextOptions;
      state = initial;
      started = false;
      update({
        ...makeSnapshot(state, regionId, siteId, running, started, speed),
        report: null,
        fastForward: null,
      });
    },
    viewSite(id, region = regionId) {
      if (
        (siteId === id && regionId === region) ||
        !state.regions
          .find(({ regionId }) => regionId === region)
          ?.sites.some((site) => site.id === id)
      )
        return;
      regionId = region;
      siteId = id;
      publish();
    },
    advance(ms) {
      if (active) return;
      state = stepPlanSimulation(state, ms);
      started ||= ms > 0;
      publish();
    },
    fastForward: (ms) => runWorker(ms, false),
    analyze: (ms) => runWorker(ms, true),
    analysisRevision: () => revision,
    cancelFastForward() {
      active?.cancel();
    },
    snapshot: () => snapshot,
    transportThroughput,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
