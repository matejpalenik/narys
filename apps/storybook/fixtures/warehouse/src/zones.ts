import { warehouse } from './store';

export function zones() {
  return warehouse.prepare('SELECT name FROM zones ORDER BY name').all();
}

// A compound query is outside the single-relation extractor.
export function report() {
  return warehouse
    .prepare('SELECT stock.id, zones.name FROM stock JOIN zones ON stock.id = zones.id')
    .all();
}
