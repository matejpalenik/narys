import { DatabaseSync as Connection } from 'node:sqlite';

export const warehouse = new Connection(':memory:');
warehouse.exec(`
  CREATE TABLE stock (id INTEGER PRIMARY KEY, units INTEGER NOT NULL);
  CREATE TABLE zones (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
`);
