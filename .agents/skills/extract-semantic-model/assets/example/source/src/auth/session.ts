import { workspaceDb } from "../db/client";

export class SessionRepository {
  static save(userId: string): void {
    workspaceDb.prepare("INSERT INTO UserSession (id) VALUES (?)").run(userId);
  }
}
