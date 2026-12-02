import { DatabaseSync } from "node:sqlite";

export class FileRepository {
  constructor() {
    this.database = new DatabaseSync(":memory:");
    this.database.exec("CREATE TABLE files (id INTEGER PRIMARY KEY, filename TEXT NOT NULL)");
    this.insert = this.database.prepare("INSERT INTO files (filename) VALUES (?)");
  }

  save(filename) {
    return this.insert.run(filename);
  }
}
