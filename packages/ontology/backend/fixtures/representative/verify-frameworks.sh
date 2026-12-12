#!/usr/bin/env bash
set -euo pipefail

fixture_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
deps_dir=$(cd -- "${BACKEND_FIXTURE_DEPS:?Set BACKEND_FIXTURE_DEPS to the temporary dependency directory}" && pwd)
runtime_dir=$(mktemp -d "$deps_dir/runtime.XXXXXX")
trap 'rm -rf -- "$runtime_dir"' EXIT

PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$fixture_dir/source/flask:$deps_dir/python" python3 - <<'PY'
from importlib.metadata import version
from sqlite3 import Connection
from typing import Final

from app import build_app
from storage import connection

assert version("Flask") == "3.1.2"
app = build_app()
expected_routes = {
    ("/api/files", "GET", "files.list_files"),
    ("/api/files", "POST", "files.create_file"),
    ("/v2/files", "GET", "files_v2.list_files"),
    ("/v2/files", "POST", "files_v2.create_file"),
}
assert {
    (rule.rule, method, rule.endpoint)
    for rule in app.url_map.iter_rules()
    if rule.endpoint.startswith(("files.", "files_v2."))
    for method in rule.methods & {"GET", "POST"}
} == expected_routes


class StoredFiles:
    def __init__(self, database: Connection) -> None:
        self._database: Final = database

    def filenames(self) -> list[str]:
        names: list[str] = []
        for row in self._database.execute(
            "SELECT filename FROM files ORDER BY filename"
        ):
            name: object = row[0]
            if not isinstance(name, str):
                raise AssertionError("Expected a stored filename.")
            names.append(name)
        return names


stored = StoredFiles(connection)
with app.test_client() as client:
    for path in ("/api/files", "/v2/files"):
        assert client.get(path).status_code == 200
        before = stored.filenames()
        rejected = client.post(path, json={})
        assert rejected.status_code == 400
        assert rejected.json == {"error": "filename required"}
        assert stored.filenames() == before
        filename = f"{path.split('/')[1]}.txt"
        created = client.post(path, json={"filename": filename})
        assert created.status_code == 201
        assert created.json == {"filename": filename}
        assert stored.filenames() == sorted([*before, filename])
print(
    "Flask 3.1.2: both mounts, distinct methods, validation, and direct writes passed"
)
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
  const row = this.database.prepare("SELECT filename FROM files WHERE filename = ?").get(filename);
  assert.equal(row?.filename, filename);
  writes.push(filename);
  return result;
};
console.info = (...message) => messages.push(message);

try {
  for (const [factory, filename] of [[buildApp, "stored.txt"], [buildLoggingApp, "logged.txt"]]) {
    const app = factory();
    try {
      assert.equal(app.version, "5.6.2");
      const routes = [];
      app.addHook("onRoute", ({ method, url }) => routes.push(`${method} ${url}`));
      await app.ready();
      assert.deepEqual(routes.sort(), ["GET /api/files", "POST /api/files"]);
      assert.equal((await app.inject({ method: "GET", url: "/api/files" })).statusCode, 200);
      const rejected = await app.inject({ method: "POST", url: "/api/files", payload: {} });
      assert.equal(rejected.statusCode, 400);
      assert.deepEqual(rejected.json(), { error: "filename required" });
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
console.log("Fastify 5.6.2: plugin mount, distinct methods, validation, layered write, and logging-only delegate passed");
JS
)
