import type { Plan } from '../../../packages/engine/data/plan';

export interface PlanSummary {
  id: string;
  name: string;
}

export interface StoredPlan<T = Plan> extends PlanSummary {
  plan: T;
  revision?: string;
}

// null is for a new ID; undefined is the revision of an existing legacy record.
export type ExpectedPlanRevision = string | null | undefined;

export class PlanWriteConflict extends Error {
  readonly planId: string;

  constructor(planId: string) {
    super('Der gespeicherte Planstand wurde in einem anderen Tab geändert.');
    this.planId = planId;
  }
}

export interface PlanStore {
  shared?: true;
  listLocalBackups?(): Promise<PlanSummary[]>;
  loadLocalBackup?(id: string): Promise<StoredPlan<unknown> | undefined>;
  list(): Promise<PlanSummary[]>;
  load(id: string): Promise<StoredPlan<unknown> | undefined>;
  save(plan: StoredPlan, expected: ExpectedPlanRevision): Promise<string>;
  delete(id: string, expected: ExpectedPlanRevision): Promise<void>;
  getLastOpened(): Promise<string | undefined>;
  setLastOpened(id: string): Promise<void>;
}
