import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Task, type TaskRepository } from './tasks';

export const database = new DatabaseSync(':memory:');

database.exec(`
  CREATE TABLE users (id TEXT PRIMARY KEY);
  CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL);
  CREATE TABLE projects (id TEXT PRIMARY KEY, title TEXT NOT NULL);
  CREATE TABLE project_members (project_id TEXT NOT NULL REFERENCES projects(id), user_id TEXT NOT NULL REFERENCES users(id), can_edit INTEGER NOT NULL, PRIMARY KEY (project_id, user_id));
  CREATE TABLE tasks (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), title TEXT NOT NULL, completed INTEGER NOT NULL DEFAULT 0);
`);

export class SqliteTaskRepository implements TaskRepository {
  constructor(private readonly db: DatabaseSync) {}

  async findByProjectId(projectId: string) {
    const rows = this.db
      .prepare('SELECT id, title, completed FROM tasks WHERE project_id = ? ORDER BY id')
      .all(projectId);
    return rows.map(
      ({ id, title, completed }) =>
        new Task(String(id), projectId, String(title), Number(completed) === 1),
    );
  }

  async create(projectId: string, title: string) {
    const task = new Task(randomUUID(), projectId, title, false);
    this.db
      .prepare('INSERT INTO tasks (id, project_id, title) VALUES (?, ?, ?)')
      .run(task.id, projectId, title);
    return task;
  }

  async saveAll(tasks: readonly Task[]) {
    const update = this.db.prepare(
      'UPDATE tasks SET completed = ? WHERE id = ? AND project_id = ?',
    );
    this.db.exec('BEGIN');
    try {
      for (const task of tasks) {
        update.run(Number(task.fields().completed), task.id, task.projectId);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
