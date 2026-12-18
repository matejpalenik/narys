"use strict";
const { worker, fs, hash, path, assert } = require("./baseline/env.cjs");
const { generateKeyPairSync } = require("node:crypto");
const { JenaRuntimeIdentity } = worker(
  "./src/feature/semantic-model/infrastructure/ontology/jena-runtime-identity.ts",
);
const trust = process.env.S + "/trust";
async function implementation() {
  const runtime = await JenaRuntimeIdentity.digest(process.env.NARYS_JENA_BIN);
  assert(runtime, "unrecognized Jena toolchain");
  const files = [];
  for (const root of [
    "apps/worker/src/feature/semantic-model",
    "packages/semantic-model/src",
    "packages/projection/src",
    __dirname,
  ]) {
    for (const name of fs.readdirSync(root, { recursive: true }).sort()) {
      if (!/\.(?:ts|java|json|cjs)$/.test(name)) continue;
      if (
        root === __dirname &&
        ![
          "binding",
          "gate",
          "trust",
          "identity",
          "receipt",
          "audit-native",
          "structural",
          "native",
          "bridge",
          "sorted",
          "blocks",
          "reader",
          "lanes",
          "addresses",
          "direct",
          "prefixes",
          "activate",
          "ledger",
          "directory",
          "evidence",
          "stable-keys",
          "tap",
          "routes",
          "handoff",
          "public-ids",
          "git-input",
          "baseline/env",
          "baseline/store",
          "baseline/native",
          "baseline/source",
          "baseline/codec",
        ].includes(name.slice(0, -4))
      )
        continue;
      files.push([
        root === __dirname ? "shadow" : root,
        name,
        hash(fs.readFileSync(path.join(root, name))),
      ]);
    }
  }
  for (const name of [
    "pnpm-lock.yaml",
    "apps/worker/src/feature/architecture/infrastructure/analysis/canonical-extraction-components.ts",
  ])
    files.push([name, hash(fs.readFileSync(name))]);
  return hash(
    JSON.stringify([
      files,
      runtime,
      process.version,
      worker("typescript").version,
    ]),
  );
}
async function initialize() {
  const release = await implementation();
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  fs.mkdirSync(trust, { mode: 0o700 });
  for (const [name, value] of [
    ["issue.pem", privateKey.export({ format: "pem", type: "pkcs8" })],
    ["verify.pem", publicKey.export({ format: "pem", type: "spki" })],
    ["release", release],
  ])
    fs.writeFileSync(trust + "/" + name, value, { mode: 0o600, flag: "wx" });
}
module.exports = { implementation, initialize };
if (require.main === module)
  initialize().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
