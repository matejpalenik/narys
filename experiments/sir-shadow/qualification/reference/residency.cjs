"use strict";
const { assert, hash } = require("./baseline/env.cjs");

// Confined to a single extraction and isolate. The only cross-phase entry is
// the project with the largest volume of owned text encountered so far.
// Keep the type checker local. No TypeScript objects enter a worker message.
class Residency {
  constructor(enabled) {
    this.enabled = enabled;
    this.hot = null;
    this.stats = {
      builds: { types: 0, declarations: 0, resolution: 0, bodies: 0 },
      hits: { declarations: 0, resolution: 0, bodies: 0 },
      retained: 0,
      bodySlots: 0,
    };
  }
  open(i, config, make) {
    this.stats.builds.types++;
    return make(config);
  }
  remember(i, config, instance, owned) {
    if (!this.enabled || !owned.length) return;
    const weight = owned.reduce(
      (n, f) => n + instance.program.getSourceFile(f).text.length,
      0,
    );
    if (this.hot && this.hot.weight >= weight) return;
    this.hot = { i, config, instance, weight };
    this.stats.retained = 1;
  }
  phase(phase, i, config, make) {
    if (this.hot?.i !== i) {
      this.stats.builds[phase]++;
      return { instance: make(config), hit: false };
    }
    assert.equal(this.hot.config, config, "config changed during planning");
    this.stats.hits[phase]++;
    return { instance: this.hot.instance, hit: true };
  }
  bind(i, config, key, run, origin, code) {
    if (this.hot?.i !== i) return;
    const h = this.hot;
    assert.equal(h.config, config);
    h.bound = hash(JSON.stringify([run, origin, code, key]));
    h.program = h.instance.program;
    // Discard the mutable declaration writer before any body is analyzed.
    delete h.instance;
    delete h.config;
  }
  take(i, key, run, origin, code) {
    if (this.hot?.i !== i) {
      this.stats.builds.bodies++;
      return;
    }
    const h = this.hot;
    assert.equal(
      h.bound,
      hash(JSON.stringify([run, origin, code, key])),
      "stale compiler context",
    );
    this.hot = null;
    this.stats.hits.bodies++;
    return h.program;
  }
}
module.exports = { Residency };
