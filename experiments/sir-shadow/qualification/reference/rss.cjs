"use strict";
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const rows = fs
  .readFileSync(process.env.S + "/samples", "utf8")
  .trim()
  .split("\n");
const samples = {};
for (const line of rows) {
  const [tag, a, b] = line.trim().split(/\s+/),
    node = Number(a),
    java = Number(b);
  assert(/^(full|native|replay)-[0-9]+$/.test(tag));
  assert(
    Number.isSafeInteger(node) &&
      node >= 0 &&
      Number.isSafeInteger(java) &&
      java >= 0,
  );
  const m = (samples[tag] ??= {
    samples: 0,
    withJvm: 0,
    javaKiB: 0,
    pairKiB: 0,
  });
  m.samples++;
  if (java) {
    m.withJvm++;
    m.javaKiB = Math.max(m.javaKiB, java);
    m.pairKiB = Math.max(m.pairKiB, java + node);
  }
}
console.log(JSON.stringify(samples, null, 2));
