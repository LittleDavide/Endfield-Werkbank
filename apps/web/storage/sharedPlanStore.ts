import { createIndexedDbPlanStore } from './indexedDbPlanStore';
import {
  PlanWriteConflict,
  type PlanStore,
  type PlanSummary,
  type StoredPlan,
} from './planStore';

const errorMessages: Record<string, string> = {
  plan_too_large: 'Der Plan ist zu gross für die gemeinsame Liste.',
  plan_limit: 'Die gemeinsame Planliste ist voll.',
  invalid_plan: 'Der Plan konnte nicht verarbeitet werden.',
  invalid_name: 'Gib einen Namen für den Plan ein.',
};

export function createSharedPlanStore(): PlanStore {
  const base = '/api/plans';
  const pointer = 'endfield-shared-last-opened';
  const local = createIndexedDbPlanStore();

  async function request(
    path: string,
    method = 'GET',
    headers?: HeadersInit,
    body?: string,
  ) {
    return fetch(base + path, {
      method,
      headers,
      body,
      cache: 'no-store',
      credentials: 'same-origin',
    });
  }

  async function checked<T>(response: Response, id?: string): Promise<T> {
    if (response.status === 409 && id) throw new PlanWriteConflict(id);
    if (!response.ok || response.redirected) {
      const { error } = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      throw new Error(
        (error && errorMessages[error]) ||
          'Die gemeinsame Planliste ist gerade nicht erreichbar.',
      );
    }
    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  }

  return {
    shared: true,
    list: async () => checked<PlanSummary[]>(await request('')),
    load: async (id) => {
      const response = await request('/' + encodeURIComponent(id));
      return response.status === 404
        ? undefined
        : checked<StoredPlan<unknown>>(response);
    },
    save: async (entry, expected) => {
      if (expected === undefined) throw new PlanWriteConflict(entry.id);
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (expected === null) headers.set('If-None-Match', '*');
      else headers.set('If-Match', '"' + expected + '"');
      const res = await request(
        '/' + encodeURIComponent(entry.id),
        'PUT',
        headers,
        JSON.stringify({ name: entry.name, plan: entry.plan }),
      );
      return (await checked<{ revision: string }>(res, entry.id)).revision;
    },
    delete: async (id, expected) => {
      if (!expected) throw new PlanWriteConflict(id);
      await checked(
        await request('/' + encodeURIComponent(id), 'DELETE', {
          'If-Match': '"' + expected + '"',
        }),
        id,
      );
    },
    getLastOpened: async () => {
      try {
        return localStorage.getItem(pointer) ?? undefined;
      } catch {
        return undefined;
      }
    },
    setLastOpened: async (id) => {
      try {
        localStorage.setItem(pointer, id);
      } catch {
        /* List stays usable without a device pointer. */
      }
    },
    listLocalBackups: () => local.list(),
    loadLocalBackup: (id) => local.load(id),
  };
}
