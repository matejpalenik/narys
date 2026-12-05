import Database from "better-sqlite3";

export const workspaceDb = new Database("workspace.sqlite");
workspaceDb.exec("CREATE TABLE IF NOT EXISTS UserSession (id TEXT PRIMARY KEY)");
