import { available, recount } from './stock';

export function reconcile(id: number, units: number, dryRun: boolean) {
  const before = available();
  if (!dryRun) recount(id, units);
  return before;
}
