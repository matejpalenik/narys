'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { collect } = require('./run.cjs');
const { targets } = require('./inputs.cjs');
const { compare } = require('./verify.cjs');

const round = (n) => Math.round(n * 1000) / 1000;
const sum = (values) => values.reduce((a, b) => a + b, 0);
function distribution(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const rank = (q) => round(sorted[Math.ceil(sorted.length * q) - 1]);
  return { sum: round(sum(values)), p50: rank(0.5), p95: rank(0.95), max: rank(1) };
}
function stats(rows) {
  const total = (key) => sum(rows.map((r) => r[key]));
  const latency = (key) => distribution(rows.map((r) => r[key]));
  return {
    count: rows.length,
    fullMs: latency('full'),
    privateMs: [latency('first'), latency('second')],
    secondWithExportMs: latency('withExport'),
    exportMs: latency('exportMs'),
    writerMs: [latency('write1'), latency('write2')],
    verifyMs: [latency('verify1'), latency('verify2')],
    secondVerifierMs: {
      independentReplay: round(total('replayMs')),
      ontology: round(total('ontologyMs')),
    },
    exceeds60Seconds: ['full', 'first', 'second', 'withExport'].map(
      (key) => rows.filter((r) => r[key] > 60000).length,
    ),
    bodies: {
      full: total('fullBodies'),
      built: total('built'),
      verification: total('verificationBodies'),
    },
    programs: {
      full: total('programs'),
      built: total('builtPrograms'),
      replay: total('replayPrograms'),
    },
    checkedRecords: total('checkedRecords'),
    checkedFacts: total('checkedFacts'),
    checkedGraphs: total('checkedGraphs'),
    newBlocks: total('blocks'),
    payloadBytes: total('payloadBytes'),
  };
}
function cost(rows, i) {
  const a = rows['first-writer'][i],
    b = rows['second-writer'][i],
    x = rows.first[i],
    y = rows.second[i],
    c = rows.cold[i],
    w = rows.wire[i],
    input = rows.inputs[i];
  const write1 = a.totalMs + a.setupMs,
    write2 = b.totalMs + b.setupMs;
  const second = write2 + y.ms;
  return {
    group:
      input.kind === 'selected' ? (input.changedSources ? 'source' : 'configuration') : input.kind,
    full: c.ms,
    first: write1 + x.ms,
    second,
    withExport: second + w.ms + w.sealMs,
    write1,
    write2,
    verify1: x.ms,
    verify2: y.ms,
    replayMs: y.marks?.replay ?? 0,
    ontologyMs: y.marks?.ontology ?? 0,
    exportMs: w.ms,
    fullBodies: c.calls.bodies,
    built: b.built,
    verificationBodies: y.calls.bodies,
    programs: c.programs,
    builtPrograms: b.programs,
    replayPrograms: y.metrics?.replay.programs ?? 0,
    checkedRecords: y.metrics?.validation.checkedRecords ?? 0,
    checkedFacts: y.metrics?.validation.checkedFacts ?? 0,
    checkedGraphs: y.calls.jena,
    blocks: b.blocks,
    payloadBytes: b.payloadBytes,
  };
}
function summarize(pin, n, rows) {
  const result = compare(pin, n, rows);
  const costs = rows.inputs.map((_, i) => cost(rows, i));
  const groups = Object.groupBy(costs, (r) => r.group);
  const edits = costs.filter((r) => !['seed', 'unchanged'].includes(r.group));
  const changed = edits.length ? stats(edits) : null;
  const faster =
    changed &&
    ['first', 'second'].every(
      (arm) => sum(edits.map((r) => r[arm])) < sum(edits.map((r) => r.full)),
    );
  const max = (name, key) => Math.max(...rows[name].map((r) => r[key] ?? 0));
  const totals = (name, key) => round(sum(rows[name].map((r) => r[key])));
  const processes = Object.fromEntries(
    ['cold', 'first-writer', 'first', 'second-writer', 'second', 'wire'].map((name) => [
      name,
      {
        cpuMs: totals(name, 'cpuMs'),
        acquisitionMs: totals(name, 'acquisitionMs'),
        peakKiB: max(name, 'peakKiB'),
      },
    ]),
  );
  const writer = rows['second-writer'];
  const last = rows.inputs.at(-1),
    tip = rows.cold.at(-1);
  const lane = (name) => sum(rows.cold.map((r) => r.proof.lanes[name].n));
  return {
    ...result,
    tip: {
      revision: pin.tip,
      selected: last.selected,
      lines: last.lines,
      sourceFiles: last.sourceFiles,
      tsx: last.tsx,
      packageFiles: last.packages,
      tsconfigs: last.projects,
      modules: tip.modules,
      gaps: tip.gaps,
    },
    checks: {
      records: lane('records'),
      associations: lane('associations'),
      coverage: lane('coverage'),
      facts: lane('facts'),
      spans: sum(rows.cold.map((r) => r.proof.verified)),
      retained: sum(rows.cold.map((r) => r.evidence.n)),
      gaps: totals('cold', 'gaps'),
    },
    archive: {
      initialBytes: writer[0].archiveBytes,
      finalBytes: writer.at(-1).archiveBytes,
      exportBytes: totals('wire', 'encoded'),
      writerStageMax: max('second-writer', 'stageBytes'),
      writerEdgesMax: max('second-writer', 'edgeBytes'),
      verificationScratchMax: max('second', 'scratchBytes'),
      exportScratchMax: max('wire', 'scratchBytes'),
    },
    processes,
    faster,
    changed,
    all: stats(costs),
    byClass: Object.fromEntries(Object.entries(groups).map(([k, rs]) => [k, stats(rs)])),
  };
}
module.exports = { summarize, cost, distribution };
if (require.main === module) {
  const [
    root = path.join(__dirname, 'results'),
    list = path.join(__dirname, 'targets.txt'),
    n = '10',
  ] = process.argv.slice(2);
  const plans = targets(fs.readFileSync(list, 'utf8'));
  const reports = plans.map((p, i) => summarize(p, Number(n), collect(path.join(root, String(i)))));
  console.log(JSON.stringify(reports, null, 2));
}
