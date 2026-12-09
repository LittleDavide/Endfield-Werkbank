import { createStore, get, set, values } from 'idb-keyval';
import {
  PlanWriteConflict,
  type ExpectedPlanRevision,
  type PlanStore,
  type StoredPlan,
} from './planStore';

export function createIndexedDbPlanStore(): PlanStore {
  const records = createStore('endfield-factory-planner', 'plans');
  const lastOpened = 'last-opened';
  const planKey = (id: string) => `plan:${id}`;

  function changeRecord(
    id: string,
    expected: ExpectedPlanRevision,
    change: (store: IDBObjectStore, key: string) => void,
  ): Promise<void> {
    const key = planKey(id);
    // Read and write inside one transaction so two tabs cannot both win.
    return records(
      'readwrite',
      (store) =>
        new Promise((resolve, reject) => {
          const transaction = store.transaction;
          transaction.oncomplete = () => resolve();
          transaction.onabort = () => reject(transaction.error);
          const request = store.get(key);
          request.onsuccess = () => {
            const saved = request.result as StoredPlan<unknown> | undefined;
            if (expected !== (saved === undefined ? null : saved.revision)) {
              reject(new PlanWriteConflict(id));
              return;
            }
            try {
              change(store, key);
            } catch (error) {
              reject(error);
            }
          };
        }),
    );
  }

  return {
    list: async () =>
      (await values<StoredPlan | string>(records)).flatMap((value) =>
        typeof value === 'string' ? [] : [{ id: value.id, name: value.name }],
      ),
    load: (id) => get<StoredPlan<unknown>>(planKey(id), records),
    save: async (plan, expected) => {
      const revision = crypto.randomUUID();
      await changeRecord(plan.id, expected, (store, key) => {
        store.put({ ...plan, revision }, key);
      });
      return revision;
    },
    delete: (id, expected) =>
      changeRecord(id, expected, (store, key) => {
        store.delete(key);
      }),
    getLastOpened: () => get<string>(lastOpened, records),
    setLastOpened: (id) => set(lastOpened, id, records),
  };
}
