import type { Db } from './database.js';

const instances = new WeakMap<Db, Map<unknown, unknown>>();

export function repo<T>(db: Db, Repository: new (db: Db) => T): T {
  let byClass = instances.get(db);
  if (!byClass) {
    byClass = new Map();
    instances.set(db, byClass);
  }
  let instance = byClass.get(Repository) as T | undefined;
  if (!instance) {
    instance = new Repository(db);
    byClass.set(Repository, instance);
  }
  return instance;
}
