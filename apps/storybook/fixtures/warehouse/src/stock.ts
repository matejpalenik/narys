import { warehouse as db } from './store';

export function available() {
  return db.prepare('SELECT id, units FROM stock ORDER BY id').all();
}

export function receive(id: number, units: number) {
  db.prepare('INSERT INTO stock (id, units) VALUES (?, ?)').run(id, units);
}

export function recount(id: number, units: number) {
  db.prepare('UPDATE stock SET units = ? WHERE id = ?').run(units, id);
}

export function retire(id: number) {
  db.prepare('DELETE FROM stock WHERE id = ?').run(id);
}
