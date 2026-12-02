#!/usr/bin/env bash
set -euo pipefail

fixture_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
deps_dir=$(cd -- "${BACKEND_FIXTURE_DEPS:?Set BACKEND_FIXTURE_DEPS to the pinned framework dependency directory}" && pwd)
runtime_dir=$(mktemp -d "$deps_dir/bridge-runtime.XXXXXX")
trap 'rm -rf -- "$runtime_dir"' EXIT

PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$fixture_dir/source/flask:$deps_dir/python" python3 - <<'PY'
from importlib.metadata import version

from app import build_app
from other_storage import connection as separate_connection
from storage import connection

assert version("Flask") == "3.1.2"
for database in (connection, separate_connection):
    assert [(row[1], row[2], row[5]) for row in database.execute("PRAGMA table_info(files)")] == [
        ("id", "INTEGER", 1), ("filename", "TEXT", 0),
    ]
with build_app().test_client() as client:
    for mount in ("api", "v2"):
        assert client.get(f"/{mount}/files").status_code == 200
        assert client.post(f"/{mount}/files", json={}).status_code == 400
        created = client.post(f"/{mount}/files", json={"filename": f"{mount}.txt"})
        assert created.status_code == 201 and created.json == {"filename": f"{mount}.txt"}
assert connection.execute("SELECT id, filename FROM files ORDER BY id").fetchall() == [(1, "api.txt"), (2, "v2.txt")]
assert separate_connection.execute("SELECT id, filename FROM files").fetchall() == []
print("Flask 3.1.2: both mounts wrote to the same table, the second allocation stayed empty, and id is the primary key.")
PY

cp -- "$fixture_dir"/source/fastify/*.mjs "$runtime_dir/"
(
cd -- "$runtime_dir"
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { buildApp, buildLoggingApp } from "./app.mjs";
import { FileRepository } from "./repository.mjs";

const writes = [];
const messages = [];
const save = FileRepository.prototype.save;
const info = console.info;
FileRepository.prototype.save = function (filename) {
  const result = save.call(this, filename);
  const columns = this.database.prepare("PRAGMA table_info(files)").all();
  assert.deepEqual(columns.map(({name, type, pk}) => [name, type, pk]), [["id", "INTEGER", 1], ["filename", "TEXT", 0]]);
  const row = this.database.prepare("SELECT id, filename FROM files").get();
  assert.equal(row.id, 1);
  assert.equal(row.filename, filename);
  writes.push(filename);
  return result;
};
console.info = (...message) => messages.push(message);

try {
  for (const [factory, filename] of [[buildApp, "stored.txt"], [buildLoggingApp, "logged.txt"]]) {
    const app = factory();
    try {
      assert.equal(app.version, "5.6.2");
      assert.equal((await app.inject({ method: "GET", url: "/api/files" })).statusCode, 200);
      assert.equal((await app.inject({ method: "POST", url: "/api/files", payload: {} })).statusCode, 400);
      const created = await app.inject({ method: "POST", url: "/api/files", payload: { filename } });
      assert.equal(created.statusCode, 201);
      assert.deepEqual(created.json(), { filename });
    } finally {
      await app.close();
    }
  }
  assert.deepEqual(writes, ["stored.txt"]);
  assert.deepEqual(messages, [["File create request", "logged.txt"]]);
} finally {
  FileRepository.prototype.save = save;
  console.info = info;
}
console.log("Fastify 5.6.2: the persistence delegate wrote one row, the logging delegate wrote none, and id is the primary key.");
JS
)
